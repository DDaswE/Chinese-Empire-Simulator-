// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块4: Night Phase Module - 夜晚阶段
// V2.3.3 完善版
//
// 原为 Module5，更名为 Module4
//
// 本版本改动 (对照开发日志):
//   [FIX] 夜晚选择正式纳入 kernel flowMode='night' 流程管控
//         UI 需调用 kernel.resolveNightChoice(choice)，不再自行处理效果
//   [FIX] afterNightChoice hook 返回值严格对齐 Module1 _mergeHookResults 接口
//         (返回 { additionalEffects } 对象，Module1 负责 _applyRawEffects)
//   [FIX] 过劳直接修改 gameState 的写法移除：
//         状态更新统一交由 onNightEnd hook (Module2 StatusSystemModule) 负责
//         afterNightChoice 只计算并返回数值效果
//   [NEW] beforeNightChoice 新增"太医"路线可用性检查（召见太医时提示病情）
//   [NEW] 侍寝妃嫔改用 kernel.rng 替代 Math.random()，保证随机可复现
//   [NEW] 连续早睡奖励分级：3天 +5权力 / 5天 额外 +5权力+3民心
//   [NEW] 召见太医（doctor）路线：nightStreak 归零，sleepStreak 保持不变
//         （召太医不算"破坏"早睡连续，体现对龙体负责的正向引导）
//   [OPT] _assessNightRisks 增加"精疲力竭"专项警告
//   [OPT] _getRandomConcubineEffect 改用 kernel.rng，并增加张美人/刘婕妤健康路线
// ==========================================

const NightPhaseModule = {
    id: 'nightPhase',
    name: 'Night Phase Module',
    version: '2.3.3',
    dependencies: ['statusSystem'],

    priority: 100,
    phase: 'normal',

    init: function(kernel) {
        this.kernel = kernel;
        console.log('✓ NightPhaseModule (Module4) initialized');
        return { success: true };
    },

    // ──────────────────────────────────────────────
    // 事件定义
    // ──────────────────────────────────────────────

    /**
     * defineEvents 不再定义"选项本身"驱动流程
     * night_phase_normal 仅作为 UI 展示的描述性元数据
     * 真正的选择由 UI 调用 kernel.resolveNightChoice(nightChoice) 触发
     *
     * nightChoice 合法值:
     *   'sleep'     早早安寝
     *   'concubine' 翻牌侍寝
     *   'doctor'    召见太医
     */
    defineEvents: function() {
        return [
            {
                id: 'night_phase_normal',
                title: '夜深了',
                description: '夜幕降临，烛火摇曳，陛下今晚如何安排？',
                category: 'night',
                phase: 'night',
                tags: ['night'],
                // UI 通过监听 kernel.eventBus 'showNightChoice' 事件渲染此界面
                // 选项由 UI 直接渲染（不走 processChoice），点击后调用：
                //   kernel.resolveNightChoice('sleep' | 'concubine' | 'doctor')
                choices: [
                    {
                        id: 'sleep',
                        text: '🌙 早早安寝 — 养精蓄锐',
                        subtext: '恢复寿命，清除过劳，连续早睡有额外奖励',
                        nightChoice: 'sleep'
                    },
                    {
                        id: 'concubine',
                        text: '💕 翻牌侍寝 — 雨露均沾',
                        subtext: '消耗寿命，可能获得妃嫔加成，连续侍寝惩罚递增',
                        nightChoice: 'concubine'
                    },
                    {
                        id: 'doctor',
                        text: '💊 召见太医 — 调理龙体',
                        subtext: '治疗疾病，减轻过劳，不破坏早睡连续记录',
                        nightChoice: 'doctor'
                    }
                ]
            }
        ];
    },

    // ──────────────────────────────────────────────
    // Hooks
    // ──────────────────────────────────────────────

    hooks: {

        /**
         * beforeNightChoice
         * 在 kernel._enterNightPhase() 中被调用
         * 返回警告列表与风险评估，供 UI 在夜晚选择界面展示
         *
         * 返回格式（对齐 Module1 _mergeHookResults 'beforeNightChoice'）:
         *   { warnings: [], risks: {} }
         */
        beforeNightChoice: function(gameState, context) {
            const warnings = [];
            const risks    = this._assessNightRisks(gameState);

            // 寿命极低警告
            if (risks.lowHealth) {
                warnings.push({
                    type:     'health',
                    severity: 'high',
                    message:  `寿命仅剩 ${gameState.health}，侍寝恐有不测`
                });
            }

            // 精疲力竭专项警告（比过劳更严重）
            if (risks.exhausted) {
                warnings.push({
                    type:     'exhausted',
                    severity: 'high',
                    message:  '龙体精疲力竭，强行侍寝极为危险，建议立即安寝'
                });
            }
            // 过劳警告（未到精疲力竭）
            else if (risks.overworked) {
                warnings.push({
                    type:     'overwork',
                    severity: 'medium',
                    message:  `过劳 Lv${gameState.statusEffects.overworked}，建议早睡休息`
                });
            }

            // 疾病警告（发热优先）
            if (risks.fever) {
                warnings.push({
                    type:     'illness',
                    severity: 'high',
                    message:  `正在发热，侍寝将大幅加重病情`
                });
            } else if (risks.illness) {
                warnings.push({
                    type:     'illness',
                    severity: 'medium',
                    message:  `龙体有恙，不宜操劳，建议召见太医`
                });
            }

            // 连续侍寝警告
            if (risks.consecutiveConcubine) {
                const streak = gameState.behaviorTracking.nightStreak || 0;
                warnings.push({
                    type:     'consecutive',
                    severity: streak >= 4 ? 'high' : 'medium',
                    message:  `已连续侍寝 ${streak} 晚，小心纵欲伤身`
                });
            }

            // 太医路线提示（有病情时主动提示召太医）
            if (risks.illness || risks.fever) {
                warnings.push({
                    type:     'doctor_hint',
                    severity: 'info',
                    message:  '召见太医可减轻当前病症，且不影响明日精力'
                });
            }

            return { warnings, risks };
        },

        /**
         * afterNightChoice
         * 在 kernel._resolveNightChoiceInternal() 中被调用
         * 负责计算并返回夜晚选择对数值的影响
         *
         * 重要原则（V2.3.3）:
         *   - 只返回 additionalEffects，不直接修改 gameState
         *   - 状态效果（overworked/wellRested 等）由 onNightEnd hook (Module2) 负责
         *   - behaviorTracking 的 streak 计数在此处更新（纯计数，不触发状态）
         *
         * 返回格式（对齐 Module1 _mergeHookResults 'afterNightChoice'）:
         *   { additionalEffects: {} }
         */
        afterNightChoice: function(gameState, nightChoice, context) {
            const additionalEffects = {};
            const kernel = context.kernel;

            // ── 早睡 ──────────────────────────────────
            if (nightChoice === 'sleep') {
                gameState.behaviorTracking.sleepStreak =
                    (gameState.behaviorTracking.sleepStreak || 0) + 1;
                gameState.behaviorTracking.nightStreak = 0;
                gameState.behaviorTracking.lastNightChoice = 'sleep';

                // 基础恢复
                additionalEffects.health = 3;

                // 连续早睡奖励（分级）
                const streak = gameState.behaviorTracking.sleepStreak;
                if (streak >= 5) {
                    additionalEffects.power      = (additionalEffects.power || 0) + 10;
                    additionalEffects.popularity = (additionalEffects.popularity || 0) + 3;
                    console.log(`[NightPhase] 连续早睡 ${streak} 天，+10权力+3民心`);
                } else if (streak >= 3) {
                    additionalEffects.power = (additionalEffects.power || 0) + 5;
                    console.log(`[NightPhase] 连续早睡 ${streak} 天，+5权力`);
                }
            }

            // ── 侍寝 ──────────────────────────────────
            else if (nightChoice === 'concubine') {
                gameState.behaviorTracking.nightStreak =
                    (gameState.behaviorTracking.nightStreak || 0) + 1;
                gameState.behaviorTracking.sleepStreak = 0;
                gameState.behaviorTracking.lastNightChoice = 'concubine';

                const nightStreak = gameState.behaviorTracking.nightStreak;

                // 计算寿命损耗
                let healthCost = 2; // 基础损耗

                // 连续侍寝递增惩罚（每连续一晚 +2）
                healthCost += nightStreak * 2;

                // 过劳惩罚
                const overworked = gameState.statusEffects.overworked || 0;
                if (overworked > 0) {
                    healthCost += overworked * 2;
                }

                // 疾病惩罚
                if (gameState.statusEffects.cold  > 0) healthCost += 2;
                if (gameState.statusEffects.fever > 0) healthCost += 5; // 发热惩罚更重

                additionalEffects.health = -healthCost;

                console.log(`[NightPhase] 侍寝损耗寿命: ${healthCost}（连续第${nightStreak}晚）`);

                // 随机妃嫔加成（使用 kernel.rng 保证可复现）
                const bonus = this._getRandomConcubineEffect(kernel.rng);
                Object.entries(bonus).forEach(([k, v]) => {
                    additionalEffects[k] = (additionalEffects[k] || 0) + v;
                });

                console.log(`[NightPhase] 妃嫔加成:`, bonus);
            }

            // ── 召见太医 ──────────────────────────────
            else if (nightChoice === 'doctor') {
                // 召太医：nightStreak 归零，但 sleepStreak 保持不变
                // （对龙体负责，不惩罚连续早睡记录）
                gameState.behaviorTracking.nightStreak     = 0;
                gameState.behaviorTracking.lastNightChoice = 'doctor';
                // sleepStreak 不重置

                // 无直接数值效果
                // 状态改善由 Module2 onNightEnd hook 处理
                console.log('[NightPhase] 召见太医，状态改善交由 StatusSystem 处理');
            }

            return { additionalEffects };
        }
    },

    // ──────────────────────────────────────────────
    // 内部方法
    // ──────────────────────────────────────────────

    /**
     * 评估夜晚风险（V2.3.3 增加精疲力竭 + 发热独立字段）
     */
    _assessNightRisks: function(gameState) {
        return {
            lowHealth:           gameState.health < 30,
            exhausted:           !!gameState.statusEffects.exhausted,
            overworked:          (gameState.statusEffects.overworked || 0) >= 2,
            fever:               (gameState.statusEffects.fever  || 0) > 0,
            illness:             (gameState.statusEffects.cold   || 0) > 0 ||
                                 (gameState.statusEffects.fever  || 0) > 0 ||
                                 (gameState.statusEffects.weakness || 0) > 0,
            consecutiveConcubine: (gameState.behaviorTracking.nightStreak || 0) >= 2
        };
    },

    /**
     * 随机妃嫔效果（V2.3.3: 改用 kernel.rng，增加健康路线）
     *
     * 妃嫔类型对应（参考 contracts.js relationships.concubines）:
     *   li    李贵妃  type:power      → 权力+民心
     *   wang  王昭仪  type:popularity → 民心
     *   zhang 张美人  type:health     → 寿命（健康路线）
     *   zhao  赵才人  type:treasury   → 国库
     *   liu   刘婕妤  type:military   → 军力
     *   chen  陈淑女  type:balanced   → 均衡小加
     */
    _getRandomConcubineEffect: function(rng) {
        const effects = [
            { popularity: 3, power: 2 },        // 李贵妃：权力+民心
            { popularity: 5 },                  // 王昭仪：民心
            { health: 4 },                      // 张美人：寿命（健康路线，V2.3.3 新增）
            { treasury: 3 },                    // 赵才人：国库
            { military: 3 },                    // 刘婕妤：军力
            { popularity: 2, power: 2, health: 1 } // 陈淑女：均衡
        ];

        // 优先使用 kernel.rng，降级到 Math.random
        const index = rng
            ? Math.floor(rng.next() * effects.length)
            : Math.floor(Math.random() * effects.length);

        return effects[index];
    },

    cleanup: function() {
        console.log('NightPhaseModule (Module4) cleaned up');
    }
};

// 导出
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { NightPhaseModule };
}