// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块2: Status Systems - 状态系统层
// V2.3.3 扩容版
//
// 本版本改动 (对照开发日志):
//
// === 2A: StatusSystemModule ===
//   [FIX] onNightEnd 完善：早睡奖励分级（Lv1/Lv2 效果不同），侍寝病中更惩罚
//   [FIX] onDailySettlement：风寒也加入每日扣血逻辑（原版只有发热）
//   [FIX] _shouldTriggerIllness：改为按时段触发（晨起/夜晚更易发病），避免全天乱触发
//   [NEW] onPeriodStart：改用加权随机从事件变体池选取，不再只返回固定一个 incidentId
//   [NEW] _selectIllnessVariant：按病因 + 随机 从变体池里选，接入 20 条新事件
//   [OPT] _calculateModifiers：过劳 Lv3 额外叠加"精疲力竭"级修正
//
// === 2B: IllnessEventsModule ===
//   [NEW] 疾病突发事件变体 ×7 (风寒/发热/过劳)
//   [NEW] 太医诊治事件变体 ×5
//   [KEEP] 原有 4 条事件保留（兼容旧代码引用）
// ==========================================

'use strict';

/**
 * 标准优先级常量
 */
const StatusPriorities = {
    CLEANUP: 10,
    SYSTEM:  100,
};

// ============================================================
// 2A: StatusSystemModule — 状态引擎 + 过劳/疲劳逻辑
// ============================================================

const StatusSystemModule = {
    id: 'statusSystem',
    name: 'Status System Module',
    version: '2.3.3',
    dependencies: [],

    priority: StatusPriorities.SYSTEM,
    phase: 'normal',

    statuses: null,

    init: function(kernel) {
        this.kernel = kernel;
        console.log('✓ StatusSystemModule initialized');
        return { success: true };
    },

    // ──────────────────────────────────────────────
    // 状态定义
    // ──────────────────────────────────────────────
    defineStatuses: function() {
        this.statuses = [
            // 疾病状态
            {
                id: 'cold',
                name: '风寒',
                type: 'negative',
                maxLevel: 3,
                modifiers: {
                    healthCostMultiplier:      1.2,
                    workEfficiencyMultiplier:  0.9
                },
                dailyEffects: { health: -1 },   // 每日轻微扣血（V2.3.3 新增）
                removeConditions: { onNightSleep: false, onDayStart: false }
            },
            {
                id: 'fever',
                name: '发热',
                type: 'negative',
                maxLevel: 3,
                modifiers: {
                    healthCostMultiplier:      1.3,
                    workEfficiencyMultiplier:  0.85
                },
                dailyEffects: { health: -2 },
                removeConditions: { onNightSleep: false, onDayStart: false }
            },
            {
                id: 'weakness',
                name: '虚弱',
                type: 'negative',
                maxLevel: 3,
                modifiers: {
                    powerGainMultiplier:  0.9,
                    healthCostMultiplier: 1.1
                },
                dailyEffects: { health: -1 },
                removeConditions: { onNightSleep: false, onDayStart: false }
            },

            // 疲劳状态
            {
                id: 'overworked',
                name: '过劳',
                type: 'negative',
                maxLevel: 3,
                modifiers: {
                    healthCostMultiplier:     1.25,
                    workEfficiencyMultiplier: 0.9
                },
                removeConditions: { onNightSleep: true }
            },
            {
                id: 'exhausted',
                name: '精疲力竭',
                type: 'negative',
                modifiers: {
                    healthCostMultiplier:     1.5,
                    workEfficiencyMultiplier: 0.7
                },
                removeConditions: { onNightSleep: false }
            },

            // 正面状态
            {
                id: 'wellRested',
                name: '休息充分',
                type: 'positive',
                modifiers: {
                    healthCostMultiplier: 0.8,
                    powerGainMultiplier:  1.1
                },
                removeConditions: { onDayStart: true }
            },
            {
                id: 'energetic',
                name: '精力充沛',
                type: 'positive',
                modifiers: {
                    workEfficiencyMultiplier: 1.15,
                    powerGainMultiplier:      1.1
                },
                removeConditions: { onDayStart: true }
            }
        ];

        return this.statuses;
    },

    // ──────────────────────────────────────────────
    // Hooks
    // ──────────────────────────────────────────────
    hooks: {

        /**
         * 一天开始：清除"次日消失"的正面状态，重置当日行为计数
         */
        onDayStart: function(gameState, context) {
            const changes = {};

            this.statuses.forEach(statusDef => {
                if (statusDef.removeConditions && statusDef.removeConditions.onDayStart) {
                    changes[statusDef.id] = (statusDef.type === 'boolean') ? false : 0;
                }
            });

            // 重置当日计数
            gameState.behaviorTracking.todayWorkCount   = 0;
            gameState.behaviorTracking.todayLeisureCount = 0;

            return { statusChanges: changes };
        },

        /**
         * 时段开始：按时段概率检查是否触发疾病突发事件
         * V2.3.3: 改为加权选取变体，晨起/夜晚时段发病概率更高
         */
        onPeriodStart: function(gameState, period, context) {
            const incidentsToCheck = [];
            const kernel = context.kernel;

            // 已重病不叠加触发（避免连环打击）
            const alreadySick = gameState.statusEffects.cold >= 2 ||
                                gameState.statusEffects.fever > 0;

            if (!alreadySick && this._shouldTriggerIllness(gameState, period, kernel.rng)) {
                const variant = this._selectIllnessVariant(gameState, kernel.rng);
                if (variant) incidentsToCheck.push(variant);
            }

            return { incidentsToCheck };
        },

        /**
         * 选择前：计算状态修正，生成过劳/疾病警告
         */
        beforeChoiceResolve: function(gameState, event, choice, context) {
            const modifiers = this._calculateModifiers(gameState);
            const warnings  = [];

            // 勤政过劳警告
            if (choice.effects && choice.effects.power > 0) {
                if (gameState.behaviorTracking.todayWorkCount >= 2 &&
                    gameState.statusEffects.overworked >= 1) {
                    warnings.push({
                        type:     'overwork',
                        message:  `已连续勤政${gameState.behaviorTracking.todayWorkCount}次且过劳Lv${gameState.statusEffects.overworked}`,
                        severity: 'high'
                    });
                }
            }

            // 带病勤政警告
            if (choice.effects && choice.effects.power > 0) {
                if (gameState.statusEffects.fever > 0) {
                    warnings.push({ type: 'illness', message: '发热中行事，损耗加倍', severity: 'high' });
                } else if (gameState.statusEffects.cold > 0) {
                    warnings.push({ type: 'illness', message: '风寒未愈，勤政有损龙体', severity: 'medium' });
                }
            }

            return { effectModifiers: modifiers, warnings };
        },

        /**
         * 选择后：更新行为计数，按阈值升级过劳状态
         */
        afterChoiceResolve: function(gameState, event, choice, results, context) {
            const additionalEffects = {};

            if (choice.effects) {
                // 勤政计数
                if (choice.effects.power > 0 || (choice.tags && choice.tags.includes('work'))) {
                    gameState.behaviorTracking.todayWorkCount++;

                    // 过劳升级逻辑（每3次勤政 +1 等级）
                    if (gameState.behaviorTracking.todayWorkCount >= 3) {
                        const newLevel = Math.min(3, (gameState.statusEffects.overworked || 0) + 1);
                        gameState.statusEffects.overworked = newLevel;
                        console.log(`[StatusSystem] 过劳升级: Lv${newLevel} (今日勤政${gameState.behaviorTracking.todayWorkCount}次)`);
                    }
                }

                // 玩乐计数
                if (choice.effects.power < 0) {
                    gameState.behaviorTracking.todayLeisureCount++;
                }
            }

            return { additionalEffects };
        },

        /**
         * 夜晚结束：处理睡眠/侍寝/太医对状态的影响
         * V2.3.3: 早睡奖励分级；侍寝带病惩罚加重；太医细化
         */
        onNightEnd: function(gameState, nightChoice, context) {
            const statusUpdates = {};

            console.log(`[StatusSystem] onNightEnd: ${nightChoice}`);

            if (nightChoice === 'sleep') {
                // ── 早睡 ──
                // 清除过劳
                statusUpdates.overworked = 0;
                statusUpdates.exhausted  = false;
                statusUpdates.wellRested = true;

                // 连续早睡奖励（分级）
                const streak = gameState.behaviorTracking.sleepStreak || 0;
                if (streak >= 5) {
                    statusUpdates.energetic = true;
                    console.log('[StatusSystem] 连续早睡5天，精力充沛！');
                } else if (streak >= 3) {
                    statusUpdates.energetic = true;
                    console.log('[StatusSystem] 连续早睡3天，精力充沛！');
                }

                // 早睡可自然减轻轻度风寒（Lv1）
                if (gameState.statusEffects.cold === 1) {
                    statusUpdates.cold = 0;
                    console.log('[StatusSystem] 早睡，轻度风寒自愈');
                }
            }

            else if (nightChoice === 'concubine') {
                // ── 侍寝 ──
                statusUpdates.wellRested = false;

                // 带病侍寝：过劳加重
                if (gameState.statusEffects.overworked > 0) {
                    statusUpdates.overworked = Math.min(3, gameState.statusEffects.overworked + 1);
                    console.log(`[StatusSystem] 侍寝加重过劳: Lv${statusUpdates.overworked}`);
                }

                // 带病侍寝：风寒加重
                if (gameState.statusEffects.cold > 0) {
                    statusUpdates.cold = Math.min(3, gameState.statusEffects.cold + 1);
                    console.log(`[StatusSystem] 带病侍寝，风寒加重: Lv${statusUpdates.cold}`);
                }

                // 发热侍寝：额外惩罚（由 NightPhaseModule afterNightChoice 扣血，这里标记虚弱）
                if (gameState.statusEffects.fever > 0) {
                    statusUpdates.weakness = Math.min(3, (gameState.statusEffects.weakness || 0) + 1);
                    console.log('[StatusSystem] 发热侍寝，引发虚弱');
                }
            }

            else if (nightChoice === 'doctor') {
                // ── 召太医 ──
                // 太医可减轻过劳和轻度疾病
                statusUpdates.overworked = Math.max(0, (gameState.statusEffects.overworked || 0) - 1);

                if (gameState.statusEffects.cold === 1) {
                    statusUpdates.cold = 0;
                }
                if (gameState.statusEffects.fever === 1) {
                    statusUpdates.fever = 0;
                }

                console.log('[StatusSystem] 太医夜诊，减轻过劳/轻症');
            }

            return { statusUpdates };
        },

        /**
         * 每日结算：状态日常损耗
         * V2.3.3: 风寒也加入每日扣血
         */
        onDailySettlement: function(gameState, context) {
            const penalties = {};
            const messages  = [];

            // 发热：每级 -2 寿命
            if (gameState.statusEffects.fever > 0) {
                const loss = 2 * gameState.statusEffects.fever;
                penalties.health = (penalties.health || 0) - loss;
                messages.push(`发热消耗寿命 -${loss}`);
            }

            // 风寒：每级 -1 寿命
            if (gameState.statusEffects.cold > 0) {
                const loss = gameState.statusEffects.cold;
                penalties.health = (penalties.health || 0) - loss;
                messages.push(`风寒损耗寿命 -${loss}`);
            }

            // 虚弱：-1 寿命
            if (gameState.statusEffects.weakness > 0) {
                penalties.health = (penalties.health || 0) - 1;
                messages.push('虚弱耗损 -1');
            }

            // 精疲力竭：额外 -5 权力
            if (gameState.statusEffects.exhausted) {
                penalties.power = (penalties.power || 0) - 5;
                messages.push('精疲力竭，政务受阻 -5');
            }

            return { penalties, messages };
        }
    },

    // ──────────────────────────────────────────────
    // 内部方法
    // ──────────────────────────────────────────────

    /**
     * 判断是否触发疾病（V2.3.3: 加入时段权重）
     */
    _shouldTriggerIllness: function(gameState, period, rng) {
        // 晨起（寅/卯时）和夜晚（戌时）发病概率更高
        const isVulnerablePeriod = period && (
            period.id === 'wakeup' || period.id === 'breakfast' || period.id === 'night'
        );
        const periodMultiplier = isVulnerablePeriod ? 2.0 : 1.0;

        // 过劳严重 + 寿命低
        if (gameState.statusEffects.overworked >= 2 && gameState.health < 40) {
            return rng.roll(0.30 * periodMultiplier);
        }

        // 过劳 + 连续勤政多
        if (gameState.behaviorTracking.todayWorkCount >= 3) {
            return rng.roll(0.15 * periodMultiplier);
        }

        // 寿命极低
        if (gameState.health < 20) {
            return rng.roll(0.25 * periodMultiplier);
        }

        // 寿命偏低（30 以下）
        if (gameState.health < 30) {
            return rng.roll(0.10 * periodMultiplier);
        }

        // 基础概率
        return rng.roll(0.03 * periodMultiplier);
    },

    /**
     * 按病因从变体池随机选取一个事件 ID（V2.3.3 新增）
     *
     * 变体池对应 IllnessEventsModule 中新增的 20 条事件
     */
    _selectIllnessVariant: function(gameState, rng) {
        const isOverwork = gameState.statusEffects.overworked >= 2;
        const isAlreadyCold = gameState.statusEffects.cold > 0;
        const isLowHealth = gameState.health < 30;

        // 已有风寒 → 可能升级为发热
        if (isAlreadyCold && isLowHealth) {
            const feverVariants = [
                'incident_illness_fever_chills',
                'incident_illness_fever_palace_damp',
                'incident_illness_fever'     // 原版兜底
            ];
            return rng.pick(feverVariants);
        }

        // 过劳发病池
        if (isOverwork) {
            const overworkVariants = [
                'incident_illness_overwork_palpitation',
                'incident_illness_overwork_blurred_vision',
                'incident_illness_overwork'  // 原版兜底
            ];
            return rng.pick(overworkVariants);
        }

        // 普通风寒池（最常见）
        const coldVariants = [
            'incident_illness_cold_morning_dew',
            'incident_illness_cold_palace_draft',
            'incident_illness_cold_after_bath',
            'incident_illness_cold'          // 原版兜底
        ];
        return rng.pick(coldVariants);
    },

    /**
     * 计算状态修正（V2.3.3: 过劳 Lv3 触发精疲力竭级修正）
     */
    _calculateModifiers: function(gameState) {
        const modifiers = {
            healthCostMultiplier:     1.0,
            powerGainMultiplier:      1.0,
            workEfficiencyMultiplier: 1.0
        };

        this.statuses.forEach(statusDef => {
            const level = gameState.statusEffects[statusDef.id];
            if (!level || level <= 0) return;
            if (!statusDef.modifiers) return;

            Object.entries(statusDef.modifiers).forEach(([key, baseValue]) => {
                if (statusDef.type === 'negative') {
                    const impact = (baseValue - 1) * level;
                    modifiers[key] = (modifiers[key] || 1.0) * (1 + impact);
                } else if (statusDef.type === 'positive') {
                    modifiers[key] = (modifiers[key] || 1.0) * baseValue;
                }
            });
        });

        // 过劳 Lv3：额外叠加精疲力竭级惩罚
        if ((gameState.statusEffects.overworked || 0) >= 3) {
            modifiers.healthCostMultiplier     = (modifiers.healthCostMultiplier || 1.0) * 1.3;
            modifiers.workEfficiencyMultiplier = (modifiers.workEfficiencyMultiplier || 1.0) * 0.8;
            console.log('[StatusSystem] 过劳Lv3: 精疲力竭级修正已叠加');
        }

        return modifiers;
    },

    cleanup: function() {
        console.log('StatusSystemModule cleaned up');
    }
};


// ============================================================
// 2B: IllnessEventsModule — 疾病与太医系统事件
//
// 事件清单 (共 20 条新增 + 4 条原有 = 24 条):
//
// 原有（保留兼容）:
//   incident_illness_cold            晨起风寒
//   incident_illness_fever           龙体发热
//   incident_illness_overwork        积劳成疾
//   incident_doctor_treatment        太医诊治（通用）
//
// A. 疾病突发变体 (7条新增):
//   incident_illness_cold_morning_dew      晨露受寒
//   incident_illness_cold_palace_draft     殿中穿堂风
//   incident_illness_cold_after_bath       浴后受凉
//   incident_illness_fever_chills          寒热交作
//   incident_illness_fever_palace_damp     湿热困身
//   incident_illness_overwork_palpitation  心悸气短
//   incident_illness_overwork_blurred_vision 眼花耳鸣
//
// B. 太医诊治变体 (5条新增):
//   incident_doctor_treatment_acupuncture    太医会诊（针石）
//   incident_doctor_treatment_steam          太医会诊（发汗）
//   incident_doctor_treatment_rest_prescription 太医建议
//   incident_doctor_treatment_decoction      太医煎药
//   incident_doctor_treatment_consult_panel  太医会诊（群医）
//
// C. 晨起 regular 事件 (8条，归属 Module3，此处不重复定义)
// ============================================================

const IllnessEventsModule = {
    id: 'illnessEvents',
    name: 'Illness Events Module',
    version: '2.3.3',
    dependencies: ['statusSystem'],

    priority: StatusPriorities.SYSTEM + 1,
    phase: 'normal',

    init: function(kernel) {
        this.kernel = kernel;
        console.log('✓ IllnessEventsModule initialized');
        return { success: true };
    },

    defineEvents: function() {
        return [
            // ====================================================
            // 原版事件（保留，供兜底 / 旧代码引用）
            // ====================================================

            {
                id: 'incident_illness_cold',
                title: '晨起风寒',
                character: 'doctor',
                description: '晨曦微露，寝殿内炭火将尽，寒气悄然侵入锦被。您勉强起身，只觉头重脚轻、鼻息不畅，似有风寒之症悄然缠身。内侍见您面色苍白，忙取来大氅披上，殿外晨鼓已响，早朝在即。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'cold'],
                incidentPriority: 50,
                cooldownDays: 2,
                uiHints: { isWarning: true, modalStyle: 'warning' },
                choices: [
                    {
                        text: '立即召见太医',
                        subtext: '谨慎处置，避免恶化',
                        nextFlow: 'callDoctor',
                        effects: {}
                    },
                    {
                        text: '强撑上朝，不可耽误国事',
                        subtext: '权力+5 | 寿命-8 | 风寒加重',
                        effects: { power: 5, health: -8 },
                        statusEffects: { cold: 2, overworked: 1 },
                        consequence: '您强撑着上朝，身形微晃，群臣皆看在眼中却不敢多言。散朝之后您几乎瘫坐在龙椅上，冷汗浸透衣襟，风寒之症已然加重。太监总管忧心忡忡地在殿外候着，低声吩咐人去备姜汤。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '推迟半个时辰，稍作休息',
                        subtext: '权力-3 | 寿命-2 | 轻度风寒',
                        effects: { power: -3, health: -2 },
                        statusEffects: { cold: 1 },
                        consequence: '您推迟了早朝，在暖阁中歇息片刻，内侍奉上热茶暖身。虽然不适未完全消退，但头脑清明了些许，勉强能处理要务。大臣们在殿外等候，议论声隐隐传来，显然对陛下的迟到颇有微词。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            {
                id: 'incident_illness_fever',
                title: '龙体发热',
                character: 'doctor',
                description: '夜深人静，烛影摇红，您辗转难眠，突感浑身燥热难耐，额头滚烫如火。贴身内侍探手一触，骇然失色，忙取来湿帕覆于额上。殿外夜风呼啸，而您却汗如雨下，龙袍已被汗水浸透。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'fever'],
                incidentPriority: 60,
                cooldownDays: 3,
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '紧急召见太医',
                        subtext: '最稳妥的处置',
                        nextFlow: 'callDoctor',
                        effects: {}
                    },
                    {
                        text: '服用宫中常备药',
                        subtext: '国库-2 | 寿命-5 | 发热 Lv1',
                        effects: { treasury: -2, health: -5 },
                        statusEffects: { fever: 1 },
                        consequence: '您服用了宫中常备的退热丸散，药味苦涩入喉，但热势并未立刻退去。躺回龙床后仍觉燥热难安，额上湿帕须臾便烫干。内侍守了半夜，直到天边泛白，热度才略有回落，效果尚不明显。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '忍耐一夜，明日再说',
                        subtext: '寿命-10 | 发热 Lv3 | 虚弱',
                        effects: { health: -10 },
                        statusEffects: { fever: 3, weakness: 1 },
                        consequence: '您咬牙强忍了一整夜，高热不退，枕巾尽湿，几度昏沉。天明时分内侍发觉龙颜惨白、嘴唇干裂，病情已然明显加重。太监总管惊惧万分，跪请即刻传召太医，不敢再有片刻耽搁。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                id: 'incident_illness_overwork',
                title: '积劳成疾',
                character: 'doctor',
                description: '连日来您殚精竭虑，批阅奏章至深夜，今晨起身时突感天旋地转、头晕目眩，几欲昏厥。御案上堆积如山的奏折在眼前模糊成一片，笔墨散落在地，内侍惊呼着上前搀扶。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'overwork'],
                incidentPriority: 70,
                cooldownDays: 3,
                conditions: { requiredStatuses: ['overworked'] },
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '立即召见太医诊治',
                        subtext: '保住龙体为上',
                        nextFlow: 'callDoctor',
                        effects: {}
                    },
                    {
                        text: '强令自己继续工作',
                        subtext: '权力+8 | 寿命-15 | 过劳Lv3',
                        effects: { power: 8, health: -15 },
                        statusEffects: { overworked: 3, exhausted: true },
                        consequence: '您咬牙坚持批阅奏折，笔锋越来越颤抖，字迹歪斜得几乎无法辨认。午后终于伏案不起，内侍们七手八脚将您扶回寝殿，此时您已面色蜡黄、气若游丝，身体已到了极限。',
                        consequenceStyle: 'danger'
                    },
                    {
                        text: '暂停政务，卧床休息',
                        subtext: '权力-8 | 寿命+5 | 清除过劳',
                        effects: { power: -8, health: 5 },
                        statusEffects: { overworked: 0 },
                        consequence: '您终于放下手中政务，卧于暖阁之中，内侍拉上重重帷帐，殿内安静下来。歇息了整整一个时辰后，眩晕感渐渐消退，四肢也恢复了些力气。虽然今日朝务无人主持，但龙体稍有好转，总算松了口气。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            {
                id: 'incident_doctor_treatment',
                title: '太医诊治',
                character: 'doctor',
                description: '太医院正恭候于殿外，闻召即入，跪地行礼后起身把脉。他眉头紧锁，指尖在您腕间反复揣摩，殿内药香弥漫，宫女们屏息而立，等候太医的诊断与治疗方案。',
                category: 'incident',
                phase: 'incident',
                tags: ['doctor', 'treatment'],
                incidentPriority: 80,
                choices: [
                    {
                        text: '温补调养（稳健）',
                        subtext: '寿命+20 | 国库-10 | 清除轻症',
                        effects: { treasury: -10, health: 20 },
                        statusEffects: { cold: 0, overworked: -1 },
                        consequence: '太医以温和的参芪汤为基底，辅以数味滋补药材，精心调配。您连服三日，气色渐渐红润，胃口也好了许多。虽然恢复得不算快，但胜在稳妥平和，身体正逐渐康复。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '虎狼猛药（急救）',
                        subtext: '寿命+35 | 国库-20 | 次日虚弱',
                        effects: { treasury: -20, health: 35 },
                        statusEffects: { cold: 0, fever: 0, weakness: 1 },
                        consequence: '太医以虎狼猛药入煎，药力迅猛，服下不到半个时辰，热势便退了大半。然而药性过于峻烈，您感到四肢发软、头脑昏沉，太医叮嘱明日务必卧床，否则恐有反复之虞。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '民间偏方（赌博）',
                        subtext: '随机寿命 10~40 | 国库-5',
                        effects: { treasury: -5, health: 25 },
                        consequence: '内侍从民间寻来一味偏方，据说曾治好过不少疑难杂症。您半信半疑服下，味道怪异难言，效果也难以预料。太医在一旁面露忧色，却也不便多言，只得暗中准备了后备方子以防万一。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '暂不治疗，再观察',
                        subtext: '无直接效果',
                        effects: {},
                        consequence: '您摆了摆手，婉拒了太医的诊治，表示想再观察些时日。太医躬身退下，面有忧色，在殿外低声嘱咐内侍密切留意龙体变化。夜风拂过宫墙，您独坐殿中，只盼明日能自行好转。'
                    }
                ]
            },

            // ====================================================
            // A. 疾病突发变体（7条新增）
            // ====================================================

            /**
             * A-1: 晨露受寒
             * 触发：晨起阶段；天气偏寒；无严重发热
             * 风格：轻症入口，可分流到"强撑/歇息/太医"三路
             */
            {
                id: 'incident_illness_cold_morning_dew',
                title: '晨露受寒',
                character: 'doctor',
                description: '晨起御花园散步，露水浸身，您感到一阵寒意袭来，鼻息不畅。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'cold', 'morning'],
                incidentPriority: 50,
                cooldownDays: 3,
                conditions: {
                    maxStats: { health: 80 }
                },
                uiHints: { isWarning: true, modalStyle: 'warning' },
                choices: [
                    {
                        text: '饮一碗姜汤后照常上朝',
                        subtext: '寿命-2 | 风寒 Lv1 | 权力微增',
                        effects: { power: 2, health: -2 },
                        statusEffects: { cold: 1 },
                        consequence: '一碗热腾腾的姜汤下肚，辛辣之气直冲肺腑，鼻息稍畅了些。您勉强打起精神上了晨朝，虽然嗓音沙哑、偶有咳嗽，但总算撑了过去。散朝后不适犹存，内侍又备了一碗姜汤候着。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '强撑照常，不可因小失大',
                        subtext: '权力+5 | 寿命-6 | 风寒加重',
                        effects: { power: 5, health: -6 },
                        statusEffects: { cold: 2, overworked: 1 },
                        consequence: '您硬撑着踏出寝殿，晨风一吹，寒意直透骨髓，但您面不改色地端坐朝堂。到了午后，身体终于扛不住了，鼻塞加重、头痛欲裂，寒气已深深侵入体内，病情在不知不觉中悄然加重。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '稍歇片刻，待暖和后再议政',
                        subtext: '寿命微回 | 权力-2 | 可能延迟触发太医',
                        effects: { power: -2, health: 3 },
                        statusEffects: { cold: 0 },
                        consequence: '您在暖阁中歇息片刻，内侍燃起银丝炭，又奉上热茶一盏。待身子暖和过来，晨露带来的寒意已消散殆尽，精神也好了许多。虽然朝政略有延迟，但龙体无恙，总归是明智之举。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            /**
             * A-2: 殿中穿堂风
             * 触发：任意时段；宫中环境类触发
             * 风格：环境型风寒，可通过整修内务来降低后续发病概率
             */
            {
                id: 'incident_illness_cold_palace_draft',
                title: '殿中穿堂风',
                character: 'doctor',
                description: '殿门大开，穿堂风直灌而入，您不禁打了个寒战，内侍们面面相觑。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'cold', 'palace'],
                incidentPriority: 45,
                cooldownDays: 4,
                uiHints: { isWarning: true, modalStyle: 'warning' },
                choices: [
                    {
                        text: '加衣御寒，继续处理政务',
                        subtext: '寿命-1 | 风寒 Lv1',
                        effects: { health: -1 },
                        statusEffects: { cold: 1 },
                        consequence: '内侍取来貂裘披在您肩上，寒意略减了几分，您继续伏案处理政务。然而穿堂风断断续续地灌入，衣物再厚也难以完全抵挡，鼻中隐隐发酸，仍有些不适。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '令内务府即刻整修殿门风挡',
                        subtext: '国库-5 | 无即时疾病 | 降低后续同类事件概率',
                        effects: { treasury: -5 },
                        statusEffects: {},
                        flagEffects: { set: ['palace_draft_fixed'] },
                        consequence: '内务府总管领着匠人即刻赶来，加装风挡、封堵门缝，忙碌了整整一个时辰。殿内很快暖和起来，穿堂风不再灌入，您坐在龙椅上终于感到舒适。此患暂解，日后同类之事应不会再轻易发生。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '暂缓朝务，稍作休养',
                        subtext: '权力-3 | 寿命+2',
                        effects: { power: -3, health: 2 },
                        statusEffects: {},
                        consequence: '您暂缓朝务，移步到暖阁之中，炭火烧得正旺，暖意融融。歇了约莫半个时辰，被穿堂风侵扰的寒意已然消散，精神也恢复了不少。内侍禀报说大臣们已在外候着，您整了整衣冠，准备继续理政。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            /**
             * A-3: 浴后受凉
             * 触发：夜晚侍寝/沐浴后次日；体弱时更高概率
             * 风格：与夜晚行为联动
             */
            {
                id: 'incident_illness_cold_after_bath',
                title: '浴后受凉',
                character: 'doctor',
                description: '昨夜沐浴后未及时更衣，晨起您便感到背脊发凉，鼻音颇重。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'cold', 'morning'],
                incidentPriority: 50,
                cooldownDays: 3,
                uiHints: { isWarning: true, modalStyle: 'warning' },
                choices: [
                    {
                        text: '饮姜汤静养半日',
                        subtext: '寿命+2 | 权力-3 | 不加重风寒',
                        effects: { health: 2, power: -3 },
                        statusEffects: { cold: 1 },
                        consequence: '您留在寝殿中静养了半日，内侍连熬了两碗浓浓的姜汤，辣得您直皱眉头。好在辛辣之气驱散了些许寒意，到了午后鼻息渐渐通畅，背脊的凉意也消退了大半。虽误了些朝务，但身子总算好受了些。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '照常行程，无需大惊小怪',
                        subtext: '权力+3 | 寿命-7 | 风寒 Lv2',
                        effects: { power: 3, health: -7 },
                        statusEffects: { cold: 2 },
                        consequence: '您不以为意，照常按时辰行事，上朝、议政、批折，一项不落。但风寒已悄然入体，午后开始频频咳嗽，鼻音浓重，整日都笼罩在不适之中。到了傍晚，背脊凉意更甚，看来这场风寒短时间内不会轻易消退。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '急召太医把脉',
                        subtext: '国库消耗，但及时处置',
                        nextFlow: 'callDoctor',
                        effects: {}
                    }
                ]
            },

            /**
             * A-4: 寒热交作
             * 触发：已有风寒状态持续1天以上；或过劳高时
             * 风格：中等严重，风寒可能升级为发热
             */
            {
                id: 'incident_illness_fever_chills',
                title: '寒热交作',
                character: 'doctor',
                description: '您感到时而寒战、时而燥热，额头时冷时烫，内侍们忧心忡忡。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'fever', 'cold'],
                incidentPriority: 65,
                cooldownDays: 4,
                conditions: { requiredStatuses: ['cold'] },
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '强撑处理急务后休息',
                        subtext: '权力+3 | 寿命-12 | 可能升级发热',
                        effects: { power: 3, health: -12 },
                        statusEffects: { cold: 0, fever: 2 },
                        consequence: '您强撑着处理了几件急务，但手中朱笔时不时打颤，批文字迹潦草。寒热交替折磨着您，一会儿裹紧大氅，一会儿又觉燥热难耐，风寒已然升级为发热之症。内侍们面面相觑，忧心忡忡地在殿角低声商议是否该强行请太医。',
                        consequenceStyle: 'danger'
                    },
                    {
                        text: '即刻休朝半日静养',
                        subtext: '权力-5 | 寿命+4 | 降低症状',
                        effects: { power: -5, health: 4 },
                        statusEffects: { cold: 1, fever: 0 },
                        consequence: '您当机立断休朝半日，在暖阁中安心静养，内侍拉下帷幔、添足炭火，殿内温暖如春。歇息了一个时辰后，忽冷忽热的症状渐渐平稳下来，额头不再那么烫了。虽然还有些虚弱，但寒热之症已有了明显缓解。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '立即召见太医',
                        subtext: '最稳妥',
                        nextFlow: 'callDoctor',
                        effects: {}
                    }
                ]
            },

            /**
             * A-5: 湿热困身
             * 触发：发热状态；梅雨/潮湿 flavor
             * 风格：发汗法有副作用
             */
            {
                id: 'incident_illness_fever_palace_damp',
                title: '湿热困身',
                character: 'doctor',
                description: '连日阴雨，宫中潮湿。您感到全身困重、头脑昏沉，发热更是难以消退。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'fever', 'damp'],
                incidentPriority: 60,
                cooldownDays: 4,
                conditions: { requiredStatuses: ['fever'] },
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '以发汗法逼出湿热',
                        subtext: '寿命±不定 | 有小概率引发虚弱',
                        effects: { health: 8 },
                        statusEffects: { fever: -1, weakness: 1 },
                        consequence: '内侍搬来熏笼，药草蒸气弥漫殿内，不多时您便大汗淋漓，湿热随汗而出，热势明显退了几分。然而发汗过后，您感到四肢虚软无力，连端茶杯的力气都所剩无几。太医叮嘱今日务必多饮温水、卧床休息，不可再操劳。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '静养，等待湿气自散',
                        subtext: '寿命微回 | 权力-4 | 更稳',
                        effects: { health: 3, power: -4 },
                        statusEffects: { fever: -1 },
                        consequence: '您选择静养等待，在暖阁中闭目养神，窗外雨声淅沥不断。过了整整一日，湿热之气慢慢消退，头脑也渐渐清明起来。只是政务耽搁了不少，案上奏折又积了厚厚一沓，待龙体康复后还需加紧处理。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '照常上朝，不理会这些',
                        subtext: '权力+4 | 寿命-10 | 过劳+1',
                        effects: { power: 4, health: -10 },
                        statusEffects: { overworked: 1 },
                        consequence: '您不顾内侍劝阻强行上朝，但整日昏昏沉沉，大臣们奏报之事几乎听不进去。湿热之症非但未消，反而因劳累缠绵不去，更加难以痊愈。散朝后您伏案小憩，额头依旧微烫，这场病怕是要拖上些日子了。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            /**
             * A-6: 心悸气短
             * 触发：今日勤政次数高 / 过劳 Lv2+
             * 风格：过劳发病，轻重两路选择
             */
            {
                id: 'incident_illness_overwork_palpitation',
                title: '心悸气短',
                character: 'doctor',
                description: '批阅奏折之际，您突然感到心跳加速、气息不稳，手中朱笔差点脱落。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'overwork'],
                incidentPriority: 65,
                cooldownDays: 2,
                conditions: {
                    minStats: {},
                    requiredStatuses: ['overworked']
                },
                uiHints: { isWarning: true, modalStyle: 'warning' },
                choices: [
                    {
                        text: '立刻放下手中事务，稍作歇息',
                        subtext: '寿命+4 | 权力-3 | 降低过劳',
                        effects: { health: 4, power: -3 },
                        statusEffects: { overworked: -1 },
                        consequence: '您放下朱笔，闭目靠在龙椅上，深深地吸了几口气，内侍们屏息在旁守候。过了约莫一盏茶的功夫，心悸渐渐止住，气息也平稳了许多，手指不再发颤。看来这几日确实操劳过度，需要适当放缓节奏才是。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '饮参汤继续批折',
                        subtext: '权力+4 | 寿命-5 | 过劳可能升级',
                        effects: { power: 4, health: -5 },
                        statusEffects: { overworked: 1 },
                        consequence: '参汤温热入喉，提了几分精神，您又埋头批折，笔走如飞。然而心悸之感并未真正消退，时不时仍觉胸口发闷、气息不匀。内侍低声提醒该歇息了，但奏折还有厚厚一摞，次日恐怕会更加疲惫。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '立即召见太医',
                        nextFlow: 'callDoctor',
                        effects: {}
                    }
                ]
            },

            /**
             * A-7: 眼花耳鸣
             * 触发：过劳 Lv2+ 且寿命偏低
             * 风格：严重过劳预警，高风险路线可引发重症
             */
            {
                id: 'incident_illness_overwork_blurred_vision',
                title: '眼花耳鸣',
                character: 'doctor',
                description: '阅折时字迹模糊，耳中嗡嗡作响，您揉了揉眼睛，险些从龙椅上滑落。',
                category: 'incident',
                phase: 'incident',
                tags: ['illness', 'overwork'],
                incidentPriority: 70,
                cooldownDays: 3,
                conditions: {
                    requiredStatuses: ['overworked'],
                    maxStats: { health: 50 }
                },
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '减半今日政务，养神为要',
                        subtext: '权力+1 | 寿命+3 | 降低过劳',
                        effects: { power: 1, health: 3 },
                        statusEffects: { overworked: -1 },
                        consequence: '您从堆积如山的奏折中挑出最紧急的几份，勉力批阅完毕后便不再强撑。内侍扶您到软榻上歇息，闭目养神片刻后，眩晕感略有缓解，耳中嗡鸣也小了些。看来今日不宜再劳神，剩余政务只好交由军机处代为处理。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '强撑，朕岂能被小疾所扰',
                        subtext: '权力+7 | 寿命-14 | 重症风险高',
                        effects: { power: 7, health: -14 },
                        statusEffects: { overworked: 3, exhausted: true },
                        consequence: '您强撑着继续视事，但眼前字迹越来越模糊，耳中嗡鸣如潮水般涌来。到了午后，您险些从龙椅上滑落，内侍们惊叫着冲上前搀扶，已是强弩之末。太监总管跪地恳请传太医，再这样下去龙体恐有大碍。',
                        consequenceStyle: 'danger'
                    },
                    {
                        text: '太医会诊，不可轻忽',
                        nextFlow: 'callDoctor',
                        effects: {}
                    }
                ]
            },

            // ====================================================
            // B. 太医诊治变体（5条新增）
            // ====================================================

            /**
             * B-1: 太医会诊（针石）
             * 风格：中等恢复，副作用小，适合中轻症
             */
            {
                id: 'incident_doctor_treatment_acupuncture',
                title: '太医会诊（针石）',
                character: 'doctor',
                description: '太医诊脉后，建议以针灸调理气血、疏通经络，请陛下定夺。',
                category: 'incident',
                phase: 'incident',
                tags: ['doctor', 'treatment', 'acupuncture'],
                incidentPriority: 80,
                cooldownDays: 2,
                choices: [
                    {
                        text: '接受针灸调理',
                        subtext: '寿命+15 | 国库-8 | 清轻度状态',
                        effects: { health: 15, treasury: -8 },
                        statusEffects: { cold: -1, overworked: -1 },
                        consequence: '太医取出银针，在您几处穴位精准施针，起初略有酸胀之感，片刻后便觉气血流通、周身舒畅。针灸施罢，不适之症缓解了大半，头脑也清明了许多。太医嘱咐明日再行一次巩固，方可彻底痊愈。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '针灸配合卧床静养',
                        subtext: '寿命+12 | 权力-4 | 过劳下降',
                        effects: { health: 12, power: -4 },
                        statusEffects: { overworked: -2, cold: -1 },
                        consequence: '针灸完毕后，您依太医之言卧床静养，内侍拉上帷帐，殿内安静得只听见炭火偶尔的轻响。这一觉睡得格外踏实，次日醒来精神明显好转，气色也红润了不少。针灸加静养的效果确实比单纯施针更为稳妥。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '不耐其法，改换他方',
                        subtext: '寿命微增 | 稍有改善',
                        effects: { health: 5 },
                        statusEffects: {},
                        consequence: '您对针灸之法心存顾虑，婉拒了太医的建议，改服了些寻常汤药。药味虽不算苦，但效果确实平平，不适之感仅消退了一两分。太医退下时微微摇头，显然对这个选择并不十分满意。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * B-2: 太医会诊（发汗）
             * 风格：风寒专项，强发汗有副作用风险
             */
            {
                id: 'incident_doctor_treatment_steam',
                title: '太医会诊（发汗）',
                character: 'doctor',
                description: '太医认为寒邪入体，需以发汗法逼出，但此法有一定风险，请陛下斟酌。',
                category: 'incident',
                phase: 'incident',
                tags: ['doctor', 'treatment', 'steam'],
                incidentPriority: 80,
                cooldownDays: 2,
                choices: [
                    {
                        text: '立即发汗，速战速决',
                        subtext: '寿命+18 | 国库-12 | 有概率引发虚弱',
                        effects: { health: 18, treasury: -12 },
                        statusEffects: { cold: 0, fever: -1, weakness: 1 },
                        consequence: '太医以猛火煎药催汗，您服下后不到半炷香的功夫便大汗淋漓，寒热随汗水一同排出体外。然而发汗过猛，您感到身体虚软无比，连翻个身都觉吃力。太医连忙又开了一剂补气方子，嘱咐今夜务必卧床静养。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '减量发汗，稳健为上',
                        subtext: '寿命+12 | 国库-8 | 更稳',
                        effects: { health: 12, treasury: -8 },
                        statusEffects: { cold: -1, fever: -1 },
                        consequence: '太医斟酌再三，将发汗药的剂量减了一半，您服下后微微出汗，并无大碍。效果虽比猛汗来得慢些，但胜在平稳安全，没有虚脱之虞。太医满意地点点头，表示明日再服一剂便可痊愈。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '改用温补，不宜发汗',
                        subtext: '寿命+8 | 国库-6 | 慢慢恢复',
                        effects: { health: 8, treasury: -6 },
                        statusEffects: { cold: -1 },
                        consequence: '您顾虑发汗伤身，改用温补之法，太医另开了一副平和的调理方子。药味温醇，服后并无不适，只是恢复起来会慢上许多。好在没有额外风险，太医说只要坚持服药数日，龙体自会渐渐好转。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * B-3: 太医建议
             * 风格：轻症/初起；强调"是否遵医嘱"的策略选择
             */
            {
                id: 'incident_doctor_treatment_rest_prescription',
                title: '太医建议',
                character: 'doctor',
                description: '太医把脉后，面色凝重地说："陛下此症尚轻，最宜静养三日，切勿劳神。"',
                category: 'incident',
                phase: 'incident',
                tags: ['doctor', 'treatment', 'advice'],
                incidentPriority: 78,
                cooldownDays: 1,
                choices: [
                    {
                        text: '依太医所言，安心静养',
                        subtext: '寿命+8 | 权力-4 | 稳健恢复',
                        effects: { health: 8, power: -4 },
                        statusEffects: { cold: -1, overworked: -1 },
                        consequence: '您依太医所言安心静养，三日间不问朝政，只在寝殿中饮药休息。内侍们悉心照料，汤药按时送上，饮食也调配得格外清淡滋补。到了第三日，您神清气爽、精神大振，龙体恢复如初。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '稍作休息，但急务还是要处理',
                        subtext: '权力+3 | 寿命+2 | 过劳微增',
                        effects: { power: 3, health: 2 },
                        statusEffects: { overworked: 1 },
                        consequence: '您折衷处理，上午歇息、下午理政，虽非完全遵照医嘱，但也算有所节制。恢复效果打了些折扣，几日后仍觉身子不大爽利，偶有倦怠之感。太医复诊时微微皱眉，叮嘱切莫再过度操劳。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '朕自有分寸，无需静养',
                        subtext: '权力+0 | 疾病持续风险+',
                        effects: {},
                        statusEffects: {},
                        consequence: '您摆手拒绝了太医的建议，声称龙体自有分寸，不必大惊小怪。太医无奈退下，在殿外长叹一声，嘱咐内侍暗中留意龙体变化。疾病未得妥善处置，恐怕会迁延日久，后患难料。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            /**
             * B-4: 太医煎药
             * 风格：发热/虚弱稳定治疗场景，关键在于"是否坚持服药"
             */
            {
                id: 'incident_doctor_treatment_decoction',
                title: '太医煎药',
                character: 'doctor',
                description: '太医已开方煎药，药味苦烈，内侍捧来一大碗，请陛下服用。',
                category: 'incident',
                phase: 'incident',
                tags: ['doctor', 'treatment', 'medicine'],
                incidentPriority: 80,
                cooldownDays: 2,
                choices: [
                    {
                        text: '按方服药，一碗饮尽',
                        subtext: '寿命+18 | 国库-10 | 清除发热/风寒',
                        effects: { health: 18, treasury: -10 },
                        statusEffects: { fever: -2, cold: -2, weakness: -1 },
                        consequence: '您屏住呼吸将整碗药一饮而尽，苦涩之味直冲喉头，内侍忙递上蜜饯压味。药虽苦口却是良药，不到一个时辰便觉热退寒消、周身轻快。太医满意地点头，说按此方再服两日，龙体便可大有起色。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '嫌苦，只喝了半碗',
                        subtext: '寿命+8 | 国库-5 | 效果减半',
                        effects: { health: 8, treasury: -5 },
                        statusEffects: { fever: -1, cold: -1 },
                        consequence: '您皱着眉头喝了半碗便再也咽不下去，实在是苦得难以下咽。太医在一旁欲言又止，半碗药效果自然打了折扣，症状只消退了一部分。好歹总算服了些进去，聊胜于无，太医嘱咐晚间再试着把剩余的喝完。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '实在太苦，推开不喝',
                        subtext: '无效果 | 病情持续风险+',
                        effects: {},
                        statusEffects: {},
                        consequence: '您一闻那浓烈的药味便皱起了眉头，伸手将药碗推开，内侍不敢强劝。太医跪在地上面有难色，连连叩首，但您心意已决不肯服药。病情未得药力压制，恐怕会迁延难愈，日后治起来更加棘手。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            /**
             * B-5: 太医会诊（群医）
             * 风格：重症专用，高成本高收益，有次日乏力代价
             * 触发：health < 30 或连续疾病
             */
            {
                id: 'incident_doctor_treatment_consult_panel',
                title: '太医会诊（群医）',
                character: 'doctor',
                description: '龙体告急，太医院正率众太医齐聚殿前，会诊之声此起彼伏，气氛凝重。',
                category: 'incident',
                phase: 'incident',
                tags: ['doctor', 'treatment', 'serious'],
                incidentPriority: 85,
                cooldownDays: 5,
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '群医会诊，倾力救治',
                        subtext: '寿命+40 | 国库-30 | 清重症 | 次日乏力',
                        effects: { health: 40, treasury: -30 },
                        statusEffects: { fever: 0, cold: 0, weakness: 1, overworked: 0 },
                        consequence: '太医院正率领六位太医轮番把脉、会商方剂，殿内药香缭绕、针石并用，忙碌了整整两个时辰。群医倾力救治之下，龙体终于转危为安，热势退去、脉象渐稳。只是折腾了这一番，您已精疲力竭，今日再无余力处理任何事务。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '择一名医，不必大动干戈',
                        subtext: '寿命+22 | 国库-15 | 清部分重症',
                        effects: { health: 22, treasury: -15 },
                        statusEffects: { fever: -2, cold: -1, overworked: -1 },
                        consequence: '您从众太医中钦点了一位医术最精的老太医，由他独自诊治。老太医沉吟片刻，开出一副精妙方子，药到之处果然妙手回春，龙体明显好转。不过老太医叮嘱仍需静养数日，万不可急于操劳，否则旧疾恐有反复。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '先观其变，不急于用药',
                        subtext: '寿命无回 | 重症风险持续',
                        effects: {},
                        statusEffects: {},
                        consequence: '您让太医们暂缓施治，表示想再观其变化，众太医面面相觑却不敢违旨。殿外廊下，太医院正忧心忡忡地低语，病情变化难以预料，拖延下去恐怕会越来越棘手。风险犹在，只盼龙体自有天佑，能够挺过这一关。',
                        consequenceStyle: 'danger'
                    }
                ]
            }

        ]; // end return
    },

    hooks: {},

    cleanup: function() {
        console.log('IllnessEventsModule cleaned up');
    }
};

// ========== 导出 ==========

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        StatusSystemModule,
        IllnessEventsModule,
        StatusPriorities
    };
}