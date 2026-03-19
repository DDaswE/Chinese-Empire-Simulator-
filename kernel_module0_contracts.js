// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块0: 数据契约 / Schema / 插件接口
// ==========================================

/**
 * 这是整个引擎最重要的模块
 * 定义了所有模块必须遵守的数据结构和接口
 * 
 * 原则:
 * - 所有模块通过这里定义的接口通信
 * - 字段名、类型、结构在这里统一
 * - 任何新增字段都要先在这里定义
 */

// ========== 游戏状态结构 (GameState) ==========

/**
 * GameState Schema
 * 
 * 核心原则:
 * - 所有状态字段都在这里定义
 * - 模块只能通过 Kernel 修改状态
 * - 保持版本号,用于存档迁移
 */
const GameStateSchema = {
    // === 元数据 ===
    version: '2.3.0',           // 存档版本
    gameId: null,               // 游戏唯一ID
    
    // === 时间 ===
    day: 1,                     // 当前天数
    period: 0,                  // 当前时段(0-8)
    
    // === 核心数值 ===
    popularity: 50,             // 民心 (0-100)
    treasury: 50,               // 国库 (0-100)
    military: 50,               // 军力 (0-100)
    power: 50,                  // 权力 (0-100)
    health: 100,                // 寿命 (0-100)
    
    // === 隐藏状态 ===
    hiddenStats: {
        taxPressure: 0,         // 税压 (0-10)
        warWeariness: 0,        // 兵疲 (0-10)
        courtCorruption: 0,     // 腐败 (0-10)
    },
    
    // === 流程控制 (Kernel) ===
    flowControl: {
        mode: 'regular',        // 'regular' | 'incident' | 'paused'
        incidentQueue: [],      // 待处理突发事件
        resumeContext: null,    // 恢复点
        pendingActions: [],     // 待执行动作
    },
    
    // === 状态效果系统 (Module 2) ===
    statusEffects: {
        // 疾病
        cold: 0,                // 风寒 (0-3)
        fever: 0,               // 发热 (0-3)
        weakness: 0,            // 虚弱 (0-3)
        // 疲劳
        overworked: 0,          // 过劳 (0-3)
        exhausted: false,       // 精疲力竭
        // 正面
        wellRested: false,      // 休息充分
        energetic: false,       // 精力充沛
    },
    
    // === 行为追踪 (Module 2) ===
    behaviorTracking: {
        todayWorkCount: 0,      // 今日勤政次数
        todayLeisureCount: 0,   // 今日玩乐次数
        nightStreak: 0,         // 连续侍寝
        sleepStreak: 0,         // 连续早睡
        lastNightChoice: null,  // 'sleep' | 'concubine' | 'doctor'
    },
    
    // === 事件管理 (Module 3) ===
    eventTracking: {
        recentEvents: [],       // 最近事件ID(去重用)
        eventCooldowns: {},     // {eventId: lastTriggeredDay}
        playedOnceEvents: [],   // 已触发的once事件
        chapterFlags: {},       // 章节标记
    },
    
    // === 角色关系 (Module 3+) ===
    relationships: {
        concubines: [
            { id: 'li', name: '李贵妃', favor: 50, type: 'power' },
            { id: 'wang', name: '王昭仪', favor: 30, type: 'popularity' },
            { id: 'zhang', name: '张美人', favor: 40, type: 'health' },
            { id: 'zhao', name: '赵才人', favor: 20, type: 'treasury' },
            { id: 'liu', name: '刘婕妤', favor: 35, type: 'military' },
            { id: 'chen', name: '陈淑女', favor: 25, type: 'balanced' }
        ],
        ministers: {},          // 大臣关系(预留)
        factions: {},           // 党派关系(预留)
    },
    
    // === 模块私有数据 (扩展区) ===
    moduleData: {
        // 各模块可以存放私有数据
        // 格式: { moduleName: {...} }
    }
};

// ========== 事件结构 (Event) ==========

/**
 * Event Schema
 * 
 * 核心原则:
 * - 尽量数据化,少用函数
 * - 特殊逻辑用 handler 映射
 */
const EventSchema = {
    // === 基础信息 ===
    id: '',                     // 唯一标识 (必需)
    title: '',                  // 标题
    description: '',            // 描述
    
    // === 分类标签 ===
    tags: [],                   // ['court', 'work', 'illness', ...]
    category: '',               // 'daily' | 'incident' | 'script'
    phase: 'regular',           // 'regular' | 'incident'
    scene: '',                  // 场景背景ID
    character: '',              // character portrait ID, e.g. 'doctor', 'minister', 'general', 'envoy', 'concubine_li', etc.

    // === 触发控制 ===
    conditions: {
        day: null,              // 指定天数
        dayRange: null,         // {min, max}
        chapter: null,          // 'early' | 'mid' | 'late'
        minStats: {},           // {popularity: 30, ...}
        maxStats: {},           // {health: 50, ...}
        requiredStatuses: [],   // ['cold', 'overworked']
        requiredFlags: [],      // 章节标记
        customCheck: null,      // handler id
    },
    
    once: false,                // 是否只触发一次
    cooldownDays: 0,            // 冷却天数
    weight: 1,                  // 随机权重
    
    // === 选项 ===
    choices: [
        // ChoiceSchema (见下)
    ],
    
    // === UI提示 ===
    uiHints: {
        isWarning: false,       // 是否显示为警告
        showStatusWarning: true,// 是否显示状态警告
        modalStyle: 'default',  // 'default' | 'warning' | 'danger'
    },
    
    // === 元数据 ===
    meta: {
        author: '',             // 事件作者
        version: '',            // 事件版本
        notes: '',              // 备注
    }
};

// ========== 选项结构 (Choice) ==========

const ChoiceSchema = {
    text: '',                   // 选项文本
    subtext: '',                // 副文本说明
    
    // === 效果 (核心) ===
    effects: {
        popularity: 0,
        treasury: 0,
        military: 0,
        power: 0,
        health: 0,
    },
    
    // === 隐藏效果 ===
    hiddenEffects: {
        taxPressure: 0,
        warWeariness: 0,
        courtCorruption: 0,
    },
    
    // === 状态效果 ===
    statusEffects: {
        cold: 0,
        fever: 0,
        overworked: 0,
        // ... 其他状态
    },
    
    // === 关系效果 ===
    relationshipEffects: {
        concubines: {},         // {id: favorChange}
        ministers: {},
    },
    
    // === 标记效果 ===
    flagEffects: {
        set: [],                // 设置标记
        unset: [],              // 清除标记
    },
    
    // === 后续流程 ===
    nextFlow: null,             // 'callDoctor' | 'workDuringMeal' | handler
    followupEvent: null,        // 后续事件ID
    queueIncident: null,        // 插入突发事件ID
    
    // === 延迟效果 ===
    delayedEffects: {
        effects: {},            // 延迟的效果
        daysDelay: 1,           // 延迟天数
    },
    
    // === 条件显示 ===
    condition: null,            // 显示条件 (handler)
    disabled: false,            // 是否禁用
    disabledHint: '',           // 禁用提示
    
    // === 结果提示 ===
    consequence: '',            // 结果描述
    consequenceStyle: 'info',   // 'info' | 'success' | 'warning' | 'danger'
};

// ========== 状态效果结构 (StatusEffect) ==========

const StatusEffectSchema = {
    id: '',                     // 状态ID
    name: '',                   // 显示名称
    type: 'negative',           // 'negative' | 'positive' | 'neutral'
    level: 0,                   // 等级 (0-3)
    duration: -1,               // 持续天数 (-1=永久)
    stackable: true,            // 是否可叠加
    
    // === 效果修正 ===
    modifiers: {
        healthCostMultiplier: 1.0,
        powerGainMultiplier: 1.0,
        workEfficiencyMultiplier: 1.0,
    },
    
    // === 每日效果 ===
    dailyEffects: {
        health: 0,
        power: 0,
        // ...
    },
    
    // === 移除条件 ===
    removeConditions: {
        onNightSleep: false,    // 早睡移除
        onDayStart: false,      // 新一天移除
        onDurationEnd: true,    // 持续时间结束
    }
};

// ========== Hook生命周期 ==========

/**
 * Hook System
 * 
 * 模块通过hook接入游戏流程
 * 不直接修改状态,而是返回"请求/修正"
 */
const HookDefinitions = {
    // === 一天开始 ===
    onDayStart: {
        params: ['gameState', 'context'],
        returns: {
            statusChanges: {},      // 状态变化
            eventsToQueue: [],      // 要添加的事件
            flags: {}               // 要设置的标记
        }
    },
    
    // === 时段开始 ===
    onPeriodStart: {
        params: ['gameState', 'period', 'context'],
        returns: {
            incidentsToCheck: [],   // 要检查的突发事件
            periodModifiers: {}     // 时段修正
        }
    },
    
    // === 选择前 ===
    beforeChoiceResolve: {
        params: ['gameState', 'event', 'choice', 'context'],
        returns: {
            effectModifiers: {},    // 效果修正
            warnings: [],           // 警告信息
            blockChoice: false,     // 是否阻止
            blockReason: ''
        }
    },
    
    // === 选择后 ===
    afterChoiceResolve: {
        params: ['gameState', 'event', 'choice', 'results', 'context'],
        returns: {
            additionalEffects: {},  // 额外效果
            followupActions: []     // 后续动作
        }
    },
    
    // === 夜晚结束 ===
    onNightEnd: {
        params: ['gameState', 'nightChoice', 'context'],
        returns: {
            statusUpdates: {},      // 状态更新
            nextDayModifiers: {}    // 次日修正
        }
    },
    
    // === 每日结算 ===
    onDailySettlement: {
        params: ['gameState', 'context'],
        returns: {
            costs: {},              // 维持成本
            penalties: {},          // 惩罚
            messages: []            // 结算信息
        }
    }
};

// ========== 模块插件接口 ==========

/**
 * ModulePlugin Interface
 * 
 * 所有gameplay模块必须实现这个接口
 */
const ModulePluginInterface = {
    // === 基础信息 ===
    id: '',                     // 模块ID
    name: '',                   // 模块名称
    version: '',                // 模块版本
    dependencies: [],           // 依赖的模块ID
    
    // === 执行控制 (V2新增) ===
    priority: 100,              // 优先级 (数字越小越先执行)
    phase: 'normal',            // 执行阶段: 'pre' | 'normal' | 'post'
    
    // === 初始化 ===
    init: function(kernel) {
        // 注册到kernel
        // 返回: {success: boolean, error: string}
    },
    
    // === Hook注册 ===
    hooks: {
        onDayStart: null,       // 函数或null
        onPeriodStart: null,
        beforeChoiceResolve: null,
        afterChoiceResolve: null,
        onNightEnd: null,
        onDailySettlement: null,
    },
    
    // === 状态定义 ===
    defineStatuses: function() {
        // 返回本模块定义的状态列表
        // return: StatusEffectSchema[]
    },
    
    // === 事件定义 ===
    defineEvents: function() {
        // 返回本模块定义的事件
        // return: EventSchema[]
    },
    
    // === 清理 ===
    cleanup: function() {
        // 模块卸载时调用
    }
};

// ========== 存档版本与迁移 ==========

/**
 * Save Version & Migration
 * 
 * 处理不同版本存档的兼容
 */
const SaveMigrationSystem = {
    currentVersion: '2.3.0',
    
    // 版本历史
    versions: {
        '2.2.0': {
            changes: [
                'added: statusEffects',
                'added: behaviorTracking',
                'removed: workStreak'
            ]
        },
        '2.3.0': {
            changes: [
                'added: flowControl',
                'added: eventTracking.chapterFlags',
                'restructured: hiddenStats',
                'added: moduleData'
            ]
        }
    },
    
    // 迁移函数
    migrate: function(saveData, fromVersion, toVersion) {
        // 逐版本迁移
        // 返回迁移后的数据
    },
    
    // 验证存档
    validate: function(saveData) {
        // 检查存档是否有效
        // 返回: {valid: boolean, errors: []}
    }
};

// ========== 配置常量 ==========

const EngineConfig = {
    // 数值范围
    STAT_MIN: 0,
    STAT_MAX: 100,
    HIDDEN_STAT_MAX: 10,
    STATUS_MAX_LEVEL: 3,
    
    // 阈值
    THRESHOLDS: {
        warning: 30,
        danger: 15,
    },
    
    // 时段定义
    PERIODS: [
        { id: 'wakeup', name: '寅时', hour: 5 },
        { id: 'breakfast', name: '卯时', hour: 6 },
        { id: 'court', name: '辰时', hour: 7 },
        { id: 'work', name: '巳时', hour: 9 },
        { id: 'rest', name: '午时', hour: 11 },
        { id: 'dinner', name: '未时', hour: 13 },
        { id: 'leisure', name: '申时', hour: 15 },
        { id: 'evening', name: '酉时', hour: 17 },
        { id: 'night', name: '戌时', hour: 19 }
    ],
    
    // 章节定义
    CHAPTERS: {
        early: { start: 1, end: 10, name: '新君登基' },
        mid: { start: 11, end: 30, name: '朝局渐深' },
        late: { start: 31, end: 999, name: '内忧外患' }
    },
    
    // 每日成本
    DAILY_COSTS: {
        treasury: 3,
        military: 2,
    }
};

// ========== 工具函数 ==========

/**
 * Schema工具
 */
const SchemaUtils = {
    /**
     * 创建默认GameState
     */
    createDefaultGameState: function() {
        return JSON.parse(JSON.stringify(GameStateSchema));
    },
    
    /**
     * 验证Event格式
     */
    validateEvent: function(event) {
        const errors = [];
        
        if (!event.id) errors.push('Missing id');
        if (!event.title) errors.push('Missing title');
        if (!Array.isArray(event.choices) || event.choices.length === 0) {
            errors.push('Choices must be non-empty array');
        }
        if (event.cooldownDays && typeof event.cooldownDays !== 'number') {
            errors.push('cooldownDays must be number');
        }
        
        return { valid: errors.length === 0, errors };
    },
    
    /**
     * 深拷贝
     */
    deepClone: function(obj) {
        return JSON.parse(JSON.stringify(obj));
    },
    
    /**
     * 合并效果
     */
    mergeEffects: function(...effects) {
        const result = {};
        effects.forEach(e => {
            Object.keys(e).forEach(key => {
                result[key] = (result[key] || 0) + e[key];
            });
        });
        return result;
    }
};

// ========== 导出 ==========

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        GameStateSchema,
        EventSchema,
        ChoiceSchema,
        StatusEffectSchema,
        HookDefinitions,
        ModulePluginInterface,
        SaveMigrationSystem,
        EngineConfig,
        SchemaUtils
    };
}

/**
 * 模块0使用说明
 * 
 * 1. 所有新模块开发前,先来这里确认数据结构
 * 2. 需要新增字段? 先在Schema里定义
 * 3. 需要新增Hook? 先在HookDefinitions里注册
 * 4. 需要修改已有字段? 更新版本号,添加迁移函数
 * 
 * 这样可以避免:
 * - 字段名不一致
 * - 模块间数据冲突
 * - 存档版本混乱
 * - Hook调用顺序问题
 */
