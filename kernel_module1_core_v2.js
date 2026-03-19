// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块1: Kernel Core - 内核与双流程调度
// V2.3.4
//
// V2.3.4 改动：
//   [NEW] 策略推进 / 交内阁处理（Council Advance）
//         · flowControl 新增 councilAdvance 子对象
//         · _handleRegularFlow 在满足条件时发 showCouncilOption 事件
//         · requestCouncilAdvance(dryRun?) — 玩家触发入口
//         · _executeCouncilAdvance()      — 跳过时段 + 风险代价 + 涟漪记录
//         · _checkCouncilConditions()     — 安全检查（局势/龙体/战争风险）
//         · _councilAutoProcess()         — 内阁代理处理事件（保守权重）
//   [NEW] _applyEffects 新增 rippleEffects 字段透传至 WorldRippleModule
//   [NEW] hookListeners 新增 onCouncilAdvance hook 槽
//   [FIX] 存档版本号 -> 2.3.4
// ==========================================

/**
 * 可重现的随机数生成器
 */
class SeededRNG {
    constructor(seed = Date.now()) {
        this.seed = seed;
        this.state = seed;
    }
    
    /**
     * 生成下一个随机数 [0, 1)
     */
    next() {
        // xorshift32算法
        let x = this.state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        this.state = x >>> 0; // 确保32位
        return (this.state % 1000000) / 1000000;
    }
    
    /**
     * 掷骰子 (概率检查)
     */
    roll(probability) {
        return this.next() < probability;
    }
    
    /**
     * 随机整数 [min, max]
     */
    int(min, max) {
        return Math.floor(this.next() * (max - min + 1)) + min;
    }
    
    /**
     * 随机选择一个
     */
    pick(array) {
        if (!array || array.length === 0) return null;
        return array[Math.floor(this.next() * array.length)];
    }
    
    /**
     * 加权随机选择
     */
    pickWeighted(items) {
        // items = [{item, weight}, ...]
        const totalWeight = items.reduce((sum, i) => sum + i.weight, 0);
        let random = this.next() * totalWeight;
        
        for (const item of items) {
            random -= item.weight;
            if (random <= 0) return item.item;
        }
        
        return items[items.length - 1].item;
    }
    
    /**
     * 获取当前状态 (用于存档)
     */
    getState() {
        return {
            seed: this.seed,
            state: this.state
        };
    }
    
    /**
     * 恢复状态 (用于读档)
     */
    setState(rngState) {
        this.seed = rngState.seed;
        this.state = rngState.state;
    }
}

/**
 * 简单的事件总线实现
 */
class EventBus {
    constructor() {
        this.listeners = new Map();
    }
    
    on(eventType, handler) {
        if (!this.listeners.has(eventType)) {
            this.listeners.set(eventType, []);
        }
        this.listeners.get(eventType).push(handler);
    }
    
    off(eventType, handler) {
        const handlers = this.listeners.get(eventType);
        if (handlers) {
            const index = handlers.indexOf(handler);
            if (index > -1) handlers.splice(index, 1);
        }
    }
    
    emit(eventType, data) {
        const handlers = this.listeners.get(eventType) || [];
        handlers.forEach(handler => {
            try {
                handler(data);
            } catch (error) {
                console.error(`Event handler error for ${eventType}:`, error);
            }
        });
    }
}

/**
 * 状态管理工具
 */
class StatusManager {
    /**
     * 添加状态
     */
    static addStatus(gameState, statusDef, options = {}) {
        const instanceId = `${statusDef.id}_${Date.now()}`;
        
        if (!gameState.activeStatuses) {
            gameState.activeStatuses = {};
        }
        
        gameState.activeStatuses[instanceId] = {
            id: instanceId,
            statusId: statusDef.id,
            level: options.level || 1,
            stacks: options.stacks || 1,
            duration: options.duration ?? statusDef.defaultDuration ?? -1,
            source: options.source,
            expiresOn: statusDef.removeConditions?.onDayStart ? 'dayStart' : null,
            tags: statusDef.tags || []
        };
        
        // 更新简化版
        this._updateLegacyEffects(gameState);
    }
    
    /**
     * 移除状态
     */
    static removeStatus(gameState, instanceId) {
        if (gameState.activeStatuses) {
            delete gameState.activeStatuses[instanceId];
            this._updateLegacyEffects(gameState);
        }
    }
    
    /**
     * 清除过期状态
     */
    static cleanupExpired(gameState, trigger) {
        if (!gameState.activeStatuses) return;
        
        Object.keys(gameState.activeStatuses).forEach(id => {
            const status = gameState.activeStatuses[id];
            
            if (status.expiresOn === trigger) {
                delete gameState.activeStatuses[id];
            }
            
            if (status.duration !== -1) {
                status.duration--;
                if (status.duration <= 0) {
                    delete gameState.activeStatuses[id];
                }
            }
        });
        
        this._updateLegacyEffects(gameState);
    }
    
    /**
     * 更新简化版(向后兼容)
     */
    static _updateLegacyEffects(gameState) {
        const legacy = {};
        
        if (gameState.activeStatuses) {
            Object.values(gameState.activeStatuses).forEach(instance => {
                const statusId = instance.statusId;
                legacy[statusId] = Math.max(legacy[statusId] || 0, instance.level);
            });
        }
        
        gameState.statusEffects = {
            cold: legacy.cold || 0,
            fever: legacy.fever || 0,
            weakness: legacy.weakness || 0,
            overworked: legacy.overworked || 0,
            exhausted: legacy.exhausted || false,
            wellRested: legacy.wellRested || false,
            energetic: legacy.energetic || false
        };
    }
}

/**
 * 游戏内核
 */
class GameKernel {
    constructor() {
        // 游戏状态 (唯一真相源)
        this.state = SchemaUtils.createDefaultGameState();
        
        // 注册的模块
        this.modules = new Map();
        
        // Hook监听器 (带优先级)
        this.hookListeners = {
            onDayStart: [],
            onPeriodStart: [],
            beforeChoiceResolve: [],
            afterChoiceResolve: [],
            beforeNightChoice: [],
            afterNightChoice: [],
            onNightEnd: [],
            onDailySettlement: [],
            onCouncilAdvance: [],       // V2.3.4 新增：策略推进hook
        };
        
        // 事件注册表
        this.eventRegistry = new Map();
        
        // 状态效果定义
        this.statusDefinitions = new Map();
        
        // 随机数生成器
        this.rng = new SeededRNG();
        
        // 事件总线
        this.eventBus = new EventBus();
        
        // 锁机制
        this.locks = {
            processing: false,      // 正在处理选择
            advancing: false,       // 正在推进流程
        };
        
        // 上下文 (供hooks使用)
        this.context = {
            kernel: this,
            timestamp: Date.now()
        };
        
        // 标志
        this.isRunning = false;
        this.isPaused  = false;

        // ── V2.3.4: 策略推进运行时状态 ──────────────────────────
        // 不存入 gameState（纯运行时），随 Kernel 实例存活
        this._councilState = {
            available:       false,   // 当前时段是否可触发交内阁
            skippedPeriods:  [],      // 本次推进跳过的时段列表
            totalDelegated:  0,       // 本局累计交内阁次数（供存档读取同步到ripple）
        };
    }
    
    // ========== 模块管理 ==========
    
    /**
     * 注册模块
     */
    registerModule(module) {
        // 验证模块接口
        if (!module.id || !module.name) {
            throw new Error('Module must have id and name');
        }
        
        if (this.modules.has(module.id)) {
            console.warn(`Module ${module.id} already registered`);
            return;
        }
        
        // 检查依赖
        if (module.dependencies) {
            for (const depId of module.dependencies) {
                if (!this.modules.has(depId)) {
                    throw new Error(`Missing dependency: ${depId} for module ${module.id}`);
                }
            }
        }
        
        // 注册
        this.modules.set(module.id, module);
        
        // 初始化模块
        const initResult = module.init(this);
        if (!initResult.success) {
            throw new Error(`Module ${module.id} init failed: ${initResult.error}`);
        }
        
        // 注册hooks
        this._registerModuleHooks(module);
        
        // 注册状态定义
        if (module.defineStatuses) {
            const statuses = module.defineStatuses();
            statuses.forEach(status => {
                this.statusDefinitions.set(status.id, status);
            });
        }
        
        // 注册事件
        if (module.defineEvents) {
            const events = module.defineEvents();
            events.forEach(event => {
                const validation = SchemaUtils.validateEvent(event);
                if (!validation.valid) {
                    console.error(`Invalid event ${event.id}:`, validation.errors);
                    return;
                }
                this.eventRegistry.set(event.id, event);
            });
        }
        
        console.log(`✓ Module registered: ${module.id} v${module.version} (priority: ${module.priority || 100})`);
    }
    
    /**
     * 注册模块的hooks
     */
    _registerModuleHooks(module) {
        Object.keys(module.hooks || {}).forEach(hookName => {
            const hookFn = module.hooks[hookName];
            if (hookFn && typeof hookFn === 'function') {
                this.hookListeners[hookName].push({
                    moduleId: module.id,
                    module: module,  // 保存模块引用(用于排序)
                    fn: hookFn.bind(module)  // 绑定this
                });
            }
        });
    }
    
    /**
     * 调用hook (V2: 带排序和合并)
     */
    async _callHook(hookName, ...args) {
        const listeners = this.hookListeners[hookName] || [];
        
        // 按 phase + priority 排序
        const sorted = listeners.sort((a, b) => {
            const phaseOrder = { pre: 0, normal: 1, post: 2 };
            const phaseA = phaseOrder[a.module.phase || 'normal'];
            const phaseB = phaseOrder[b.module.phase || 'normal'];
            
            if (phaseA !== phaseB) return phaseA - phaseB;
            
            const priA = a.module.priority || 100;
            const priB = b.module.priority || 100;
            return priA - priB;
        });
        
        // 按顺序执行
        const results = [];
        for (const listener of sorted) {
            try {
                const result = await listener.fn(...args);
                if (result) {
                    results.push({
                        moduleId: listener.moduleId,
                        priority: listener.module.priority || 100,
                        data: result
                    });
                }
            } catch (error) {
                console.error(`Hook ${hookName} error in ${listener.moduleId}:`, error);
            }
        }
        
        // 合并结果
        return this._mergeHookResults(results, hookName);
    }
    
    /**
     * 合并Hook返回值 (V2新增)
     */
    _mergeHookResults(results, hookName) {
        const merged = {};
        
        switch(hookName) {
            case 'beforeChoiceResolve':
                // effectModifiers: 倍率用乘法
                merged.effectModifiers = this._mergeMultipliers(
                    results.map(r => r.data.effectModifiers).filter(Boolean)
                );
                // warnings: 数组合并
                merged.warnings = this._mergeArrays(
                    results.map(r => r.data.warnings).filter(Boolean)
                );
                // blockChoice: 任一模块阻止则阻止
                merged.blockChoice = results.some(r => r.data.blockChoice);
                if (merged.blockChoice) {
                    merged.blockReason = results
                        .filter(r => r.data.blockChoice)
                        .map(r => r.data.blockReason)
                        .join('; ');
                }
                break;
                
            case 'onPeriodStart':
                // incidentsToCheck: 数组去重
                merged.incidentsToCheck = this._mergeArraysUnique(
                    results.map(r => r.data.incidentsToCheck).filter(Boolean)
                );
                // periodModifiers: 倍率
                merged.periodModifiers = this._mergeMultipliers(
                    results.map(r => r.data.periodModifiers).filter(Boolean)
                );
                break;
                
            case 'afterChoiceResolve':
                // additionalEffects: 加法
                merged.additionalEffects = this._mergeAdditive(
                    results.map(r => r.data.additionalEffects).filter(Boolean)
                );
                // followupActions: 数组拼接
                merged.followupActions = this._mergeArrays(
                    results.map(r => r.data.followupActions).filter(Boolean)
                );
                break;
                
            case 'onDayStart':
                // statusChanges: 后者覆盖
                merged.statusChanges = {};
                results.forEach(r => {
                    if (r.data.statusChanges) {
                        Object.assign(merged.statusChanges, r.data.statusChanges);
                    }
                });
                // eventsToQueue: 数组去重
                merged.eventsToQueue = this._mergeArraysUnique(
                    results.map(r => r.data.eventsToQueue).filter(Boolean)
                );
                // flags: 合并
                merged.flags = {};
                results.forEach(r => {
                    if (r.data.flags) {
                        Object.assign(merged.flags, r.data.flags);
                    }
                });
                break;
                
            case 'onNightEnd':
                // statusUpdates: 后者覆盖
                merged.statusUpdates = {};
                results.forEach(r => {
                    if (r.data.statusUpdates) {
                        Object.assign(merged.statusUpdates, r.data.statusUpdates);
                    }
                });
                // nextDayModifiers: 倍率
                merged.nextDayModifiers = this._mergeMultipliers(
                    results.map(r => r.data.nextDayModifiers).filter(Boolean)
                );
                break;
                
            case 'beforeNightChoice':
                // warnings: 数组合并
                merged.warnings = this._mergeArrays(
                    results.map(r => r.data.warnings).filter(Boolean)
                );
                // risks: 对象合并
                merged.risks = {};
                results.forEach(r => {
                    if (r.data.risks) {
                        Object.assign(merged.risks, r.data.risks);
                    }
                });
                break;
                
            case 'afterNightChoice':
                // additionalEffects: 加法
                merged.additionalEffects = this._mergeAdditive(
                    results.map(r => r.data.additionalEffects).filter(Boolean)
                );
                break;
                
            case 'onCouncilAdvance':
                // riskPenalties: 加法合并（各模块附加的代价）
                merged.riskPenalties = this._mergeAdditive(
                    results.map(r => r.data.riskPenalties).filter(Boolean)
                );
                // riskMessages: 数组拼接
                merged.riskMessages = this._mergeArrays(
                    results.map(r => r.data.riskMessages).filter(Boolean)
                );
                // blocked: 任一模块认为不可推进则阻止
                merged.blocked = results.some(r => r.data.blocked);
                if (merged.blocked) {
                    merged.blockReason = results
                        .filter(r => r.data.blocked)
                        .map(r => r.data.blockReason)
                        .join('; ');
                }
                break;

            case 'onDailySettlement':
                // costs/penalties: 加法
                merged.costs = this._mergeAdditive(
                    results.map(r => r.data.costs).filter(Boolean)
                );
                merged.penalties = this._mergeAdditive(
                    results.map(r => r.data.penalties).filter(Boolean)
                );
                // messages: 数组拼接
                merged.messages = this._mergeArrays(
                    results.map(r => r.data.messages).filter(Boolean)
                );
                break;
        }
        
        return merged;
    }
    
    /**
     * 合并倍率修正 (乘法)
     */
    _mergeMultipliers(modifiersList) {
        const result = {};
        
        modifiersList.forEach(modifiers => {
            if (!modifiers) return;
            
            Object.entries(modifiers).forEach(([key, value]) => {
                if (!result[key]) result[key] = 1.0;
                result[key] *= value;
            });
        });
        
        return result;
    }
    
    /**
     * 合并加法效果
     */
    _mergeAdditive(effectsList) {
        const result = {};
        
        effectsList.forEach(effects => {
            if (!effects) return;
            
            Object.entries(effects).forEach(([key, value]) => {
                result[key] = (result[key] || 0) + value;
            });
        });
        
        return result;
    }
    
    /**
     * 合并数组(去重)
     */
    _mergeArraysUnique(arrays) {
        return [...new Set(arrays.flat().filter(Boolean))];
    }
    
    /**
     * 合并数组(保留全部)
     */
    _mergeArrays(arrays) {
        return arrays.flat().filter(Boolean);
    }
    
    // ========== 游戏流程控制 ==========
    
    /**
     * 启动游戏
     */
    start() {
        this.isRunning = true;
        this.state = SchemaUtils.createDefaultGameState();
        this.state.gameId = Date.now().toString(36);
        
        console.log('Game started:', this.state.gameId);
        
        // 触发第一个流程
        this.advance();
    }
    
    /**
     * 主推进函数 (V2: 带锁)
     */
    async advance() {
        if (this.locks.advancing || !this.isRunning || this.isPaused) {
            return;
        }
        
        try {
            this.locks.advancing = true;
            await this._advanceInternal();
        } finally {
            this.locks.advancing = false;
        }
    }
    
    /**
     * 内部推进逻辑
     */
    async _advanceInternal() {
        // 如果当前处于incident模式，优先由incident处理器决定是继续突发还是恢复regular。
        // 这样可避免 mode==='incident' 且队列为空时出现推进空转（UI仍停留在旧题面）。
        if (this.state.flowControl.mode === 'incident') {
            await this._handleIncident();
            return;
        }
        
        // 检查是否有待处理的突发事件（regular模式下插队）
        if (this.state.flowControl.incidentQueue.length > 0) {
            await this._handleIncident();
            return;
        }
        
        // 正常流程
        if (this.state.flowControl.mode === 'regular') {
            await this._handleRegularFlow();
        }
    }
    
    /**
     * 处理常规流程
     */
    async _handleRegularFlow() {
        const period = EngineConfig.PERIODS[this.state.period];

        // 触发时段开始hook
        const periodResults = await this._callHook(
            'onPeriodStart',
            this.state,
            period,
            this.context
        );

        // 检查是否有模块要插入突发事件
        if (periodResults.incidentsToCheck && periodResults.incidentsToCheck.length > 0) {
            periodResults.incidentsToCheck.forEach(incidentId => {
                this._queueIncident(incidentId);
            });
        }

        // 如果触发了突发事件,处理它
        if (this.state.flowControl.incidentQueue.length > 0) {
            await this._handleIncident();
            return;
        }

        // ── V2.3.4: 检查策略推进条件 ──────────────────────────
        // 在发出 showPeriodChoice 之前，先判断当前时段是否开放"交内阁"选项。
        // 满足条件时，将 councilOption 附带在 showPeriodChoice payload 中，
        // UI 根据此字段决定是否渲染"交内阁处理"按钮（不单独发事件，保持 UI 事件流简洁）。
        const councilCheck = this._checkCouncilConditions();
        this._councilState.available = councilCheck.available;

        // 通知UI显示时段选择（附带策略推进信息）
        this._notifyUI('showPeriodChoice', {
            period,
            councilOption: councilCheck.available ? {
                available:   true,
                risks:       councilCheck.risks,        // 风险提示文案数组
                skipCount:   councilCheck.skipCount,    // 本次预计跳过几个时段
                riskLevel:   councilCheck.riskLevel,    // 'low' | 'medium' | 'high'
            } : { available: false }
        });
    }
    
    /**
     * 处理突发事件
     */
    async _handleIncident() {
        if (this.state.flowControl.incidentQueue.length === 0) {
            // 队列空,恢复正常流程
            this._resumeRegularFlow();
            return;
        }
        
        // 保存恢复点
        if (!this.state.flowControl.resumeContext) {
            this.state.flowControl.resumeContext = {
                period: this.state.period,
                mode: this.state.flowControl.mode
            };
        }
        
        // 切换到incident模式
        this.state.flowControl.mode = 'incident';
        
        // 取出最高优先级事件
        const queueItem = this.state.flowControl.incidentQueue.shift();
        const incident = this.eventRegistry.get(queueItem.id || queueItem);
        
        if (!incident) {
            console.error(`Incident not found: ${queueItem.id || queueItem}`);
            this.advance();
            return;
        }
        
        // 记录当前incident
        this.state.flowControl.currentIncident = incident.id;
        
        // 显示突发事件
        this._notifyUI('showIncident', { event: incident });
    }
    
    /**
     * 恢复正常流程
     */
    _resumeRegularFlow() {
        if (this.state.flowControl.resumeContext) {
            this.state.flowControl.mode = 'regular';
            this.state.flowControl.currentIncident = null;
            this.state.flowControl.resumeContext = null;
        }
        
        this.advance();
    }
    
    /**
     * 添加突发事件到队列 (V2: 带优先级)
     */
    _queueIncident(incidentId) {
        const incident = this.eventRegistry.get(incidentId);
        if (!incident) {
            console.warn(`Incident not found: ${incidentId}`);
            return;
        }
        
        // 检查条件
        if (incident.conditions && !this._checkEventConditions(incident.conditions)) {
            return;
        }
        
        // 检查冷却
        if (incident.cooldownDays) {
            const lastTrigger = this.state.eventTracking.eventCooldowns[incidentId];
            if (lastTrigger) {
                const daysPassed = this.state.day - lastTrigger;
                if (daysPassed < incident.cooldownDays) {
                    return;
                }
            }
        }
        
        // 检查once
        if (incident.once && this.state.eventTracking.playedOnceEvents.includes(incidentId)) {
            return;
        }
        
        // 检查是否已在队列
        const existingIndex = this.state.flowControl.incidentQueue.findIndex(
            item => (item.id || item) === incidentId
        );
        if (existingIndex !== -1) {
            return;
        }
        
        // 包装成对象
        const queueItem = {
            id: incidentId,
            priority: incident.incidentPriority || 0,
            queuedAt: { day: this.state.day, period: this.state.period }
        };
        
        // 按优先级插入
        const queue = this.state.flowControl.incidentQueue;
        const insertIndex = queue.findIndex(item => item.priority < queueItem.priority);
        
        if (insertIndex === -1) {
            queue.push(queueItem);
        } else {
            queue.splice(insertIndex, 0, queueItem);
        }
        
        // 限制队列长度
        if (queue.length > 5) {
            console.warn('Incident queue overflow, dropping lowest priority');
            queue.pop();
        }
    }
    
    /**
     * 检查事件条件
     */
    _checkEventConditions(conditions) {
        // 天数
        if (conditions.day && this.state.day !== conditions.day) {
            return false;
        }
        
        // 天数范围
        if (conditions.dayRange) {
            const { min, max } = conditions.dayRange;
            if (this.state.day < min || this.state.day > max) {
                return false;
            }
        }
        
        // 数值范围
        if (conditions.minStats) {
            for (const [stat, min] of Object.entries(conditions.minStats)) {
                if (this.state[stat] < min) return false;
            }
        }
        
        if (conditions.maxStats) {
            for (const [stat, max] of Object.entries(conditions.maxStats)) {
                if (this.state[stat] > max) return false;
            }
        }
        
        // 状态要求
        if (conditions.requiredStatuses) {
            for (const status of conditions.requiredStatuses) {
                if (!this.state.statusEffects[status] || this.state.statusEffects[status] === 0) {
                    return false;
                }
            }
        }
        
        // 章节
        if (conditions.chapter) {
            const currentChapter = this.getCurrentChapter();
            if (currentChapter.id !== conditions.chapter) {
                return false;
            }
        }
        
        // 标记
        if (conditions.requiredFlags) {
            for (const flag of conditions.requiredFlags) {
                if (!this.state.eventTracking.chapterFlags[flag]) {
                    return false;
                }
            }
        }
        
        return true;
    }
    
    // ========== 状态变更管线 (核心!) ==========
    
    /**
     * 处理选择 (Effect Pipeline) (V2: 带锁)
     */
    async processChoice(eventId, choiceIndex) {
        // 检查锁
        if (this.locks.processing) {
            console.warn('Already processing a choice, ignoring duplicate');
            return { success: false, reason: 'locked' };
        }
        
        try {
            // 上锁
            this.locks.processing = true;
            
            // 通知UI
            this._notifyUI('choiceProcessing', { locked: true });
            
            // 实际处理
            await this._processChoiceInternal(eventId, choiceIndex);
            
            return { success: true };
            
        } finally {
            // 解锁
            this.locks.processing = false;
            
            // 通知UI
            this._notifyUI('choiceProcessing', { locked: false });
        }
    }
    
    /**
     * 内部处理逻辑
     */
    async _processChoiceInternal(eventId, choiceIndex) {
        const event = this.eventRegistry.get(eventId);
        if (!event) {
            console.error(`Event not found: ${eventId}`);
            return;
        }
        
        const choice = event.choices[choiceIndex];
        if (!choice) {
            console.error(`Choice ${choiceIndex} not found in event ${eventId}`);
            return;
        }
        
        console.log(`Processing choice: ${event.title} -> ${choice.text}`);
        
        // === 阶段1: beforeChoiceResolve hook ===
        const beforeResults = await this._callHook(
            'beforeChoiceResolve',
            this.state,
            event,
            choice,
            this.context
        );
        
        // 检查是否被阻止
        if (beforeResults.blockChoice) {
            this._notifyUI('choiceBlocked', {
                reason: beforeResults.blockReason
            });
            return;
        }
        
        // === 阶段2: 应用效果 ===
        const appliedEffects = this._applyEffects(choice, beforeResults.effectModifiers || {});
        
        // === 阶段3: afterChoiceResolve hook ===
        const afterResults = await this._callHook(
            'afterChoiceResolve',
            this.state,
            event,
            choice,
            appliedEffects,
            this.context
        );
        
        // 收集额外效果
        if (afterResults.additionalEffects) {
            this._applyRawEffects(afterResults.additionalEffects);
        }
        
        // === 阶段4: 记录事件 ===
        this._recordEvent(eventId, event);
        
        // === 阶段5: 检查Game Over ===
        if (this._checkGameOver()) {
            return; // 游戏结束
        }
        
        // === 阶段6: 后续流程 ===
        await this._handleFollowup(choice);
        
        // === 阶段7: 通知UI ===
        this._notifyUI('choiceResolved', {
            event,
            choice,
            effects: appliedEffects,
            consequence: choice.consequence,
            consequenceStyle: choice.consequenceStyle || 'info'
        });
        
        // === 阶段8: 统一流程收口 ===
        this.continueAfterChoice(event, choice);
    }
    
    /**
     * 选择处理后的统一流程收口 (V2新增)
     */
    continueAfterChoice(event, choice) {
        // 如果这次处理的是突发事件（以事件类别为准，更稳妥）
        const isIncidentChoice = !!event && (event.category === 'incident' || this.state.flowControl.mode === 'incident');
        
        if (isIncidentChoice) {
            // 标记当前突发事件已消费，避免留在同一题面上被重复点击
            this.state.flowControl.currentIncident = null;
            
            // 处理后续流程（如立即召见太医）——仍走Kernel incident队列，不由UI直接showEvent
            if (choice && choice.nextFlow === 'callDoctor') {
                this._queueIncident('incident_doctor_treatment');
            }
            
            // 保持 mode=incident，直到内核自行决定“继续突发”还是“恢复regular”。
            // 注意：UI目前会在 choiceResolved 回调中延时判断 flowMode 决定是否 nextPeriod，
            // 因此这里需要延后一点，让UI在 incident 模式下完成提示展示，避免它误推进 regular 时段。
            const TRANSITION_DELAY_MS = 450;
            
            setTimeout(async () => {
                // 游戏可能已结束/暂停
                if (!this.isRunning || this.isPaused) return;
                
                // 若还有待处理突发（例如太医），继续突发流程；否则恢复常规流程。
                if (this.state.flowControl.incidentQueue.length > 0) {
                    await this.advance(); // _advanceInternal 会优先走 _handleIncident()
                } else {
                    this._resumeRegularFlow();
                }
            }, TRANSITION_DELAY_MS);
            return;
        }
        
        // regular事件：由UI在展示完结果后调用 nextPeriod()（现阶段兼容实现）
    }
    
    /**
     * 应用效果(带修正)
     */
    _applyEffects(choice, modifiers = {}) {
        const applied = {
            base: {},
            modified: {},
            hidden: {},
            status: {}
        };
        
        // 基础效果
        if (choice.effects) {
            Object.entries(choice.effects).forEach(([stat, value]) => {
                applied.base[stat] = value;
                
                // 应用修正
                let modified = value;
                const multiplierKey = stat + 'CostMultiplier';
                if (value < 0 && modifiers[multiplierKey]) {
                    modified = Math.floor(value * modifiers[multiplierKey]);
                }
                const gainKey = stat + 'GainMultiplier';
                if (value > 0 && modifiers[gainKey]) {
                    modified = Math.floor(value * modifiers[gainKey]);
                }
                
                applied.modified[stat] = modified;
                
                this.state[stat] = this._clampStat(
                    this.state[stat] + modified,
                    stat
                );
            });
        }
        
        // 隐藏效果
        if (choice.hiddenEffects) {
            Object.entries(choice.hiddenEffects).forEach(([stat, value]) => {
                applied.hidden[stat] = value;
                this.state.hiddenStats[stat] = this._clampHiddenStat(
                    this.state.hiddenStats[stat] + value
                );
            });
        }
        
        // 状态效果
        if (choice.statusEffects) {
            Object.entries(choice.statusEffects).forEach(([status, value]) => {
                applied.status[status] = value;
                
                if (typeof value === 'boolean') {
                    this.state.statusEffects[status] = value;
                } else {
                    this.state.statusEffects[status] = this._clampStatus(
                        (this.state.statusEffects[status] || 0) + value
                    );
                }
            });
        }
        
        // 关系效果
        if (choice.relationshipEffects && choice.relationshipEffects.concubines) {
            Object.entries(choice.relationshipEffects.concubines).forEach(([id, change]) => {
                const concubine = this.state.relationships.concubines.find(c => c.id === id);
                if (concubine) {
                    concubine.favor = Math.max(0, Math.min(100, concubine.favor + change));
                }
            });
        }
        
        // 标记效果
        if (choice.flagEffects) {
            if (choice.flagEffects.set) {
                choice.flagEffects.set.forEach(flag => {
                    this.state.eventTracking.chapterFlags[flag] = true;
                });
            }
            if (choice.flagEffects.unset) {
                choice.flagEffects.unset.forEach(flag => {
                    delete this.state.eventTracking.chapterFlags[flag];
                });
            }
        }

        // ── V2.3.4: 涟漪效果 ─────────────────────────────────
        // rippleEffects 不直接改 gameState 核心数值，
        // 而是透传给 WorldRippleModule（Module 5）的 afterChoiceResolve hook 处理。
        // 这里只做标记，实际写入在 Module 5 hook 中完成。
        if (choice.rippleEffects && Object.keys(choice.rippleEffects).length > 0) {
            applied.ripple = choice.rippleEffects;
            // 同步到 _pendingRippleEffects 供 hook 读取（hook 读后自行清空）
            this._pendingRippleEffects = choice.rippleEffects;
        }

        return applied;
    }
    
    /**
     * 应用原始效果(不带修正,供hooks使用)
     */
    _applyRawEffects(effects) {
        Object.entries(effects).forEach(([stat, value]) => {
            if (this.state.hasOwnProperty(stat)) {
                this.state[stat] = this._clampStat(this.state[stat] + value, stat);
            }
        });
    }
    
    /**
     * 数值限制
     */
    _clampStat(value, stat) {
        return Math.max(EngineConfig.STAT_MIN, Math.min(EngineConfig.STAT_MAX, Math.floor(value)));
    }
    
    _clampHiddenStat(value) {
        return Math.max(0, Math.min(EngineConfig.HIDDEN_STAT_MAX, value));
    }
    
    _clampStatus(value) {
        return Math.max(0, Math.min(EngineConfig.STATUS_MAX_LEVEL, value));
    }
    
    /**
     * 记录事件(去重/冷却/once)
     */
    _recordEvent(eventId, event) {
        // 去重
        this.state.eventTracking.recentEvents.push(eventId);
        if (this.state.eventTracking.recentEvents.length > 5) {
            this.state.eventTracking.recentEvents.shift();
        }
        
        // 冷却
        if (event.cooldownDays) {
            this.state.eventTracking.eventCooldowns[eventId] = this.state.day;
        }
        
        // once
        if (event.once) {
            this.state.eventTracking.playedOnceEvents.push(eventId);
        }
    }
    
    /**
     * 处理后续流程
     */
    async _handleFollowup(choice) {
        // 插入突发事件
        if (choice.queueIncident) {
            this._queueIncident(choice.queueIncident);
        }
        
        // nextFlow现在由continueAfterChoice统一处理
        
        // 延迟效果 (TODO)
        if (choice.delayedEffects && choice.delayedEffects.daysDelay) {
            // 实现延迟效果系统
        }
    }
    
    // ========== V2.3.4: 策略推进 / 交内阁处理 ==========
    //
    // 设计原则（对应开发日志方案C）：
    //   · 仅在满足安全条件时开放（局势稳定、无重症、无高危涟漪）
    //   · 玩家主动选择，不自动触发
    //   · 必有代价：信息流损耗 + 内阁自治微增 + 低概率遗留问题事件
    //   · 代价随"累计使用次数"和"当前涟漪危险度"动态缩放
    //   · 频繁使用 → bureaucraticAutonomy 累积 → Module 5 触发涟漪警告
    //
    // 调用链：
    //   UI点击"交内阁处理"
    //     → kernel.requestCouncilAdvance()         (公开入口，带锁)
    //       → _checkCouncilConditions()            (安全检查，可复用于UI预渲染)
    //       → _executeCouncilAdvance()             (执行跳转)
    //         → onCouncilAdvance hook              (各模块附加代价/检查)
    //         → _councilAutoProcess(period)        (内阁代理处理逻辑)
    //         → _notifyUI('councilAdvanceDone')    (通知UI渲染结果摘要)
    // ──────────────────────────────────────────────────────────────

    /**
     * 策略推进安全检查
     * 可在发出 showPeriodChoice 前调用（用于附带 councilOption 信息），
     * 也可作为独立查询（UI tooltip 用）。
     *
     * 不可推进条件（任一满足则 available=false）：
     *   1. 当前 incidentQueue 非空（有突发事件待处理）
     *   2. 龙体危重（health < 25 或 exhausted）
     *   3. 战争风险高（ripple.warRisk >= 7）
     *   4. 架空皇权风险极高（ripple.powerUsurpRisk >= 8）
     *   5. 当天已经使用过一次策略推进
     *   6. 处于夜晚/incident 流程模式
     *
     * 风险等级：
     *   low    — 日常稳定，无明显隐患
     *   medium — 存在涟漪变量偏高或龙体略差
     *   high   — 勉强可用但风险显著，UI 应明显警示
     *
     * @returns {{ available, riskLevel, risks: string[], skipCount, blockReason }}
     */
    _checkCouncilConditions() {
        const s      = this.state;
        const ripple = (s.moduleData && s.moduleData.worldRipple) || {};
        const status = s.statusEffects || {};

        // ── 硬性阻断 ───────────────────────────────────────────

        if (s.flowControl.mode !== 'regular') {
            return { available: false, blockReason: '当前不在常规流程中' };
        }
        if (s.flowControl.incidentQueue.length > 0) {
            return { available: false, blockReason: '尚有紧急事务待处理' };
        }
        if (s.statusEffects.exhausted) {
            return { available: false, blockReason: '龙体精疲力竭，无力下令' };
        }
        if (s.health < 25) {
            return { available: false, blockReason: '龙体危重，不宜分心于内阁事务' };
        }
        if ((ripple.warRisk || 0) >= 7) {
            return { available: false, blockReason: '战事一触即发，此刻不可懈怠' };
        }
        if ((ripple.powerUsurpRisk || 0) >= 8) {
            return { available: false, blockReason: '皇权岌岌可危，此时交权极为不妥' };
        }
        // 今日已使用过
        if (s.eventTracking.chapterFlags['_councilUsedToday']) {
            return { available: false, blockReason: '今日已交内阁处理过一次' };
        }
        // 夜晚之前最后一个时段（戌时）不开放，避免跳过夜晚
        const remainingPeriods = EngineConfig.PERIODS.length - s.period - 1;
        if (remainingPeriods <= 1) {
            return { available: false, blockReason: '已近夜晚，无可推进的时段' };
        }

        // ── 风险评级 ───────────────────────────────────────────

        const risks      = [];
        let   riskLevel  = 'low';
        let   riskScore  = 0;

        // 涟漪变量风险
        if ((ripple.intelFlow || 10) <= 4) {
            risks.push('奏报已不畅通，交内阁将进一步减少信息来源');
            riskScore += 2;
        }
        if ((ripple.bureaucraticAutonomy || 0) >= 5) {
            risks.push('内阁自主性已偏高，频繁交权将加剧架空风险');
            riskScore += 2;
        }
        if ((ripple.borderTension || 0) >= 4) {
            risks.push('边境局势紧张，可能错过重要军情');
            riskScore += 1;
        }
        if ((ripple.warRisk || 0) >= 4) {
            risks.push('战争风险偏高，内阁代理处置可能偏于保守');
            riskScore += 2;
        }
        if ((ripple.courtTrustSplit || 0) >= 5) {
            risks.push('朝堂已有分歧，内阁代理处置可能被各方利用');
            riskScore += 1;
        }
        // 龙体
        if (s.health < 45) {
            risks.push('龙体欠佳，内阁官员可能借机扩大行事范围');
            riskScore += 1;
        }
        // 过劳
        if ((status.overworked || 0) >= 2) {
            risks.push('您已过劳，交内阁处理可让龙体稍作恢复');
            // 这是正向提示，不增加 riskScore
        }
        // 累计使用次数
        const totalDelegated = this._councilState.totalDelegated || 0;
        if (totalDelegated >= 10) {
            risks.push('已多次交内阁处理，内阁倚重程度日增');
            riskScore += 1;
        }

        if (riskScore >= 5)      riskLevel = 'high';
        else if (riskScore >= 2) riskLevel = 'medium';

        // 预计跳过几个时段（至少2个，至多跳到夜晚前一个时段）
        const skipCount = Math.min(remainingPeriods - 1, 3);

        return { available: true, riskLevel, risks, skipCount };
    }

    /**
     * 请求策略推进（玩家触发的公开入口）
     *
     * @param {boolean} dryRun  true=仅返回检查结果不执行（供UI展示确认框用）
     * @returns {Promise<{success, riskLevel, risks, blockReason, summary}>}
     */
    async requestCouncilAdvance(dryRun = false) {
        // 前置检查
        const check = this._checkCouncilConditions();
        if (!check.available) {
            this._notifyUI('councilAdvanceBlocked', { reason: check.blockReason });
            return { success: false, blockReason: check.blockReason };
        }

        if (dryRun) {
            // 仅返回预览信息，不执行
            return {
                success:   true,
                dryRun:    true,
                riskLevel: check.riskLevel,
                risks:     check.risks,
                skipCount: check.skipCount,
            };
        }

        // 执行推进（带 processing 锁）
        if (this.locks.processing) {
            return { success: false, blockReason: '当前有其他操作正在处理' };
        }
        try {
            this.locks.processing = true;
            this._notifyUI('choiceProcessing', { locked: true });
            await this._executeCouncilAdvance(check);
            return { success: true };
        } finally {
            this.locks.processing = false;
            this._notifyUI('choiceProcessing', { locked: false });
        }
    }

    /**
     * 执行策略推进
     * 流程：
     *   1. 标记今日已使用
     *   2. 调用 onCouncilAdvance hook（各模块可附加代价/阻止）
     *   3. 内阁代理处理被跳过的时段（保守模拟）
     *   4. 快进 period 指针到跳过后的位置
     *   5. 应用代价（信息流损耗、内阁自治增加、低概率遗留事件）
     *   6. 通知 UI 渲染结果摘要
     *   7. 继续常规流程（advance）
     *
     * @param {{ riskLevel, risks, skipCount }} check  来自 _checkCouncilConditions
     */
    async _executeCouncilAdvance(check) {
        const s          = this.state;
        const skipped    = [];
        const autoLog    = [];   // 内阁代理处置摘要（文案）
        const skipCount  = check.skipCount;

        // ── 1. 标记今日已用 ───────────────────────────────────
        s.eventTracking.chapterFlags['_councilUsedToday'] = true;
        this._councilState.totalDelegated++;

        // 同步到 ripple（Module 5 的 councilDelegationCount）
        if (s.moduleData && s.moduleData.worldRipple) {
            const rd = s.moduleData.worldRipple;
            rd.councilDelegationCount = (rd.councilDelegationCount || 0) + 1;
            // bureaucraticAutonomy 根据累计次数阶梯增长
            const delegated = rd.councilDelegationCount;
            const autoIncrease = delegated <= 5 ? 0.3 : delegated <= 10 ? 0.5 : 0.8;
            rd.bureaucraticAutonomy = Math.min(10, (rd.bureaucraticAutonomy || 0) + autoIncrease);
        }

        // ── 2. 调用 onCouncilAdvance hook ─────────────────────
        const hookResult = await this._callHook(
            'onCouncilAdvance',
            s,
            { skipCount, riskLevel: check.riskLevel },
            this.context
        );

        // hook 阻断（极端情况，如战争突发在 hook 中被检测）
        if (hookResult.blocked) {
            console.warn('[CouncilAdvance] blocked by hook:', hookResult.blockReason);
            this._notifyUI('councilAdvanceBlocked', { reason: hookResult.blockReason });
            // 撤销标记
            delete s.eventTracking.chapterFlags['_councilUsedToday'];
            this._councilState.totalDelegated--;
            return;
        }

        // ── 3. 内阁代理处理各时段 ──────────────────────────────
        for (let i = 0; i < skipCount; i++) {
            const nextIdx = s.period + 1 + i;
            if (nextIdx >= EngineConfig.PERIODS.length - 1) break; // 不跳过夜晚
            const pDef = EngineConfig.PERIODS[nextIdx];
            skipped.push(pDef);
            const result = this._councilAutoProcess(pDef);
            if (result.log) autoLog.push(result.log);
            if (result.effects) this._applyRawEffects(result.effects);
        }

        // ── 4. 快进 period 指针 ────────────────────────────────
        s.period = Math.min(
            s.period + skipCount,
            EngineConfig.PERIODS.length - 2   // 最多到夜晚前一格
        );
        this._councilState.skippedPeriods = skipped;

        // ── 5. 应用固定代价 ────────────────────────────────────
        // 信息流损耗（跳过的时段越多、风险越高，损耗越大）
        const intelPenalty = check.riskLevel === 'high' ? -2
            : check.riskLevel === 'medium'  ? -1.5
            : -1;
        if (s.moduleData && s.moduleData.worldRipple) {
            const rd = s.moduleData.worldRipple;
            rd.intelFlow = Math.max(0, Math.min(10, (rd.intelFlow || 10) + intelPenalty));
        }

        // hook 附加代价
        if (hookResult.riskPenalties && Object.keys(hookResult.riskPenalties).length > 0) {
            this._applyRawEffects(hookResult.riskPenalties);
        }

        // ── 6. 低概率遗留问题事件 ──────────────────────────────
        // 风险越高、内阁自治越高 → 遗留事件概率越大
        const autonomy     = ((s.moduleData && s.moduleData.worldRipple) || {}).bureaucraticAutonomy || 0;
        const residualProb = check.riskLevel === 'high' ? 0.4
            : check.riskLevel === 'medium' ? 0.2
            : 0.1;
        const autonomyBonus = autonomy >= 7 ? 0.2 : autonomy >= 4 ? 0.1 : 0;
        if (this.rng.roll(residualProb + autonomyBonus)) {
            this._queueIncident('ripple_council_overreliance');
            autoLog.push('内阁处置后遗留一项事务，请陛下稍后亲自过目。');
        }

        // ── 7. 通知 UI ────────────────────────────────────────
        this._notifyUI('councilAdvanceDone', {
            skippedPeriods: skipped.map(p => p.name),
            autoLog,
            riskMessages:   hookResult.riskMessages || [],
            riskLevel:      check.riskLevel,
            newPeriod:      EngineConfig.PERIODS[s.period],
        });

        console.log(`[CouncilAdvance] Skipped ${skipped.length} periods. New period: ${s.period}`);

        // ── 8. 继续常规流程 ────────────────────────────────────
        this.advance();
    }

    /**
     * 内阁代理处理单个时段（保守模拟）
     *
     * 原则：
     *   · 内阁处置倾向"不作为"或"保守选择"
     *   · 结果比玩家亲自处理效益低20-40%
     *   · 不触发 rippleEffects（内阁没有皇帝的战略视野）
     *   · 返回文案 + 微量效果
     *
     * @param {{ id, name }} period
     * @returns {{ log: string, effects: object }}
     */
    _councilAutoProcess(period) {
        const s       = this.state;
        const effects = {};
        let   log     = '';

        switch (period.id) {
            case 'court':
                // 朝会：内阁例行处置，权力小增、略有信息损失
                effects.power = 2;
                log = `${period.name}·内阁例行主持朝会，诸事按旧例处置。`;
                break;

            case 'work':
                // 工作时段：内阁代批奏折，效果打折
                effects.power = 3;
                effects.popularity = -1;   // 内阁批复不如皇帝亲批得人心
                log = `${period.name}·内阁代批奏折数件，处置偏于保守。`;
                break;

            case 'rest':
                // 午休：本就是休息，直接恢复龙体（这是策略推进的正向收益之一）
                effects.health = 1;
                log = `${period.name}·内阁处置政务，陛下得以小憩。`;
                break;

            case 'leisure':
                // 玩乐时段：内阁代为安排，权力微损（没有皇帝主导的气场）
                effects.power = -1;
                log = `${period.name}·内阁自行安排事务，未有特别之举。`;
                break;

            case 'dinner':
                // 晚膳：内阁不处置政务，仅维持例行
                effects.treasury = -2;   // 例行开销
                log = `${period.name}·内务府按例安排，无政务决策。`;
                break;

            case 'evening':
                // 酉时：处理零散事务
                effects.power = 1;
                log = `${period.name}·内阁处理散件文书，无大事上报。`;
                break;

            default:
                log = `${period.name}·内阁代为处置，未见异常。`;
        }

        // 应用过劳恢复（策略推进期间皇帝没有劳碌）
        if (s.statusEffects.overworked > 0) {
            s.statusEffects.overworked = Math.max(
                0,
                s.statusEffects.overworked - 0.3
            );
        }

        return { log, effects };
    }

    // ========== 时段推进 ==========
    
    /**
     * 进入下一时段
     */
    async nextPeriod() {
        this.state.period++;
        
        // 检查是否到了一天结束
        if (this.state.period >= EngineConfig.PERIODS.length) {
            // 进入夜晚阶段
            await this._enterNightPhase();
        } else {
            // 继续常规时段
            // 检查Game Over
            if (this._checkGameOver()) return;
            
            // 继续游戏
            this.advance();
        }
    }
    
    /**
     * 进入夜晚阶段 (新增)
     */
    async _enterNightPhase() {
        console.log('进入夜晚阶段...');
        
        // 切换流程模式
        this.state.flowControl.mode = 'night';
        
        // 调用beforeNightChoice hook获取警告
        const beforeResults = await this._callHook(
            'beforeNightChoice',
            this.state,
            this.context
        );
        
        // 通知UI显示夜晚选择
        this._notifyUI('showNightChoice', {
            warnings: beforeResults.warnings || [],
            risks: beforeResults.risks || {}
        });
    }
    
    /**
     * 处理夜晚选择 (新增)
     */
    async resolveNightChoice(nightChoice) {
        console.log(`夜晚选择: ${nightChoice}`);
        
        // 调用afterNightChoice hook
        const afterResults = await this._callHook(
            'afterNightChoice',
            this.state,
            nightChoice,
            this.context
        );
        
        // 应用额外效果
        if (afterResults.additionalEffects) {
            this._applyRawEffects(afterResults.additionalEffects);
        }
        
        // 调用原有的onNightEnd hook (来自StatusModule)
        const nightEndResults = await this._callHook(
            'onNightEnd',
            this.state,
            nightChoice,
            this.context
        );
        
        // 应用状态更新
        if (nightEndResults.statusUpdates) {
            Object.entries(nightEndResults.statusUpdates).forEach(([status, value]) => {
                if (typeof value === 'boolean') {
                    this.state.statusEffects[status] = value;
                } else {
                    this.state.statusEffects[status] = value;
                }
            });
        }
        
        // 通知UI
        this._notifyUI('nightChoiceResolved', {
            nightChoice,
            effects: afterResults.additionalEffects
        });
        
        // 夜晚阶段结束，进入每日结算
        await this._endDay();
        await this._startNewDay();
        
        // 检查Game Over
        if (this._checkGameOver()) return;
        
        // 恢复regular模式
        this.state.flowControl.mode = 'regular';
        
        // 继续游戏
        this.advance();
    }
    
    /**
     * 结束一天
     */
    async _endDay() {
        console.log(`Day ${this.state.day} ending...`);
        
        // 每日结算hook
        const results = await this._callHook(
            'onDailySettlement',
            this.state,
            this.context
        );
        
        // 应用成本和惩罚
        if (results.costs) {
            this._applyRawEffects(results.costs);
        }
        if (results.penalties) {
            this._applyRawEffects(results.penalties);
        }
        
        // 通知UI
        this._notifyUI('dailySettlement', {
            costs: results.costs || {},
            penalties: results.penalties || {},
            messages: results.messages || []
        });
    }
    
    /**
     * 开始新一天
     */
    async _startNewDay() {
        this.state.period = 0;
        this.state.day++;

        console.log(`Day ${this.state.day} starting...`);

        // ── V2.3.4: 重置策略推进今日标记 ─────────────────────
        delete this.state.eventTracking.chapterFlags['_councilUsedToday'];
        this._councilState.skippedPeriods = [];
        this._councilState.available      = false;
        
        // 新一天hook
        const results = await this._callHook(
            'onDayStart',
            this.state,
            this.context
        );
        
        // 处理状态变化
        if (results.statusChanges) {
            Object.entries(results.statusChanges).forEach(([status, value]) => {
                if (typeof value === 'boolean') {
                    this.state.statusEffects[status] = value;
                } else {
                    this.state.statusEffects[status] = value;
                }
            });
        }
        
        // 处理要添加的事件
        if (results.eventsToQueue) {
            results.eventsToQueue.forEach(eventId => {
                this._queueIncident(eventId);
            });
        }
    }
    
    // ========== Game Over检查 ==========
    
    /**
     * 检查游戏结束
     */
    _checkGameOver() {
        let ending = null;
        
        if (this.state.health <= 0) {
            ending = { id: 'death', title: '💀 驾崩', text: '龙驭宾天...' };
        } else if (this.state.popularity <= 0) {
            ending = { id: 'rebellion', title: '⚔️ 民变', text: '民心尽失...' };
        } else if (this.state.treasury <= 0) {
            ending = { id: 'bankrupt', title: '💰 国库空虚', text: '国家瘫痪...' };
        } else if (this.state.military <= 0) {
            ending = { id: 'invasion', title: '🗡️ 外敌入侵', text: '边关失守...' };
        } else if (this.state.power <= 0) {
            ending = { id: 'powerless', title: '👑 大权旁落', text: '权臣当道...' };
        } else if (this._checkVictory()) {
            ending = { id: 'victory', title: '🏆 千古明君', text: '四海升平!' };
        }
        
        if (ending) {
            this.isRunning = false;
            this._notifyUI('gameOver', { ending, days: this.state.day });
            return true;
        }
        
        return false;
    }
    
    /**
     * 检查胜利条件
     */
    _checkVictory() {
        return this.state.day >= 365 &&
               this.state.popularity >= 70 &&
               this.state.treasury >= 60 &&
               this.state.military >= 60 &&
               this.state.power >= 60 &&
               this.state.health >= 40;
    }
    
    // ========== 工具方法 ==========
    
    /**
     * 获取当前章节
     */
    getCurrentChapter() {
        const day = this.state.day;
        for (const [id, chapter] of Object.entries(EngineConfig.CHAPTERS)) {
            if (day >= chapter.start && day <= chapter.end) {
                return { id, ...chapter };
            }
        }
        return { id: 'late', ...EngineConfig.CHAPTERS.late };
    }
    
    /**
     * 通知UI (使用EventBus)
     */
    _notifyUI(eventType, data) {
        this.eventBus.emit(eventType, data);
    }
    
    /**
     * 存档
     */
    save() {
        const saveData = {
            version:   '2.3.4',
            timestamp: Date.now(),
            state:     SchemaUtils.deepClone(this.state),
            rngState:  this.rng.getState(),
            // V2.3.4: 策略推进运行时数据
            councilTotalDelegated: this._councilState.totalDelegated,
        };

        return saveData;
    }

    /**
     * 读档
     */
    load(saveData) {
        // 验证
        const validation = SaveMigrationSystem.validate(saveData);
        if (!validation.valid) {
            console.error('Invalid save:', validation.errors);
            return false;
        }

        // 迁移
        if (saveData.version !== '2.3.4') {
            saveData = SaveMigrationSystem.migrate(
                saveData,
                saveData.version,
                '2.3.4'
            );
        }

        // 加载
        this.state = saveData.state;
        if (saveData.rngState) {
            this.rng.setState(saveData.rngState);
        }
        // V2.3.4: 恢复策略推进计数
        if (saveData.councilTotalDelegated !== undefined) {
            this._councilState.totalDelegated = saveData.councilTotalDelegated;
        }
        this.isRunning = true;

        return true;
    }
}

// ========== 导出 ==========

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameKernel, SeededRNG, EventBus, StatusManager };
}