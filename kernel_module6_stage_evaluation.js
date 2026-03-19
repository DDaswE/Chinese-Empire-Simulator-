// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块6: Stage Evaluation Module - 阶段评价系统
// V2.3.4
//
// 职责：
//   1. 每日简报（Daily Brief）
//      在 onDailySettlement hook 后，汇总当天政务、龙体、
//      风向三层内容，通过 eventBus 发出 'showDailyBrief' 事件。
//
//   2. 阶段性评价（Stage Evaluation）
//      每 STAGE_INTERVAL 天（默认7天）在 onDayStart 触发一次，
//      横向汇总：朝政评分、龙体总评、外交风向、朝堂生态、
//      涟漪摘要，通过 eventBus 发出 'showStageEvaluation' 事件。
//
//   3. 选择结果"风向暗示"追加
//      在 afterChoiceResolve 中，根据涟漪状态向 choiceResolved
//      的 payload 里追加 rippleHint 字段，供 UI 在结果卡尾部
//      以浅色小字展示。
//
// 核心原则：
//   - 本模块只读数据、生成文案、发出 eventBus 事件
//   - 不直接修改 gameState 任何字段
//   - 不负责 UI 渲染（UI 订阅事件后自行渲染）
//   - 所有文案走"模糊风向"风格，不直接暴露数值
//
// EventBus 输出事件：
//   showDailyBrief       { day, sections: [{title, lines[], style}], continueLabel }
//   showStageEvaluation  { day, stage, sections: [...], continueLabel }
//
// 依赖：
//   Module 0 - EngineConfig（PERIODS / CHAPTERS / THRESHOLDS）
//   Module 5 - WorldRippleModule.getRippleSnapshot()（可选，软依赖）
// ==========================================

'use strict';

const StageEvaluationModule = {
    id: 'stageEvaluation',
    name: 'Stage Evaluation Module',
    version: '2.3.4',
    dependencies: [],          // 软依赖 worldRipple，不强依赖

    priority: 400,             // 最后执行，读取所有模块结果后再汇总
    phase: 'post',

    // 阶段评价触发间隔（天）
    STAGE_INTERVAL: 7,

    // ──────────────────────────────────────────────
    // 初始化
    // ──────────────────────────────────────────────

    init: function(kernel) {
        this.kernel = kernel;
        console.log('✓ StageEvaluationModule initialized');
        return { success: true };
    },

    // ──────────────────────────────────────────────
    // 私有数据（存入 moduleData）
    // ──────────────────────────────────────────────

    _getData: function(gameState) {
        if (!gameState.moduleData) gameState.moduleData = {};
        if (!gameState.moduleData.stageEval) {
            gameState.moduleData.stageEval = {
                lastStageDay:      0,    // 上次阶段评价的天数
                lastBriefDay:      0,    // 上次每日简报的天数
                stageCount:        0,    // 已经生成的阶段评价次数
                // 当天行为快照（由 afterChoiceResolve 累积，onDailySettlement 消费后清零）
                todayWorkChoices:   0,
                todayLeisureChoices:0,
                todayEvents:        [],  // [{ eventId, tag, effectSum }]
            };
        }
        return gameState.moduleData.stageEval;
    },

    // ──────────────────────────────────────────────
    // Hooks
    // ──────────────────────────────────────────────

    hooks: {

        /**
         * onDayStart
         * 检查是否到达阶段评价周期；若是，生成阶段评价并发出事件。
         * 注意：阶段评价在新一天开始时触发（昨天结束后），
         * 让玩家在进入新阶段前先读完评价再继续。
         */
        onDayStart: function(gameState, context) {
            const data   = this._getData(gameState);
            const kernel = context.kernel || this.kernel;

            // 第1天不触发（没有历史数据）
            if (gameState.day <= 1) return {};

            // 阶段评价：每 STAGE_INTERVAL 天
            const sinceLastStage = gameState.day - data.lastStageDay;
            if (sinceLastStage >= this.STAGE_INTERVAL) {
                const payload = this._buildStageEvaluation(gameState, kernel);
                data.lastStageDay = gameState.day;
                data.stageCount++;

                console.log(`[StageEval] Emitting showStageEvaluation at Day ${gameState.day}`);
                if (kernel && kernel.eventBus) {
                    kernel.eventBus.emit('showStageEvaluation', payload);
                }
            }

            return {};
        },

        /**
         * afterChoiceResolve
         * 1. 记录当天的事件/选择行为（供简报使用）
         * 2. 根据涟漪快照，向本次 choiceResolved payload 追加 rippleHint
         *    （通过 kernel._lastChoicePayload 软注入，UI 渲染时读取）
         */
        afterChoiceResolve: function(gameState, event, choice, results, context) {
            const data   = this._getData(gameState);
            const kernel = context.kernel || this.kernel;

            // 累积当日行为
            const tags = event.tags || [];
            if (tags.includes('work') || tags.includes('court')) data.todayWorkChoices++;
            if (tags.includes('leisure'))                         data.todayLeisureChoices++;

            const effectSum = Object.values(choice.effects || {}).reduce((a, b) => a + b, 0);
            data.todayEvents.push({
                eventId:   event.id,
                title:     event.title,
                tags,
                effectSum,
            });

            // 生成 rippleHint 并追加到 kernel._pendingRippleHint（UI 在 choiceResolved 后读取）
            const hint = this._buildRippleHint(gameState, event, choice);
            if (hint && kernel) {
                kernel._pendingRippleHint = hint;
            }

            return { additionalEffects: {} };
        },

        /**
         * onDailySettlement
         * 生成每日简报并通过 eventBus 发出 'showDailyBrief'。
         * 消费完当天行为快照后清零。
         */
        onDailySettlement: function(gameState, context) {
            const data   = this._getData(gameState);
            const kernel = context.kernel || this.kernel;

            // 防重复
            if (data.lastBriefDay === gameState.day) return { messages: [] };

            const payload = this._buildDailyBrief(gameState, data, kernel);
            data.lastBriefDay = gameState.day;

            // 清零当日快照
            data.todayWorkChoices    = 0;
            data.todayLeisureChoices = 0;
            data.todayEvents         = [];

            console.log(`[StageEval] Emitting showDailyBrief at Day ${gameState.day}`);
            if (kernel && kernel.eventBus) {
                kernel.eventBus.emit('showDailyBrief', payload);
            }

            // 不产生额外的 messages（避免与现有 dailySettlement Modal 重叠）
            return { messages: [] };
        },
    },

    // ──────────────────────────────────────────────
    // 每日简报构建
    // ──────────────────────────────────────────────

    /**
     * _buildDailyBrief
     * 生成三节结构：
     *   A. 今日政务（即时）
     *   B. 龙体与作息（状态）
     *   C. 风向（长期趋势暗示，来自涟漪）
     *
     * @returns DailyBriefPayload
     * {
     *   day: number,
     *   title: string,
     *   sections: [{ title, lines: string[], style: 'normal'|'good'|'warning'|'danger' }],
     *   continueLabel: '继续'
     * }
     */
    _buildDailyBrief: function(gameState, todayData, kernel) {
        const s       = gameState;
        const status  = s.statusEffects  || {};
        const btrack  = s.behaviorTracking || {};
        const ripple  = this._getRippleSnapshot(gameState, kernel);
        const chapter = this._getChapterName(s.day);

        const sections = [];

        // ── A. 今日政务 ─────────────────────────────────

        const politicsLines = [];
        const work    = todayData.todayWorkChoices;
        const leisure = todayData.todayLeisureChoices;

        if (work > 0 && leisure === 0) {
            politicsLines.push(`今日专注政务，共处理${work}项要务，朝野稳健。`);
        } else if (work === 0 && leisure > 0) {
            politicsLines.push(`今日未理政务，以游乐为主，朝臣各自散去。`);
        } else if (work > 0 && leisure > 0) {
            politicsLines.push(`今日政务与游乐兼顾，处理要务${work}项，间有余暇。`);
        } else {
            politicsLines.push(`今日事务平淡，无重大决策。`);
        }

        // 国库/军力趋势
        if (s.treasury < 20) {
            politicsLines.push(`国库已见底，户部官员面露忧色。`);
        } else if (s.treasury > 75) {
            politicsLines.push(`国库充盈，财政尚在可控范围。`);
        }

        if (s.military < 20) {
            politicsLines.push(`边军士气低落，兵部数度请示补给。`);
        }

        const politicsStyle = (s.power < 25 || s.popularity < 25) ? 'warning' : 'normal';
        sections.push({ title: '今日朝务', lines: politicsLines, style: politicsStyle });

        // ── B. 龙体与作息 ─────────────────────────────────

        const bodyLines  = [];
        let   bodyStyle  = 'normal';

        // 寿命状态
        if (s.health >= 80) {
            bodyLines.push(`龙体康健，精神饱满。`);
            bodyStyle = 'good';
        } else if (s.health >= 50) {
            bodyLines.push(`龙体尚可，略有疲倦。`);
        } else if (s.health >= 30) {
            bodyLines.push(`龙体已有损耗，太医建议注意休息。`);
            bodyStyle = 'warning';
        } else {
            bodyLines.push(`龙体欠安，需尽快调理，切勿再度操劳。`);
            bodyStyle = 'danger';
        }

        // 状态效果
        const activeStatuses = [];
        if (status.fever   > 0) activeStatuses.push(`发热Lv${status.fever}`);
        if (status.cold    > 0) activeStatuses.push(`风寒Lv${status.cold}`);
        if (status.weakness> 0) activeStatuses.push(`虚弱Lv${status.weakness}`);
        if (status.overworked>0) activeStatuses.push(`过劳Lv${status.overworked}`);
        if (status.exhausted)    activeStatuses.push(`精疲力竭`);
        if (status.energetic)    activeStatuses.push(`精力充沛`);
        if (status.wellRested)   activeStatuses.push(`休息充分`);

        if (activeStatuses.length > 0) {
            bodyLines.push(`当前状态：${activeStatuses.join('、')}。`);
        }

        // 作息
        const nightChoice = btrack.lastNightChoice;
        const sleepStreak = btrack.sleepStreak || 0;
        if (nightChoice === 'sleep') {
            bodyLines.push(sleepStreak >= 3
                ? `已连续${sleepStreak}日早睡，精气有所蓄积。`
                : `昨夜安寝，精力有所恢复。`
            );
        } else if (nightChoice === 'concubine') {
            const streak = btrack.nightStreak || 0;
            bodyLines.push(streak >= 3
                ? `已连续${streak}夜侍寝，太医提醒注意龙体。`
                : `昨夜侍寝，稍有耗损。`
            );
        } else if (nightChoice === 'doctor') {
            bodyLines.push(`昨夜召见太医，龙体已得调理。`);
        }

        sections.push({ title: '龙体与作息', lines: bodyLines, style: bodyStyle });

        // ── C. 风向（涟漪暗示）──────────────────────────────

        const hintLines  = [];
        const hintStyle  = 'hint'; // UI 用较浅颜色渲染

        // 取 Module 5 当日生成的 _pendingHints
        const pendingHints = ripple._pendingHints || [];
        if (pendingHints.length > 0) {
            pendingHints.forEach(h => hintLines.push(h));
        } else {
            // 兜底：根据当前涟漪值生成一条
            const fallback = this._getFallbackHint(ripple, s);
            if (fallback) hintLines.push(fallback);
        }

        if (hintLines.length === 0) {
            hintLines.push(`今日天下平静，无异常风向。`);
        }

        sections.push({ title: '风向', lines: hintLines, style: hintStyle });

        return {
            day:           s.day,
            chapter,
            title:         `第${s.day}日简报`,
            sections,
            continueLabel: '继续治国',
        };
    },

    // ──────────────────────────────────────────────
    // 阶段评价构建
    // ──────────────────────────────────────────────

    /**
     * _buildStageEvaluation
     * 生成五节横向评价：
     *   A. 朝政总评
     *   B. 龙体总评
     *   C. 外交风向
     *   D. 朝堂生态
     *   E. 涟漪摘要（长期暗示）
     *
     * @returns StageEvalPayload
     * {
     *   day: number,
     *   stage: number,
     *   title: string,
     *   chapter: string,
     *   sections: [{ title, lines[], style, grade: 'S'|'A'|'B'|'C'|'D' }],
     *   summary: string,        // 一句话总评
     *   continueLabel: string
     * }
     */
    _buildStageEvaluation: function(gameState, kernel) {
        const s       = gameState;
        const status  = s.statusEffects || {};
        const ripple  = this._getRippleSnapshot(gameState, kernel);
        const data    = this._getData(s);
        const chapter = this._getChapterName(s.day);
        const stage   = data.stageCount + 1;

        const sections = [];

        // ── A. 朝政总评 ──────────────────────────────────

        const politicsGrade = this._gradePolitics(s);
        sections.push({
            title: '朝政总评',
            grade: politicsGrade.grade,
            lines: politicsGrade.lines,
            style: politicsGrade.style,
        });

        // ── B. 龙体总评 ──────────────────────────────────

        const healthGrade = this._gradeHealth(s, status);
        sections.push({
            title: '龙体总评',
            grade: healthGrade.grade,
            lines: healthGrade.lines,
            style: healthGrade.style,
        });

        // ── C. 外交风向 ──────────────────────────────────

        const foreignGrade = this._gradeForeign(ripple);
        sections.push({
            title: '外交风向',
            grade: foreignGrade.grade,
            lines: foreignGrade.lines,
            style: foreignGrade.style,
        });

        // ── D. 朝堂生态 ──────────────────────────────────

        const courtGrade = this._gradeCourt(s, ripple);
        sections.push({
            title: '朝堂生态',
            grade: courtGrade.grade,
            lines: courtGrade.lines,
            style: courtGrade.style,
        });

        // ── E. 涟漪摘要（不说透数值，只说走向）────────────

        const rippleLines = this._buildRippleSummary(ripple, s);
        sections.push({
            title: '天下走势',
            grade: null,
            lines: rippleLines,
            style: 'hint',
        });

        // ── 一句话总评 ────────────────────────────────────

        const summary = this._buildOneLinerSummary(s, ripple, politicsGrade.grade, healthGrade.grade);

        return {
            day:           s.day,
            stage,
            chapter,
            title:         `第${stage}阶段评价`,
            subtitle:      `登基第${s.day}日 · ${chapter}`,
            sections,
            summary,
            continueLabel: '继续治国',
        };
    },

    // ──────────────────────────────────────────────
    // 评分子方法
    // ──────────────────────────────────────────────

    /**
     * 朝政评分（基于 power / popularity / treasury / military）
     */
    _gradePolitics: function(s) {
        const score = (s.power + s.popularity + s.treasury + s.military) / 4;
        const lines = [];

        // 民心评语
        if (s.popularity >= 70) lines.push(`民心归附，百姓对朝廷颇有信任。`);
        else if (s.popularity >= 45) lines.push(`民心尚稳，但仍有改善空间。`);
        else if (s.popularity >= 25) lines.push(`民心渐失，朝野上下怨声不少。`);
        else lines.push(`民心几近崩溃，亟需拨乱反正。`);

        // 国库评语
        if (s.treasury >= 70) lines.push(`国库充盈，财政运转良好。`);
        else if (s.treasury >= 40) lines.push(`财政尚可维持，但需谨慎开支。`);
        else if (s.treasury >= 20) lines.push(`国库日渐空虚，户部已频繁请示。`);
        else lines.push(`国库见底，财政面临严峻压力。`);

        // 军力评语
        if (s.military >= 65) lines.push(`边军士气高昂，防务井然有序。`);
        else if (s.military >= 35) lines.push(`军力中规中矩，不算精锐但尚堪一用。`);
        else lines.push(`军力疲弱，边防存在明显缺口。`);

        const grade = score >= 70 ? 'S' : score >= 55 ? 'A' : score >= 40 ? 'B' : score >= 25 ? 'C' : 'D';
        const style = grade === 'S' || grade === 'A' ? 'good' : grade === 'B' ? 'normal' : grade === 'C' ? 'warning' : 'danger';
        return { grade, lines, style };
    },

    /**
     * 龙体评分
     */
    _gradeHealth: function(s, status) {
        const lines = [];

        // 基础寿命
        if (s.health >= 80) lines.push(`龙体健硕，近来作息规律，气色甚佳。`);
        else if (s.health >= 60) lines.push(`龙体尚可，偶有疲倦，需适时调养。`);
        else if (s.health >= 40) lines.push(`龙体有所损耗，太医多次提醒休养。`);
        else if (s.health >= 20) lines.push(`龙体堪忧，已有明显衰弱迹象。`);
        else lines.push(`龙体垂危，若不立即静养，恐有不测。`);

        // 疾病状态
        const hasIllness = (status.fever > 0) || (status.cold > 0) || (status.weakness > 0);
        if (hasIllness) {
            const ill = [];
            if (status.fever   > 0) ill.push(`发热Lv${status.fever}`);
            if (status.cold    > 0) ill.push(`风寒Lv${status.cold}`);
            if (status.weakness> 0) ill.push(`虚弱Lv${status.weakness}`);
            lines.push(`仍有病症未愈：${ill.join('、')}，宜速召太医。`);
        }

        // 过劳
        if (status.exhausted) {
            lines.push(`龙体精疲力竭，此为最高危状态，须立即安寝静养。`);
        } else if ((status.overworked || 0) >= 2) {
            lines.push(`过劳已积累至Lv${status.overworked}，若不及时休息，恐成大患。`);
        }

        // 正面状态
        if (status.energetic)  lines.push(`近日精力充沛，正是大有作为之时。`);
        if (status.wellRested) lines.push(`休息充分，神清气爽，朝政处理效率颇高。`);

        const grade = s.health >= 70 && !hasIllness ? 'S'
            : s.health >= 50 && !status.exhausted ? 'A'
            : s.health >= 35 ? 'B'
            : s.health >= 20 ? 'C' : 'D';
        const style = grade === 'S' || grade === 'A' ? 'good'
            : grade === 'B' ? 'normal'
            : grade === 'C' ? 'warning' : 'danger';
        return { grade, lines, style };
    },

    /**
     * 外交风向（基于 rippleVars）
     */
    _gradeForeign: function(ripple) {
        const lines = [];
        const tension = ripple.borderTension || 0;
        const war     = ripple.warRisk       || 0;
        const etiq    = ripple.foreignEtiquetteScore || 0;

        if (etiq >= 5) {
            lines.push(`外邦使节往来频繁，礼遇有加，邦交气氛融洽。`);
        } else if (etiq >= 1) {
            lines.push(`对外礼仪尚属得体，邦交关系平稳。`);
        } else if (etiq >= -3) {
            lines.push(`外邦对朝廷的观感有所冷淡，礼部数度提醒。`);
        } else {
            lines.push(`外邦礼仪已严重亏欠，使节措辞明显生硬，边境风声渐紧。`);
        }

        if (tension >= 7) {
            lines.push(`边境摩擦频繁，守将日夜警戒，局势岌岌可危。`);
        } else if (tension >= 4) {
            lines.push(`边境偶有骚扰，暂时未酿成大事，但不可掉以轻心。`);
        } else {
            lines.push(`边境目前平静，暂无异常军情。`);
        }

        if (war >= 7) {
            lines.push(`⚠️ 战争风险极高，若不立即应对，恐已无回旋余地。`);
        } else if (war >= 4) {
            lines.push(`战争风险正在积累，需密切关注边关动向。`);
        }

        const grade = war >= 7 ? 'D' : war >= 4 ? 'C' : tension >= 6 ? 'C' : etiq >= 3 ? 'A' : 'B';
        const style = grade === 'A' ? 'good' : grade === 'B' ? 'normal' : grade === 'C' ? 'warning' : 'danger';
        return { grade, lines, style };
    },

    /**
     * 朝堂生态（基于 rippleVars 的信息流/架空/腐败线）
     */
    _gradeCourt: function(s, ripple) {
        const lines      = [];
        const intel      = ripple.intelFlow              || 0;
        const fear       = ripple.officialFear            || 0;
        const usurp      = ripple.powerUsurpRisk          || 0;
        const autonomy   = ripple.bureaucraticAutonomy    || 0;
        const split      = ripple.courtTrustSplit         || 0;

        // 信息流
        if (intel >= 7) {
            lines.push(`奏报通畅，朝中消息流转正常，政令传达无碍。`);
        } else if (intel >= 4) {
            lines.push(`奏报偶有迟滞，部分官员处事趋于保守。`);
        } else {
            lines.push(`奏报明显减少，朝中信息流通已受阻，局势掌握存在盲区。`);
        }

        // 架空风险
        if (usurp >= 7) {
            lines.push(`⚠️ 架空皇权的风险已相当显著，须立即采取措施重申皇威。`);
        } else if (usurp >= 4) {
            lines.push(`朝中有几位大臣行事日益自主，隐有越权之嫌。`);
        }

        // 内阁自治
        if (autonomy >= 7) {
            lines.push(`内阁运转愈发独立，已有多项事务未经请示便着手处置。`);
        } else if (autonomy >= 4) {
            lines.push(`内阁效率尚可，但对皇权的依赖有所下降。`);
        }

        // 官员恐惧
        if (fear >= 7) {
            lines.push(`反腐高压之下，百官噤若寒蝉，但奏报意愿也大幅下降。`);
        } else if (fear >= 4) {
            lines.push(`官场气氛略显紧张，部分臣子言行趋于谨慎。`);
        }

        // 信任分裂
        if (split >= 6) {
            lines.push(`朝堂内部已出现明显分歧，党争苗头不可忽视。`);
        }

        const grade = (usurp >= 7 || autonomy >= 7) ? 'D'
            : (usurp >= 4 || intel <= 3) ? 'C'
            : (fear >= 5 || split >= 4)  ? 'B'
            : intel >= 7 ? 'A' : 'B';
        const style = grade === 'A' ? 'good' : grade === 'B' ? 'normal' : grade === 'C' ? 'warning' : 'danger';
        return { grade, lines, style };
    },

    // ──────────────────────────────────────────────
    // 涟漪摘要（天下走势）
    // ──────────────────────────────────────────────

    /**
     * _buildRippleSummary
     * 不说透数值，用风格化语言描述长期走向
     */
    _buildRippleSummary: function(ripple, s) {
        const lines = [];

        // 外交走向
        const insult  = ripple.foreignInsultCount || 0;
        const war     = ripple.warRisk            || 0;
        if (insult >= 4 && war >= 3) {
            lines.push(`外邦轻慢已久，边关局势持续升温，若无转机，风波恐将难以避免。`);
        } else if (insult >= 2) {
            lines.push(`外使往来间礼数有所亏欠，外邦观感渐趋冷淡，后续值得留意。`);
        }

        // 信息流走向
        const intel = ripple.intelFlow || 0;
        if (intel <= 3) {
            lines.push(`朝中奏报愈发稀少，真实局势的全貌未必已呈于御案之上。`);
        } else if (intel >= 8) {
            lines.push(`政令畅通，消息流转正常，当前朝政处于较为透明的状态。`);
        }

        // 内阁/架空走向
        const usurp    = ripple.powerUsurpRisk      || 0;
        const autonomy = ripple.bureaucraticAutonomy || 0;
        if (usurp >= 5 || autonomy >= 6) {
            lines.push(`内阁自主性持续增强，皇权的实际影响范围已悄然收窄。`);
        }

        // 补给/民生走向
        const supply  = ripple.supplyStability          || 5;
        const support = ripple.publicSupport            || 5;
        if (supply <= 3) {
            lines.push(`后方补给稳定性下降，若遭遇战事或灾荒，应对能力将大打折扣。`);
        }
        if (support >= 7) {
            lines.push(`民意基础较为扎实，若遇突发局势，民间动员能力相对可期。`);
        } else if (support <= 2) {
            lines.push(`民意基础薄弱，若再有大事，恐难获得民间的支持与配合。`);
        }

        // 玩乐风评走向
        const disrepute = ripple.leisureDisrepute || 0;
        if (disrepute >= 6) {
            lines.push(`玩乐风评积累已久，坊间议论未息，朝中也有风言风语流传。`);
        }

        // 兜底
        if (lines.length === 0) {
            lines.push(`天下目前尚称平稳，无明显异常走向，可继续按既定方略推进。`);
        }

        return lines;
    },

    // ──────────────────────────────────────────────
    // 选择结果风向暗示
    // ──────────────────────────────────────────────

    /**
     * _buildRippleHint
     * 在每次选择后生成一条可选的"风向暗示"小字文案
     * 措辞模糊，不直接说数值，体现"世界在记账"的感觉
     * 若无需暗示则返回 null
     */
    _buildRippleHint: function(gameState, event, choice) {
        const ripple = this._getRippleSnapshot(gameState, this.kernel);
        const tags   = event.tags || [];
        const fx     = choice.rippleEffects || {};

        // 外交类
        if (tags.includes('foreign') || tags.includes('diplomatic')) {
            if ((fx.foreignInsultCount || 0) > 0) {
                return this._pickHint([
                    '外使席间少言，礼部官员互相递了眼色。',
                    '外使虽未发作，但神情冷了几分。',
                    '礼部小吏低头退下，嘴角微微一动。',
                ]);
            }
            if ((fx.foreignEtiquetteScore || 0) > 0) {
                return this._pickHint([
                    '外使面色稍霁，拱手之时礼数多了几分。',
                    '礼部官员相视点头，邦交气氛略有回暖。',
                ]);
            }
        }

        // 军事类
        if (tags.includes('military')) {
            if ((fx.borderTension || 0) > 0 || (fx.warRisk || 0) > 0) {
                return this._pickHint([
                    '边将接令后，快马传书，边关烽火台今夜格外警觉。',
                    '兵部官员步出殿外，低声交谈着什么。',
                ]);
            }
        }

        // 反腐高压类
        if (tags.includes('court') && (choice.hiddenEffects || {}).courtCorruption !== undefined) {
            const press = (choice.hiddenEffects || {}).courtCorruption || 0;
            if (press < 0) {
                return this._pickHint([
                    '此举虽利当前，恐令奏报之风转谨。',
                    '百官屏息，此后上报之事或更加谨慎斟酌。',
                    '朝堂一时肃静，但沉默未必代表信任。',
                ]);
            }
        }

        // 玩乐类（大幅减 power）
        if (tags.includes('leisure') && (choice.effects || {}).power < -4) {
            return this._pickHint([
                '几位御史退朝后停驻原地，低声商议了片刻。',
                '只是此举或已在朝中留下一点风声。',
                '内阁一名主事官员若有所思地望了一眼御座方向。',
            ]);
        }

        // 信息流相关（treasury 大减、work 类选择时 intelFlow 低）
        if (tags.includes('work') && (ripple.intelFlow || 10) <= 4) {
            return this._pickHint([
                '奏折批复后，陈于一旁的几份请示至今未见动静。',
                '当日送出的政令，回复的速度似乎比以前慢了不少。',
            ]);
        }

        return null; // 不需要暗示
    },

    // ──────────────────────────────────────────────
    // 一句话总评
    // ──────────────────────────────────────────────

    _buildOneLinerSummary: function(s, ripple, politicsGrade, healthGrade) {
        const war    = ripple.warRisk          || 0;
        const usurp  = ripple.powerUsurpRisk   || 0;
        const intel  = ripple.intelFlow        || 5;

        // 危机优先
        if (s.health < 20)   return `龙体垂危，天下忧患，当以保命为先。`;
        if (war >= 7)        return `边患如火，战事一触即发，此刻是最严峻的考验。`;
        if (usurp >= 8)      return `皇权岌岌可危，内阁阴影笼罩，需当机立断。`;
        if (s.popularity < 15) return `民心近乎崩溃，江山动荡之机已悄然临近。`;

        // 综合评价
        if (politicsGrade === 'S' && healthGrade === 'S') return `朝政清明，龙体康健，一代明君之象初现。`;
        if (politicsGrade === 'S' || politicsGrade === 'A') {
            return intel <= 3
                ? `朝政尚佳，然消息流通受阻，或有未察之患。`
                : `朝政稳健，诸事推进有序，当下形势尚在掌控之中。`;
        }
        if (politicsGrade === 'C' || politicsGrade === 'D') return `朝局积压已久，若不调整策略，前景不容乐观。`;

        return `局势尚在可控范围，但仍有多处值得关注，需继续审慎治理。`;
    },

    // ──────────────────────────────────────────────
    // 工具方法
    // ──────────────────────────────────────────────

    /**
     * 获取涟漪快照（软依赖 Module 5）
     */
    _getRippleSnapshot: function(gameState, kernel) {
        // 优先通过 kernel 拿 WorldRippleModule 实例
        if (kernel && kernel.modules) {
            const wm = kernel.modules.get('worldRipple');
            if (wm && typeof wm.getRippleSnapshot === 'function') {
                return wm.getRippleSnapshot(gameState);
            }
        }
        // 降级：直接读 moduleData
        return (gameState.moduleData && gameState.moduleData.worldRipple) || {};
    },

    _getChapterName: function(day) {
        for (const [, chapter] of Object.entries(EngineConfig.CHAPTERS)) {
            if (day >= chapter.start && day <= chapter.end) return chapter.name;
        }
        return EngineConfig.CHAPTERS.late.name;
    },

    /**
     * 从候选文案中随机挑一条（保持新鲜感）
     */
    _pickHint: function(candidates) {
        return candidates[Math.floor(Math.random() * candidates.length)];
    },

    // ──────────────────────────────────────────────
    // 公开接口
    // ──────────────────────────────────────────────

    /**
     * 供 UI 在 choiceResolved 回调后读取并清空 rippleHint
     * 调用方式：StageEvaluationModule.consumeRippleHint(kernel)
     */
    consumeRippleHint: function(kernel) {
        if (!kernel) return null;
        const hint = kernel._pendingRippleHint || null;
        kernel._pendingRippleHint = null;
        return hint;
    },

    /**
     * 强制触发一次阶段评价（调试/手动触发用）
     */
    forceStageEvaluation: function(gameState, kernel) {
        const payload = this._buildStageEvaluation(gameState, kernel);
        if (kernel && kernel.eventBus) {
            kernel.eventBus.emit('showStageEvaluation', payload);
        }
        return payload;
    },

    /**
     * 强制触发一次每日简报（调试/手动触发用）
     */
    forceDailyBrief: function(gameState, kernel) {
        const data    = this._getData(gameState);
        const payload = this._buildDailyBrief(gameState, data, kernel);
        if (kernel && kernel.eventBus) {
            kernel.eventBus.emit('showDailyBrief', payload);
        }
        return payload;
    },

    cleanup: function() {
        console.log('StageEvaluationModule cleaned up');
    }
};

// ========== 导出 ==========

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StageEvaluationModule };
}
