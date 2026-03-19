// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块5: World Ripple Module - 世界涟漪系统
// V2.3.4
//
// 职责：
//   承接"长期后果不直接说透，但会改变后续事件概率和分支"的系统。
//   本模块不直接影响核心数值（popularity/treasury等），
//   而是维护一套独立的"隐藏世界变量"（rippleVars），
//   通过 hooks 对事件触发概率、选项权重、阶段走向施加影响。
//
// 核心数据存放位置：
//   gameState.moduleData.worldRipple（私有数据区）
//
// 维护的隐藏变量（第一批，V2.3.4）：
//
//   ── 外交线 ──
//   foreignEtiquetteScore    外邦礼遇评分   -10~10  正=礼遇厚，负=轻慢多
//   foreignInsultCount       累计轻慢外使次数  0~∞
//   borderTension            边境紧张度       0~10
//   warRisk                  战争风险         0~10
//
//   ── 反腐/信息流线 ──
//   antiCorruptionPressure   反腐高压强度     0~10
//   officialFear             官员恐惧度       0~10
//   intelFlow                信息流通度       0~10（越高=奏报越通畅）
//   courtTrustSplit          朝堂信任分裂度   0~10
//   loyalistAudienceChance   忠臣密奏概率     0~1（基础概率）
//   powerUsurpRisk           架空皇权风险     0~10
//
//   ── 民生/战争线 ──
//   publicSupport            民意基础         0~10（独立于 popularity）
//   warMobilizationEfficiency 战时征调效率    0~10
//   supplyStability          补给稳定度       0~10
//
//   ── 朝堂生态线（V2.3.4 新增） ──
//   councilDelegationCount   累计交内阁处理次数  0~∞
//   bureaucraticAutonomy     官僚自治倾向     0~10
//   leisureDisrepute         玩乐风评损耗     0~10
//   leisureIntelBonus        玩乐情报红利     0~10（微服/宴游带来的民情信息）
//
// Hook 使用方式：
//   afterChoiceResolve  → 读取 choice.rippleEffects，更新 rippleVars
//   onPeriodStart       → 根据 rippleVars 决定是否注入涟漪衍生事件
//   beforeChoiceResolve → 根据 rippleVars 生成"风向警告"（不阻止，只提示）
//   onDailySettlement   → rippleVars 自然衰减/累积，生成隐性摘要
//   onDayStart          → 检查是否触发阶段性涟漪事件（战争/党争/忠臣密奏）
// ==========================================

'use strict';

const WorldRippleModule = {
    id: 'worldRipple',
    name: 'World Ripple Module',
    version: '2.3.4',
    dependencies: [],

    priority: 200,   // 晚于 StatusSystem(100) 但早于 StageEval(300)
    phase: 'normal',

    // ──────────────────────────────────────────────
    // 初始化
    // ──────────────────────────────────────────────

    init: function(kernel) {
        this.kernel = kernel;
        console.log('✓ WorldRippleModule initialized');
        return { success: true };
    },

    // ──────────────────────────────────────────────
    // rippleVars 默认值（写入 gameState.moduleData.worldRipple）
    // ──────────────────────────────────────────────

    DEFAULT_RIPPLE_VARS: {
        // 外交线
        foreignEtiquetteScore:      0,
        foreignInsultCount:          0,
        borderTension:               0,
        warRisk:                     0,

        // 反腐/信息流线
        antiCorruptionPressure:      0,
        officialFear:                0,
        intelFlow:                   10,   // 初始畅通
        courtTrustSplit:             0,
        loyalistAudienceChance:      0.05, // 基础5%
        powerUsurpRisk:              0,

        // 民生/战争线
        publicSupport:               5,
        warMobilizationEfficiency:   5,
        supplyStability:             7,

        // 朝堂生态线
        councilDelegationCount:      0,
        bureaucraticAutonomy:        0,
        leisureDisrepute:            0,
        leisureIntelBonus:           0,

        // 元数据
        _lastRippleDay:              0,    // 上次结算日
        _pendingHints:               [],   // 待展示的风向暗示文本
        _recentRippleEvents:         [],   // 最近触发过的涟漪事件（去重）
    },

    /**
     * 获取 rippleVars（懒初始化）
     */
    _getRipple: function(gameState) {
        if (!gameState.moduleData) gameState.moduleData = {};
        if (!gameState.moduleData.worldRipple) {
            gameState.moduleData.worldRipple =
                JSON.parse(JSON.stringify(this.DEFAULT_RIPPLE_VARS));
        }
        return gameState.moduleData.worldRipple;
    },

    // ──────────────────────────────────────────────
    // 涟漪变量上下限约束
    // ──────────────────────────────────────────────

    RIPPLE_BOUNDS: {
        foreignEtiquetteScore:     { min: -10, max: 10  },
        foreignInsultCount:         { min: 0,   max: 999 },
        borderTension:              { min: 0,   max: 10  },
        warRisk:                    { min: 0,   max: 10  },
        antiCorruptionPressure:     { min: 0,   max: 10  },
        officialFear:               { min: 0,   max: 10  },
        intelFlow:                  { min: 0,   max: 10  },
        courtTrustSplit:            { min: 0,   max: 10  },
        loyalistAudienceChance:     { min: 0,   max: 0.5 },
        powerUsurpRisk:             { min: 0,   max: 10  },
        publicSupport:              { min: 0,   max: 10  },
        warMobilizationEfficiency:  { min: 0,   max: 10  },
        supplyStability:            { min: 0,   max: 10  },
        councilDelegationCount:     { min: 0,   max: 999 },
        bureaucraticAutonomy:       { min: 0,   max: 10  },
        leisureDisrepute:           { min: 0,   max: 10  },
        leisureIntelBonus:          { min: 0,   max: 10  },
    },

    _clamp: function(key, value) {
        const b = this.RIPPLE_BOUNDS[key];
        if (!b) return value;
        return Math.max(b.min, Math.min(b.max, value));
    },

    _applyRippleDelta: function(ripple, deltas) {
        if (!deltas) return;
        Object.entries(deltas).forEach(([key, delta]) => {
            if (key.startsWith('_')) return; // 跳过元数据字段
            if (ripple[key] === undefined) return;
            if (key === 'loyalistAudienceChance') {
                ripple[key] = this._clamp(key, ripple[key] + delta);
            } else {
                ripple[key] = this._clamp(key, ripple[key] + delta);
            }
        });
    },

    // ──────────────────────────────────────────────
    // 涟漪事件池定义
    // ──────────────────────────────────────────────

    /**
     * defineEvents
     * 定义所有涟漪衍生事件（incident 类型，由 onPeriodStart/onDayStart 注入队列）
     *
     * 事件 ID 命名规范：ripple_[线]_[严重度]_[序号]
     *   外交线:   ripple_foreign_*
     *   反腐线:   ripple_corrupt_*
     *   战争线:   ripple_war_*
     *   内阁线:   ripple_council_*
     *   玩乐线:   ripple_leisure_*
     *   忠臣线:   ripple_loyalist_*
     */
    defineEvents: function() {
        return [

            // ====================================================
            // ── 外交线涟漪事件（3条）
            // ====================================================

            /**
             * ripple_foreign_mild_embassy_cold
             * 触发条件：foreignInsultCount >= 2 且 borderTension <= 4
             * 风格：外使态度转冷，轻微预警
             */
            {
                id: 'ripple_foreign_mild_embassy_cold',
                character: 'envoy',
                title: '外使措辞生变',
                description: '礼部呈报：近期邻国使节回函措辞明显趋冷，往来书信中恭谦之语大减，言辞间隐有不满。',
                category: 'incident',
                phase: 'incident',
                tags: ['foreign', 'ripple', 'diplomatic'],
                incidentPriority: 45,
                cooldownDays: 5,
                uiHints: { isWarning: false, modalStyle: 'warning' },
                choices: [
                    {
                        text: '遣礼官修书，重申友好之意',
                        subtext: '国库-5 | 外交分+2 | 边境紧张-1',
                        effects: { treasury: -5 },
                        rippleEffects: { foreignEtiquetteScore: 2, borderTension: -1 },
                        consequence: '礼官妥善修书，措辞得体，外使气氛略有回暖。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '不予理会，来使自当守礼',
                        subtext: '外邦轻视度↑ | 边境紧张+1',
                        effects: {},
                        rippleEffects: { foreignInsultCount: 1, borderTension: 1, foreignEtiquetteScore: -1 },
                        consequence: '礼部官员面有忧色，此事暂且搁置，但风波未必就此平息。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '召见使节，当面申明朝廷态度',
                        subtext: '权力+3 | 外交分±0 | 依陈述而定',
                        effects: { power: 3 },
                        rippleEffects: { foreignEtiquetteScore: 1 },
                        consequence: '使节当面领受圣意，神情有所收敛，但回国后如何转述尚未可知。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * ripple_foreign_medium_border_friction
             * 触发条件：borderTension >= 4 且 warRisk <= 6
             * 风格：边关小摩擦升级，中等警戒
             */
            {
                id: 'ripple_foreign_medium_border_friction',
                character: 'general',
                title: '边关摩擦加剧',
                description: '边将急报：近月外邦骑兵多次越境试探，边军已数度驱离，双方剑拔弩张，守将请求示下。',
                category: 'incident',
                phase: 'incident',
                tags: ['foreign', 'military', 'ripple', 'border'],
                incidentPriority: 60,
                cooldownDays: 7,
                uiHints: { isWarning: true, modalStyle: 'warning' },
                choices: [
                    {
                        text: '增兵驻守，强硬示威',
                        subtext: '军力+6 | 国库-12 | 边境紧张+1 | 战争风险+1',
                        effects: { military: 6, treasury: -12 },
                        rippleEffects: { borderTension: 1, warRisk: 1, warMobilizationEfficiency: 1 },
                        consequence: '增兵消息传出，边境对峙更为紧绷，但我方气势未馁。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '遣使谈判，以和为贵',
                        subtext: '国库-8 | 边境紧张-2 | 战争风险-1 | 军力微降',
                        effects: { treasury: -8, military: -2 },
                        rippleEffects: { borderTension: -2, warRisk: -1, foreignEtiquetteScore: 1 },
                        consequence: '和谈使节已出发，边境暂时平静，但谈判结果尚难预料。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '令边将自行处置，勿扰朝廷',
                        subtext: '边境紧张+2 | 信息流-1 | 官僚自治+1',
                        effects: {},
                        rippleEffects: { borderTension: 2, intelFlow: -1, bureaucraticAutonomy: 1 },
                        consequence: '边将接令，将一切纳入自行处置，但此举或使边情更难掌控。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            /**
             * ripple_foreign_high_war_imminent
             * 触发条件：warRisk >= 7
             * 风格：战争一触即发，高危决策
             */
            {
                id: 'ripple_foreign_high_war_imminent',
                character: 'general',
                title: '边患告急',
                description: '八百里加急入京：外邦主力已在边境集结，各处烽火台相继点燃，战事一触即发，请陛下速速定夺！',
                category: 'incident',
                phase: 'incident',
                tags: ['foreign', 'military', 'ripple', 'war', 'critical'],
                incidentPriority: 90,
                cooldownDays: 10,
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '全力迎战，誓死守土',
                        subtext: '军力±看储备 | 国库-20 | 民心大幅联动 | 战争风险清零（胜）或+3（败）',
                        effects: { treasury: -20 },
                        rippleEffects: {
                            warRisk: -5,
                            borderTension: -3,
                            warMobilizationEfficiency: 2,
                            publicSupport: 2
                        },
                        consequence: '圣旨颁下，三军振奋，边关战鼓已起。胜负在此一举，天下目光皆聚于此。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '割地议和，以换太平',
                        subtext: '战争风险-5 | 民心-15 | 权力-10 | 外交分-3',
                        effects: { popularity: -15, power: -10 },
                        rippleEffects: {
                            warRisk: -5,
                            borderTension: -4,
                            foreignEtiquetteScore: -3,
                            publicSupport: -3,
                            courtTrustSplit: 3
                        },
                        consequence: '割地诏书颁出，朝野哗然，百官中已有人低声议论，此举动摇根基。',
                        consequenceStyle: 'danger'
                    },
                    {
                        text: '坚守不战，拖延拉锯',
                        subtext: '战争风险+1 | 国库-10 | 补给稳定-2',
                        effects: { treasury: -10 },
                        rippleEffects: {
                            warRisk: 1,
                            supplyStability: -2,
                            borderTension: 0
                        },
                        consequence: '守而不战，双方陷入对峙，粮草消耗每日递增，局势依然悬而未决。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ====================================================
            // ── 反腐/信息流涟漪事件（3条）
            // ====================================================

            /**
             * ripple_corrupt_intel_drought
             * 触发条件：intelFlow <= 4 且 officialFear >= 4
             * 风格：奏报突然变少，信息断层
             */
            {
                id: 'ripple_corrupt_intel_drought',
                character: 'censor',
                title: '奏报骤减',
                description: '内阁禀报：近日各部院呈递奏折数量骤减，往日繁忙的奏报通道变得冷清，诸事似乎悄然搁置。',
                category: 'incident',
                phase: 'incident',
                tags: ['corrupt', 'intelflow', 'ripple'],
                incidentPriority: 50,
                cooldownDays: 6,
                uiHints: { isWarning: false, modalStyle: 'warning' },
                choices: [
                    {
                        text: '下旨严令各部及时奏报，违者问责',
                        subtext: '权力+5 | 信息流+2 | 官员恐惧+1（短期）',
                        effects: { power: 5 },
                        rippleEffects: { intelFlow: 2, officialFear: 1, antiCorruptionPressure: 1 },
                        consequence: '圣旨颁下，各部院急忙补报，但言辞间多了几分谨小慎微。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '私下召见数位可信大臣，探听实情',
                        subtext: '忠臣密奏概率+0.05 | 信息流+3 | 更有利',
                        effects: {},
                        rippleEffects: { intelFlow: 3, loyalistAudienceChance: 0.05, officialFear: -1 },
                        consequence: '几位心腹大臣据实陈情，您对当前局势的掌握顿时清晰许多。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '暂且观望，或许不过是政务清淡',
                        subtext: '信息流-1 | 官僚自治+1',
                        effects: {},
                        rippleEffects: { intelFlow: -1, bureaucraticAutonomy: 1 },
                        consequence: '您未作追问，内阁各部依旧保持沉默，朝堂上弥漫着一种微妙的静默。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * ripple_corrupt_loyalist_audience
             * 触发条件：loyalistAudienceChance 概率滚动触发（每日检查）
             * 风格：忠臣密奏，关键情报
             */
            {
                id: 'ripple_corrupt_loyalist_audience',
                character: 'scholar',
                title: '忠臣密奏',
                description: '一名御史深夜求见，面色凝重，低声道："陛下，臣有要事密奏，朝中有些动向，外人不知，臣不得不言。"',
                category: 'incident',
                phase: 'incident',
                tags: ['corrupt', 'loyalist', 'ripple', 'intel'],
                incidentPriority: 65,
                cooldownDays: 4,
                uiHints: { isWarning: false, modalStyle: 'default' },
                choices: [
                    {
                        text: '令其尽言，朕洗耳恭听',
                        subtext: '信息流+2 | 朝堂信任分裂-1 | 获得重要情报',
                        effects: {},
                        rippleEffects: {
                            intelFlow: 2,
                            courtTrustSplit: -1,
                            loyalistAudienceChance: -0.02,
                            powerUsurpRisk: -1
                        },
                        consequence: '御史据实密奏，您对朝中某些暗流有了清醒认识，心中已有计较。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '嘉奖其忠心，令其暗中继续观察',
                        subtext: '忠臣密奏概率+0.03 | 信息流+1',
                        effects: {},
                        rippleEffects: { loyalistAudienceChance: 0.03, intelFlow: 1, officialFear: -1 },
                        consequence: '您的赏识让御史倍感振奋，他恭谨退下，誓将继续为陛下耳目。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '斥其多事，朝中自有朕做主',
                        subtext: '忠臣密奏概率-0.05 | 信息流-2',
                        effects: {},
                        rippleEffects: {
                            loyalistAudienceChance: -0.05,
                            intelFlow: -2,
                            officialFear: 1
                        },
                        consequence: '御史惶惶而退，此后忠言之路或将更加迂曲。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            /**
             * ripple_corrupt_usurp_shadow
             * 触发条件：powerUsurpRisk >= 6 且 bureaucraticAutonomy >= 5
             * 风格：架空苗头，最高危
             */
            {
                id: 'ripple_corrupt_usurp_shadow',
                character: 'minister',
                title: '代拟圣意',
                description: '您无意间翻阅内阁处置记录，发现某首辅已连续数日"代拟批复"多份奏折，措辞之间隐含对皇权的越俎之意。',
                category: 'incident',
                phase: 'incident',
                tags: ['corrupt', 'usurp', 'ripple', 'critical'],
                incidentPriority: 85,
                cooldownDays: 8,
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '当廷质问，严词警示',
                        subtext: '权力+8 | 架空风险-3 | 官员恐惧+2 | 信息流-1（短期）',
                        effects: { power: 8 },
                        rippleEffects: {
                            powerUsurpRisk: -3,
                            officialFear: 2,
                            intelFlow: -1,
                            courtTrustSplit: 2
                        },
                        consequence: '您当廷厉声质问，首辅汗流浃背，百官无不噤若寒蝉，但朝堂气氛更加紧绷。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '暗中布局，先收证据再行处置',
                        subtext: '权力+3 | 架空风险-1 | 忠臣密奏概率+0.05',
                        effects: { power: 3 },
                        rippleEffects: {
                            powerUsurpRisk: -1,
                            loyalistAudienceChance: 0.05,
                            intelFlow: 1
                        },
                        consequence: '您未动声色，暗中已令心腹留意，此事将在恰当时机彻底了结。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '暂且忍让，待局势稳定再说',
                        subtext: '架空风险+2 | 官僚自治+2 | 皇权进一步削弱',
                        effects: {},
                        rippleEffects: { powerUsurpRisk: 2, bureaucraticAutonomy: 2, intelFlow: -1 },
                        consequence: '此事就此搁置，但首辅神色中已有了一丝难以掩饰的自得。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            // ====================================================
            // ── 内阁/策略推进涟漪事件（2条）
            // ====================================================

            /**
             * ripple_council_overreliance
             * 触发条件：councilDelegationCount >= 5 且 bureaucraticAutonomy >= 4
             * 风格：内阁坐大苗头
             */
            {
                id: 'ripple_council_overreliance',
                character: 'minister',
                title: '内阁渐有主见',
                description: '您察觉到，内阁近来处置事务时日益倾向"先做后报"，某些奏折甚至已批复完毕才呈至御案。',
                category: 'incident',
                phase: 'incident',
                tags: ['council', 'ripple', 'autonomy'],
                incidentPriority: 55,
                cooldownDays: 6,
                uiHints: { isWarning: false, modalStyle: 'warning' },
                choices: [
                    {
                        text: '重申规矩：一切大事须先请旨',
                        subtext: '权力+5 | 官僚自治-2 | 官员恐惧+1',
                        effects: { power: 5 },
                        rippleEffects: { bureaucraticAutonomy: -2, officialFear: 1, intelFlow: 1 },
                        consequence: '内阁领旨，此后凡事又重新呈报请示，运转稍显迟缓，但皇权得以重申。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '适度放权，内阁效率反而更高',
                        subtext: '官僚自治+1 | 架空风险+1 | 短期权力损耗小',
                        effects: { power: -2 },
                        rippleEffects: { bureaucraticAutonomy: 1, powerUsurpRisk: 1 },
                        consequence: '您默许了内阁的行事风格，效率确实提升，但皇权的边界也在悄然移动。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            /**
             * ripple_council_policy_drift
             * 触发条件：bureaucraticAutonomy >= 7
             * 风格：内阁政策偏离皇帝意志
             */
            {
                id: 'ripple_council_policy_drift',
                character: 'minister',
                title: '政令出自内阁',
                description: '一道已颁布施行的政令，您竟是从民间传言中才得知其具体内容——内阁显然并未详细请示便擅自颁行。',
                category: 'incident',
                phase: 'incident',
                tags: ['council', 'ripple', 'autonomy', 'critical'],
                incidentPriority: 75,
                cooldownDays: 10,
                uiHints: { isWarning: true, modalStyle: 'danger' },
                choices: [
                    {
                        text: '立即废止该政令，追责内阁',
                        subtext: '权力+10 | 民心±不定 | 官僚自治-4 | 官员恐惧+3',
                        effects: { power: 10, popularity: -5 },
                        rippleEffects: {
                            bureaucraticAutonomy: -4,
                            powerUsurpRisk: -3,
                            officialFear: 3,
                            intelFlow: -1
                        },
                        consequence: '政令就此废止，内阁主事者被严词申饬，但骤然翻令令民间无所适从。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '默许该政令，但要求今后事先请旨',
                        subtext: '权力-3 | 官僚自治-1 | 短期稳定',
                        effects: { power: -3 },
                        rippleEffects: { bureaucraticAutonomy: -1, powerUsurpRisk: -1 },
                        consequence: '您就此定下规矩，内阁领命，此事暂时平息，但皇权已退让一步。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '暂且不动，秘密彻查幕后主使',
                        subtext: '忠臣密奏概率+0.05 | 信息流+2 | 架空风险不变',
                        effects: {},
                        rippleEffects: {
                            loyalistAudienceChance: 0.05,
                            intelFlow: 2,
                            powerUsurpRisk: 1
                        },
                        consequence: '表面不动声色，暗中已布下耳目，等待幕后脉络一一浮现。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            // ====================================================
            // ── 玩乐涟漪事件（2条）
            // ====================================================

            /**
             * ripple_leisure_rumor
             * 触发条件：leisureDisrepute >= 5
             * 风格：玩乐风评引发朝野流言
             */
            {
                id: 'ripple_leisure_rumor',
                character: 'censor',
                title: '朝野流言四起',
                description: '御史台悄然递上密折：坊间流传陛下"荒废朝政、纵情玩乐"，言辞虽未触碰朝堂，但已在士子间广为议论。',
                category: 'incident',
                phase: 'incident',
                tags: ['leisure', 'ripple', 'reputation'],
                incidentPriority: 40,
                cooldownDays: 7,
                uiHints: { isWarning: false, modalStyle: 'warning' },
                choices: [
                    {
                        text: '勤政数日以正视听，重塑形象',
                        subtext: '权力+6 | 玩乐风评-3 | 寿命-2（连续劳累）',
                        effects: { power: 6, health: -2 },
                        rippleEffects: { leisureDisrepute: -3, publicSupport: 1 },
                        consequence: '您连续勤政数日，朝野风评渐有好转，坊间议论也随之减少。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '不在乎流言，依旧我行我素',
                        subtext: '玩乐风评+2 | 权力-3 | 民心-3',
                        effects: { power: -3, popularity: -3 },
                        rippleEffects: { leisureDisrepute: 2, courtTrustSplit: 1 },
                        consequence: '您对此不加理会，流言未息反而愈演愈烈，朝中也悄然出现了异样声音。',
                        consequenceStyle: 'danger'
                    },
                    {
                        text: '借微服私访之机，释放亲民信号',
                        subtext: '玩乐情报+2 | 民心+3 | 玩乐风评-1',
                        effects: { popularity: 3 },
                        rippleEffects: { leisureDisrepute: -1, leisureIntelBonus: 2, publicSupport: 1 },
                        consequence: '您微服出行，百姓见天子亲近，议论渐止，反得几分民心。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            /**
             * ripple_leisure_intel_windfall
             * 触发条件：leisureIntelBonus >= 4（玩乐情报红利积累）
             * 风格：微服/宴游带来意外情报
             */
            {
                id: 'ripple_leisure_intel_windfall',
                character: 'guard',
                title: '宴间偶得情报',
                description: '昨夜宴游之际，一名侍卫悄悄附耳禀道：席间有位商人无意间透露了一条颇为关键的民情信息……',
                category: 'incident',
                phase: 'incident',
                tags: ['leisure', 'ripple', 'intel'],
                incidentPriority: 35,
                cooldownDays: 5,
                uiHints: { isWarning: false, modalStyle: 'default' },
                choices: [
                    {
                        text: '深入追问，彻底了解实情',
                        subtext: '信息流+3 | 玩乐情报红利消耗 | 可能触发后续事件',
                        effects: {},
                        rippleEffects: {
                            intelFlow: 3,
                            leisureIntelBonus: -3,
                            publicSupport: 1
                        },
                        consequence: '您巧妙追问，得到了一份难以通过常规渠道获取的民情实情，心中已有定计。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '记下此事，令有司查证',
                        subtext: '信息流+1 | 权力+2',
                        effects: { power: 2 },
                        rippleEffects: { intelFlow: 1, leisureIntelBonus: -1 },
                        consequence: '此事已交有司稽查，真伪尚待核实，但您已比往常多了一层掌握。',
                        consequenceStyle: 'info'
                    }
                ]
            }

        ]; // end return
    },

    // ──────────────────────────────────────────────
    // Hooks
    // ──────────────────────────────────────────────

    hooks: {

        /**
         * onDayStart
         * 每日初始检查：
         *   1. 基于当前 rippleVars 决定是否将涟漪事件注入 incident 队列
         *   2. 输出当日隐性风向提示（_pendingHints）
         *
         * 返回格式：{ eventsToQueue: [], flags: {} }
         */
        onDayStart: function(gameState, context) {
            const ripple  = this._getRipple(gameState);
            const rng     = context.kernel ? context.kernel.rng : { roll: (p) => Math.random() < p, next: Math.random };
            const eventsToQueue = [];

            // ── 外交线检查 ──────────────────────────────

            // 外使措辞转冷（轻量预警）
            if (ripple.foreignInsultCount >= 2 && ripple.borderTension <= 4 &&
                !this._recentlyTriggered(ripple, 'ripple_foreign_mild_embassy_cold', 5) &&
                rng.roll(0.35)) {
                eventsToQueue.push('ripple_foreign_mild_embassy_cold');
                this._markTriggered(ripple, 'ripple_foreign_mild_embassy_cold', gameState.day);
            }

            // 边关摩擦
            if (ripple.borderTension >= 4 && ripple.warRisk <= 6 &&
                !this._recentlyTriggered(ripple, 'ripple_foreign_medium_border_friction', 7) &&
                rng.roll(0.45)) {
                eventsToQueue.push('ripple_foreign_medium_border_friction');
                this._markTriggered(ripple, 'ripple_foreign_medium_border_friction', gameState.day);
            }

            // 边患告急（高危）
            if (ripple.warRisk >= 7 &&
                !this._recentlyTriggered(ripple, 'ripple_foreign_high_war_imminent', 10) &&
                rng.roll(0.65)) {
                eventsToQueue.push('ripple_foreign_high_war_imminent');
                this._markTriggered(ripple, 'ripple_foreign_high_war_imminent', gameState.day);
            }

            // ── 反腐/信息流检查 ──────────────────────────

            // 奏报骤减
            if (ripple.intelFlow <= 4 && ripple.officialFear >= 4 &&
                !this._recentlyTriggered(ripple, 'ripple_corrupt_intel_drought', 6) &&
                rng.roll(0.50)) {
                eventsToQueue.push('ripple_corrupt_intel_drought');
                this._markTriggered(ripple, 'ripple_corrupt_intel_drought', gameState.day);
            }

            // 忠臣密奏（概率触发）
            if (rng.roll(ripple.loyalistAudienceChance) &&
                !this._recentlyTriggered(ripple, 'ripple_corrupt_loyalist_audience', 4)) {
                eventsToQueue.push('ripple_corrupt_loyalist_audience');
                this._markTriggered(ripple, 'ripple_corrupt_loyalist_audience', gameState.day);
            }

            // 代拟圣意（高危）
            if (ripple.powerUsurpRisk >= 6 && ripple.bureaucraticAutonomy >= 5 &&
                !this._recentlyTriggered(ripple, 'ripple_corrupt_usurp_shadow', 8) &&
                rng.roll(0.55)) {
                eventsToQueue.push('ripple_corrupt_usurp_shadow');
                this._markTriggered(ripple, 'ripple_corrupt_usurp_shadow', gameState.day);
            }

            // ── 内阁线检查 ───────────────────────────────

            if (ripple.councilDelegationCount >= 5 && ripple.bureaucraticAutonomy >= 4 &&
                !this._recentlyTriggered(ripple, 'ripple_council_overreliance', 6) &&
                rng.roll(0.40)) {
                eventsToQueue.push('ripple_council_overreliance');
                this._markTriggered(ripple, 'ripple_council_overreliance', gameState.day);
            }

            if (ripple.bureaucraticAutonomy >= 7 &&
                !this._recentlyTriggered(ripple, 'ripple_council_policy_drift', 10) &&
                rng.roll(0.60)) {
                eventsToQueue.push('ripple_council_policy_drift');
                this._markTriggered(ripple, 'ripple_council_policy_drift', gameState.day);
            }

            // ── 玩乐线检查 ───────────────────────────────

            if (ripple.leisureDisrepute >= 5 &&
                !this._recentlyTriggered(ripple, 'ripple_leisure_rumor', 7) &&
                rng.roll(0.45)) {
                eventsToQueue.push('ripple_leisure_rumor');
                this._markTriggered(ripple, 'ripple_leisure_rumor', gameState.day);
            }

            if (ripple.leisureIntelBonus >= 4 &&
                !this._recentlyTriggered(ripple, 'ripple_leisure_intel_windfall', 5) &&
                rng.roll(0.55)) {
                eventsToQueue.push('ripple_leisure_intel_windfall');
                this._markTriggered(ripple, 'ripple_leisure_intel_windfall', gameState.day);
            }

            // 生成当日隐性风向提示
            ripple._pendingHints = this._generateDailyHints(ripple);

            console.log(`[WorldRipple] onDayStart D${gameState.day}: queuing ${eventsToQueue.length} ripple event(s)`, eventsToQueue);

            return { eventsToQueue, flags: {} };
        },

        /**
         * afterChoiceResolve
         * 读取 choice.rippleEffects，应用到 rippleVars
         * 同时处理 hiddenEffects 中与涟漪相关的字段（兼容旧事件）
         *
         * 返回格式：{ additionalEffects: {} }
         */
        afterChoiceResolve: function(gameState, event, choice, results, context) {
            const ripple = this._getRipple(gameState);

            // 应用 choice.rippleEffects（新格式）
            if (choice.rippleEffects) {
                this._applyRippleDelta(ripple, choice.rippleEffects);
                console.log('[WorldRipple] applied rippleEffects:', choice.rippleEffects);
            }

            // 兼容旧 hiddenEffects 中的涟漪相关字段
            if (choice.hiddenEffects) {
                const compatMap = {
                    warWeariness:      'warRisk',
                    courtCorruption:   'antiCorruptionPressure',
                };
                const compatDeltas = {};
                Object.entries(choice.hiddenEffects).forEach(([key, val]) => {
                    const mapped = compatMap[key];
                    if (mapped) compatDeltas[mapped] = val;
                });
                if (Object.keys(compatDeltas).length > 0) {
                    this._applyRippleDelta(ripple, compatDeltas);
                }
            }

            // 事件 tags 自动推导（减少策划手动标注负担）
            this._autoInferRippleFromTags(ripple, event, choice, gameState);

            return { additionalEffects: {} };
        },

        /**
         * beforeChoiceResolve
         * 根据 rippleVars 生成"风向暗示"（不阻止，只提示）
         * 供 UI 在结果卡尾部显示一行浅色暗示文本
         *
         * 返回格式：{ warnings: [], effectModifiers: {} }
         */
        beforeChoiceResolve: function(gameState, event, choice, context) {
            const ripple   = this._getRipple(gameState);
            const warnings = [];

            // 边患风险提示（military 相关选择）
            if (choice.effects && choice.effects.military < 0 && ripple.warRisk >= 5) {
                warnings.push({
                    type:     'ripple_foreign',
                    severity: 'medium',
                    message:  '边境局势尚未平稳，削减军力恐有隐患',
                    isHint:   true   // 区分"风向暗示"与普通警告
                });
            }

            // 信息流枯竭提示（work 类选择时）
            if (event.tags && event.tags.includes('work') && ripple.intelFlow <= 3) {
                warnings.push({
                    type:     'ripple_intel',
                    severity: 'info',
                    message:  '近日奏报有所减少，所见或已非全貌',
                    isHint:   true
                });
            }

            // 架空风险高时的权力相关警告
            if (choice.effects && choice.effects.power < 0 && ripple.powerUsurpRisk >= 5) {
                warnings.push({
                    type:     'ripple_usurp',
                    severity: 'high',
                    message:  '朝中已有架空苗头，此时退让恐生变数',
                    isHint:   true
                });
            }

            return { warnings, effectModifiers: {} };
        },

        /**
         * onDailySettlement
         * rippleVars 自然衰减/累积（每日微量变化）
         * 生成"隐性局势摘要"供 StageEvaluationModule 使用
         *
         * 返回格式：{ penalties: {}, messages: [] }
         */
        onDailySettlement: function(gameState, context) {
            const ripple   = this._getRipple(gameState);
            const messages = [];
            const penalties = {};

            // ── 自然衰减（趋向均值，避免变量长期极端化） ──

            // 边境紧张：无军事冲突时每日微降
            if (ripple.borderTension > 0 && ripple.warRisk < 5) {
                ripple.borderTension = this._clamp('borderTension', ripple.borderTension - 0.2);
            }

            // 官员恐惧：时间冲淡，每日微降
            if (ripple.officialFear > 0) {
                ripple.officialFear = this._clamp('officialFear', ripple.officialFear - 0.15);
            }

            // 信息流：若无外力干扰，每日微量恢复
            if (ripple.intelFlow < 8 && ripple.antiCorruptionPressure < 5 &&
                ripple.bureaucraticAutonomy < 5) {
                ripple.intelFlow = this._clamp('intelFlow', ripple.intelFlow + 0.1);
            }

            // 玩乐风评：时间淡化
            if (ripple.leisureDisrepute > 0) {
                ripple.leisureDisrepute = this._clamp('leisureDisrepute', ripple.leisureDisrepute - 0.1);
            }

            // 玩乐情报红利：每日衰减（不用会消失）
            if (ripple.leisureIntelBonus > 0) {
                ripple.leisureIntelBonus = this._clamp('leisureIntelBonus', ripple.leisureIntelBonus - 0.2);
            }

            // ── 高危状态每日代价 ──

            // 战争风险 >= 7：每日消耗补给
            if (ripple.warRisk >= 7) {
                penalties.treasury = (penalties.treasury || 0) - 2;
                messages.push('战云笼罩，军需消耗加剧 -2');
            }

            // 架空风险 >= 7：每日权力侵蚀
            if (ripple.powerUsurpRisk >= 7) {
                penalties.power = (penalties.power || 0) - 2;
                messages.push('皇权式微，内阁影响渗透 -2');
            }

            // intelFlow 极低（<=2）：有效政务效率下降（随机触发）
            if (ripple.intelFlow <= 2) {
                const rng = context.kernel ? context.kernel.rng : { roll: (p) => Math.random() < p };
                if (rng.roll(0.4)) {
                    penalties.power = (penalties.power || 0) - 1;
                    messages.push('奏报不畅，政令传达受阻 -1');
                }
            }

            ripple._lastRippleDay = gameState.day;

            return { penalties, messages };
        }
    },

    // ──────────────────────────────────────────────
    // 内部工具方法
    // ──────────────────────────────────────────────

    /**
     * 检查涟漪事件是否近期已触发（防刷屏）
     */
    _recentlyTriggered: function(ripple, eventId, withinDays) {
        if (!ripple._recentRippleEvents) ripple._recentRippleEvents = [];
        const entry = ripple._recentRippleEvents.find(e => e.id === eventId);
        if (!entry) return false;
        // 使用 _lastRippleDay 作为当前天数参考
        return (ripple._lastRippleDay - entry.day) < withinDays;
    },

    _markTriggered: function(ripple, eventId, day) {
        if (!ripple._recentRippleEvents) ripple._recentRippleEvents = [];
        const idx = ripple._recentRippleEvents.findIndex(e => e.id === eventId);
        if (idx >= 0) {
            ripple._recentRippleEvents[idx].day = day;
        } else {
            ripple._recentRippleEvents.push({ id: eventId, day });
        }
        // 只保留最近 20 条记录，避免无限增长
        if (ripple._recentRippleEvents.length > 20) {
            ripple._recentRippleEvents.shift();
        }
    },

    /**
     * 根据事件 tags 自动推导涟漪影响
     * 减少策划手动标注 rippleEffects 的负担
     */
    _autoInferRippleFromTags: function(ripple, event, choice, gameState) {
        const tags = event.tags || [];
        const fx   = choice.effects || {};

        // 玩乐类事件：根据 power 减少量推断风评
        if (tags.includes('leisure') && !choice.rippleEffects) {
            const powerDrop = fx.power || 0;
            if (powerDrop < -4) {
                this._applyRippleDelta(ripple, { leisureDisrepute: 0.5 });
            }
        }

        // 军事类事件：treasury 大量减少 → 补给稳定度微降
        if (tags.includes('military') && fx.treasury < -8) {
            this._applyRippleDelta(ripple, { supplyStability: -0.5 });
        }

        // 赈灾/民生类：publicSupport 自动微增
        if ((tags.includes('relief') || fx.popularity > 10)) {
            this._applyRippleDelta(ripple, { publicSupport: 0.3 });
        }
    },

    /**
     * 生成当日隐性风向提示文本（供 StageEvaluationModule / UI 使用）
     * 返回 string[]，最多 2 条，措辞模糊不说透数值
     */
    _generateDailyHints: function(ripple) {
        const hints = [];

        if (ripple.foreignInsultCount >= 3 && ripple.borderTension >= 3) {
            hints.push('外使回程后礼部少有音信，边关消息也不甚详实。');
        }
        if (ripple.intelFlow <= 4) {
            hints.push('近日奏报似乎比往日少了些，朝中各部行事愈发谨慎。');
        }
        if (ripple.powerUsurpRisk >= 5) {
            hints.push('几位大臣退朝时互相交换了眼色，言语间颇有几分意味。');
        }
        if (ripple.warRisk >= 6) {
            hints.push('边疆急报络绎不绝，兵部官员今日神色明显凝重许多。');
        }
        if (ripple.bureaucraticAutonomy >= 6) {
            hints.push('内阁处事日益熟络，不少事务已在呈报前便已着手安排。');
        }
        if (ripple.leisureDisrepute >= 6) {
            hints.push('御史台近日多有动静，似在整理什么奏折，内容尚不得知。');
        }

        // 最多返回 2 条，随机挑选（避免刷屏）
        if (hints.length <= 2) return hints;
        const idx = Math.floor(Math.random() * (hints.length - 1));
        return [hints[idx], hints[idx + 1]];
    },

    /**
     * 公开接口：供 StageEvaluationModule / UI 调用，获取当前涟漪快照
     * 返回简化后的状态对象（不含元数据）
     */
    getRippleSnapshot: function(gameState) {
        const ripple = this._getRipple(gameState);
        const snap   = {};
        Object.keys(this.RIPPLE_BOUNDS).forEach(key => {
            snap[key] = ripple[key] !== undefined ? ripple[key] : 0;
        });
        snap._pendingHints = ripple._pendingHints || [];
        return snap;
    },

    /**
     * 公开接口：供 Module 3 事件定义使用
     * 快速构造 rippleEffects 对象（语义化帮助函数）
     *
     * 用法：
     *   WorldRippleModule.fx.foreign({ insult: 1, tension: 1 })
     *   WorldRippleModule.fx.corrupt({ fear: 2, intel: -1 })
     */
    fx: {
        foreign: function({ etiquette = 0, insult = 0, tension = 0, war = 0 } = {}) {
            return {
                foreignEtiquetteScore: etiquette,
                foreignInsultCount:    insult,
                borderTension:         tension,
                warRisk:               war,
            };
        },
        corrupt: function({ pressure = 0, fear = 0, intel = 0, split = 0, loyalist = 0, usurp = 0 } = {}) {
            return {
                antiCorruptionPressure: pressure,
                officialFear:           fear,
                intelFlow:              intel,
                courtTrustSplit:        split,
                loyalistAudienceChance: loyalist,
                powerUsurpRisk:         usurp,
            };
        },
        council: function({ delegation = 0, autonomy = 0 } = {}) {
            return {
                councilDelegationCount: delegation,
                bureaucraticAutonomy:   autonomy,
            };
        },
        leisure: function({ disrepute = 0, intel = 0 } = {}) {
            return {
                leisureDisrepute:  disrepute,
                leisureIntelBonus: intel,
            };
        },
        war: function({ mobilization = 0, supply = 0, support = 0 } = {}) {
            return {
                warMobilizationEfficiency: mobilization,
                supplyStability:           supply,
                publicSupport:             support,
            };
        },
    },

    cleanup: function() {
        console.log('WorldRippleModule cleaned up');
    }
};

// ========== 导出 ==========

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { WorldRippleModule };
}
