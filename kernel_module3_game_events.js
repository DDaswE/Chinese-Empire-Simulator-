// ==========================================
// 皇帝模拟器 Kernel引擎
// 模块3: 游戏事件库 - Content Pack
// V2.3.4
//
// V2.3.3 改动（已完成）:
//   [NEW] 新增8条晨起 regular 事件
//   [FIX] 所有选项补全 subtext
//
// V2.3.4 改动:
//   [REWORK] 玩乐事件代价重构（6条）
//            减少直接 health-，改为权力/信息流/状态/风评代价
//            部分玩乐路线增加正向收益（降过劳/触发情报/提升关系）
//   [REWORK] work_envoy_visit → 外邦使节重构
//            三路选择补全 rippleEffects（对接 Module 5 外交线）
//   [NEW]    外交礼仪涟漪起点事件（2条）
//            court_foreign_envoy_reception  外邦使节觐见（高礼仪版）
//            court_foreign_trade_negotiation 贸易谈判
//   [NEW]    反腐高压涟漪起点事件（2条）
//            court_corruption_sweep         反腐清查（高压版）
//            court_corruption_intel_reward  举报有赏
//   [KEEP]   所有原有事件 ID 不变，向下兼容
// ==========================================

const GameEventsModule = {
    id: 'gameEvents',
    name: 'Game Events Content Pack',
    version: '2.3.4',
    dependencies: [],

    priority: 300,
    phase: 'normal',

    init: function(kernel) {
        this.kernel = kernel;
        console.log('✓ GameEventsModule initialized');
        return { success: true };
    },

    defineEvents: function() {
        return [

            // ====================================================
            // ========== 晨起事件（原版） ==========
            // ====================================================

            {
                id: 'wakeup_normal',
                title: '晨起洗漱',
                description: '天色微明，乾清宫的铜漏滴答作响。掌事太监李德全端着铜盆与巾帕候在帘外，轻声唤道："陛下，卯时已至，该起身了。"殿内尚残留着昨夜燃尽的龙涎香气，窗纸上透进一线淡灰色的晨光。',
                tags: ['wakeup'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                choices: [
                    {
                        text: '简单洗漱',
                        subtext: '权力+2 | 寿命-1',
                        effects: { power: 2, health: -1 },
                        consequence: '您随意拭过面颊，便挥手示意更衣。李德全麻利地递上朝服，脚步未停已遣人去传早朝的班次。宫人们见天子如此利落，皆加快了手脚，今日的朝堂怕是比往常来得更早几分。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '仔细梳洗',
                        subtext: '国库-1 | 精神焕发',
                        effects: { treasury: -1, health: 0 },
                        consequence: '热水沁入面庞，一夜的倦意渐渐退散。李德全取来上好的合香膏脂，细细为您理好发髻。铜镜中映出天子端正的面容，精神焕然。待步出殿门时，朝阳恰好越过宫墙洒下第一缕光芒。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            // ====================================================
            // ========== 晨起事件（V2.3.3 新增，共8条）==========
            // ====================================================

            /**
             * 1. 晨起舒展
             * 类型：养生/起居入口
             * 核心策略：舒展可降过劳，晨练则更耗时但强身
             * 触发：晨起阶段，常规触发
             */
            {
                id: 'wakeup_stretching',
                title: '晨起舒展',
                description: '清晨薄雾尚未散尽，乾清宫廊下的内侍小顺子轻手轻脚地推开殿门，低声禀道："陛下，今晨凉意正好，若趁此时活络筋骨，比平日更得其益。"院中传来几声早起的鸟鸣，空气里带着露水与青苔的气息。',
                tags: ['wakeup'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 1,
                choices: [
                    {
                        text: '舒展筋骨，活络气血',
                        subtext: '寿命+2 | 轻度过劳缓解',
                        effects: { health: 2 },
                        statusEffects: { overworked: -1 },
                        consequence: '您伸展四肢，拉筋吐纳，晨风拂面带来一阵清爽。筋骨舒畅之间，昨日积压的沉闷似乎也随之散去。内侍在旁递上温水，低声道："陛下气色比昨日好了不少。"',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '直接更衣，即刻上朝',
                        subtext: '权力+2 | 无额外损耗',
                        effects: { power: 2 },
                        consequence: '您利落更衣，天光尚早便已端坐御案之前。内阁辅臣入殿请安时，见天子已在批阅，皆面露敬意，俯身行礼更添几分恭谨。今日的朝会，群臣的议事效率似乎也高了些许。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '晨练片刻，操演拳脚',
                        subtext: '军力+3 | 寿命微增 | 消耗时辰',
                        effects: { military: 3, health: 1, power: -2 },
                        consequence: '一番拳脚操演，汗透薄衫，晨风一吹倍觉通畅。精气神充沛，步伐矫健，只是更衣耽搁了些时辰，到得朝堂时群臣已候了片刻。有侍卫悄声感叹，天子之武姿颇有先帝遗风。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * 2. 晨茶已备
             * 类型：日常节奏 / 轻策略
             * 核心策略：浓茶提神短期收益高但透支；清茶平稳；直接不喝则节省时辰
             * 触发：晨起阶段，常规
             */
            {
                id: 'wakeup_tea_choice',
                title: '晨茶已备',
                description: '御茶房的老太监张福躬身将茶盘端至御案，两只青花盖碗一左一右：左为明前龙井清茶，右为浓酽普洱。他低眉顺目道："陛下昨夜批阅至二更，今晨备了两样茶，请陛下择一润喉。"茶烟袅袅，殿中浮动着淡淡的茶香。',
                tags: ['wakeup'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 1,
                choices: [
                    {
                        text: '饮清茶醒神，平心静气',
                        subtext: '权力+2 | 寿命平稳',
                        effects: { power: 2 },
                        consequence: '龙井入口，清冽回甘，胸中那一股昏沉之气渐渐散去。您放下茶盏，目光落在案上的奏折上，思路比方才清晰了许多。张福悄然退下，心中暗自宽慰——陛下今日想必能从容理政。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '饮浓茶提神，振作精神',
                        subtext: '权力+5 | 寿命-2 | 微增过劳风险',
                        effects: { power: 5, health: -2 },
                        statusEffects: { overworked: 0 },
                        consequence: '普洱浓酽，一饮而下，精神陡然振作，连日积压的倦意仿佛被一扫而空。只是心跳略快了些，太阳穴微微突突作响。张福暗暗记下，待晚间去同太医提一句——这浓茶虽好，终究伤了底子。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '不饮茶，直接办事',
                        subtext: '轻微效率损耗，节省时辰',
                        effects: { power: 1 },
                        consequence: '您摆了摆手，径直翻开第一道奏折。张福端着茶盘怔了一怔，随即轻手轻脚地退出殿外。两杯茶在案角慢慢变凉，而您的朱笔已在纸上落下了第一批朱批。内侍们面面相觑，不知今日天子为何如此急切。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * 3. 晨观天色
             * 类型：天气 / 民情预警入口
             * 核心策略：备灾降低后续灾情惩罚，错失预警有隐患
             * 触发：晨起阶段，可挂钩灾害事件链
             */
            {
                id: 'wakeup_window_weather',
                title: '晨观天色',
                description: '推开雕花窗棂的刹那，一股潮湿的冷风扑面而来。天穹沉沉如铅，乌云层叠直压到远处的宫墙之上。值夜的内侍低声禀道："陛下，昨夜子时京畿已落了一阵急雨，通政司晨间收到河南、山东两道急报，称连日降水，河道水位见涨。"远处隐约传来一声闷雷，殿前的石板上还泛着昨夜的水光。',
                tags: ['wakeup', 'weather'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 3,
                choices: [
                    {
                        text: '关注民生，令各地备灾',
                        subtext: '民心+5 | 国库-5 | 降低后续灾情惩罚',
                        effects: { popularity: 5, treasury: -5 },
                        flagEffects: { set: ['disaster_prepared'] },
                        consequence: '圣旨以六百里加急发往沿河各省，命各道备粮储沙、加固堤坝、疏散低洼处百姓。消息传开后，沿河州县的百姓纷纷安下心来，有老者跪地叩首，说朝廷还记挂着他们。窗外的雨又密了几分，但殿中多了一份从容。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '无需大惊小怪，静观其变',
                        subtext: '无即时收益，错失预警机会',
                        effects: {},
                        consequence: '您合上窗棂，转身回到御案前，并未将此事放在心上。殿外雨声渐大，打在琉璃瓦上沙沙作响。内侍欲言又止，终究没有再提。数日之后，若真有水患传来，今日的沉默或将成为朝臣口中的遗憾。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '命司天监占候，推算吉凶',
                        subtext: '权力+3 | 国库-3',
                        effects: { power: 3, treasury: -3 },
                        consequence: '司天监监正领旨后连夜观象推算，次日呈上奏报称"天象虽有异动，然不至成灾"。您看罢稍感宽慰，命人归档。朝务照常进行，只是窗外的阴云迟迟未散，让人心底总存着一丝隐忧。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * 4. 晨读祖训
             * 类型：礼制 / 修身
             * 核心策略：静心诵读有潜在加成，但"不读直接议政"时辰最高效
             * 触发：晨起阶段，礼制/修身风格
             */
            {
                id: 'wakeup_morning_recitation',
                title: '晨读祖训',
                description: '礼部侍讲学士刘正言手捧一册烫金封皮的《皇明祖训》，恭候于殿外多时。他整了整衣冠，朗声禀道："陛下，今日为太祖圣诞之月，按先帝所定晨规，当诵读祖训以正心志、承先人遗教。"殿中安静下来，空气里似乎多了几分庄肃。',
                tags: ['wakeup', 'ritual'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 2,
                choices: [
                    {
                        text: '静心诵读，以正心志',
                        subtext: '权力+2 | 寿命微回 | 心神安定',
                        effects: { power: 2, health: 1 },
                        flagEffects: { set: ['morning_recitation_done'] },
                        consequence: '字字诵来，仿佛太祖当年训诫犹在耳畔。读至"治天下以仁义为本"一节时，您不觉停顿片刻，心中有所触动。侍讲学士见天子神色肃穆，默默退至一旁。待合上书卷，胸中自有一股安定之气，今日处事当更有分寸。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '略读即止，点到为止',
                        subtext: '权力+1 | 均衡',
                        effects: { power: 1 },
                        consequence: '您草草翻过数页，目光在"赋税""军政"几处略作停留，便对刘正言点了点头，算是完成了晨规。学士领旨退下，面上虽无异色，但步出殿门时微微叹了口气——天子虽读了，心却不在此处。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '免去晨读，先行议政',
                        subtext: '权力+4 | 礼制风评微降',
                        effects: { power: 4, popularity: -1 },
                        consequence: '您挥手道："今日事多，晨读改期。"刘正言面有难色，嘴唇翕动了两下终究没有出声，抱着祖训退出殿外。消息传至礼部，几位老臣私下摇头，说天子虽勤政，礼制上却有些疏忽了。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            /**
             * 5. 晨起军械报
             * 类型：军务线引子
             * 核心策略：细看军报提升军力且降后续军务风险，搁置提高隐患
             * 触发：晨起阶段，军务线
             */
            {
                id: 'wakeup_armory_report',
                title: '晨起军械报',
                description: '御案右角搁着一封火漆封口的兵部急报，红色封签上写着"北疆军械损耗季报"。内侍禀道："此报昨夜三更由八百里快马送入宫中，兵部尚书特嘱，请陛下亲览。"晨光透过窗纸照在那鲜红的火漆上，仿佛带着边塞的风沙气息。',
                tags: ['wakeup', 'military'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 3,
                choices: [
                    {
                        text: '仔细阅看，逐条批示',
                        subtext: '军力+4 | 权力+2 | 降低后续军务风险',
                        effects: { military: 4, power: 2, health: -1 },
                        flagEffects: { set: ['armory_checked'] },
                        consequence: '您拆开火漆，逐条细读：弓弩折损三成、火铳药引不足、铠甲锈蚀须换。朱笔在关键处圈点批注，又加了一句"着兵部即刻调拨补给，不得迟延"。兵部当日便着手执行，边将收到消息后军心稍安，直呼"圣上英明"。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '转交兵部，令其自理',
                        subtext: '权力平稳，稍有军务隐患',
                        effects: { power: 1 },
                        consequence: '军报原封转至兵部衙门，您省了一桩心事。只是兵部侍郎接过时面露踌躇——这些细节处，自行做主怕有逾越之嫌，不做主又恐贻误军机。北疆的补给能否及时到位，尚在两可之间。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '搁置不看，先行早朝',
                        subtext: '权力-2 | 军务隐患微增',
                        effects: { power: -2 },
                        consequence: '那封鲜红火漆的急报被推至案角，渐渐被其他文书掩埋。兵部左等右等不见朱批，主事官员只得自行酌情处理。北疆守将闻讯后沉默良久，军中私下传言"朝廷不甚在意此间军务"，士气不免有些低落。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            /**
             * 6. 殿前请愿
             * 类型：民情线引子
             * 核心策略：亲自过问得民心但耗时，驱散则埋下民怨隐患
             * 触发：晨起阶段，民情类
             */
            {
                id: 'wakeup_petition_queue',
                title: '殿前请愿',
                description: '天刚破晓，午门外已聚集了数十名百姓，有老有幼，衣衫褴褛却神情坚毅，跪伏在冰冷的石板上齐声高呼："请陛下为民做主！"声浪穿过宫墙传至殿内，御林军统领快步入殿禀报："陛下，午门外聚了请愿之民，声势不小，是否拦下？"晨光中，那些叩首的身影显得格外凄凉。',
                tags: ['wakeup', 'popularity'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 2,
                choices: [
                    {
                        text: '亲自走出过问，听取诉求',
                        subtext: '民心+8 | 权力-3 | 耗费时辰',
                        effects: { popularity: 8, power: -3, health: -1 },
                        consequence: '您步出殿门，百姓们见天子亲临，泣泪叩首，争相诉说冤情：有人被地方豪强侵占田产，有人家中壮丁被强征徭役一去不回。您耐心听完，当即命都察院彻查，又赐下银两安抚。消息传出宫外，京城街巷间奔走相告，皆道天子仁厚，但这一耽搁，今日的早朝已迟了大半个时辰。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '转交都察院，依程序处理',
                        subtext: '民心+3 | 权力平',
                        effects: { popularity: 3 },
                        consequence: '您命人将请愿书呈入，交由都察院按程序受理。百姓们被引至衙门登记造册，虽有些失望未见圣颜，但总算有了申诉之处。为首的老者被搀起时喃喃道："有官管就好，有官管就好。"',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '令御林军驱散，不得喧哗',
                        subtext: '权力+3 | 民心-8 | 后续民怨风险',
                        effects: { power: 3, popularity: -8 },
                        hiddenEffects: { taxPressure: 1 },
                        consequence: '御林军得令而出，长枪横列，将请愿百姓一一驱散。有老者被推倒在地，哭声回荡在宫墙之间。午门外很快恢复了清净，但茶肆酒楼间的议论却如野火蔓延——"天子不见百姓"这句话，怕是要在民间流传好一阵子了。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            /**
             * 7. 晨起内务账目
             * 类型：财政/内务管理
             * 核心策略：细查有国库收益，信任内务府则存在腐败风险
             * 触发：晨起阶段，财政/内务
             */
            {
                id: 'wakeup_palace_budget',
                title: '晨起内务账目',
                description: '内务府总管王德海捧着厚厚一叠账册，在殿门外候了两刻钟。账册封皮上墨迹犹新，写着"本月宫中用度总册"。他躬身入殿禀道："陛下，本月宫中各项开支已经核完，总册在此，请御览。"那一叠账册少说也有三指厚，光看封面便知数目不小。',
                tags: ['wakeup', 'economy'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 3,
                choices: [
                    {
                        text: '亲自细查账目，核对每项',
                        subtext: '国库+5 | 权力+3 | 腐败微降',
                        effects: { treasury: 5, power: 3, health: -1 },
                        hiddenEffects: { courtCorruption: -1 },
                        consequence: '您逐页翻阅，朱笔圈点，果然发现几处蹊跷：御膳房报了三倍的燕窝用量，织造局的绸缎数目也对不上。您将账册掷在案上，冷声道："着内务府补回差额，相关管事革职查办。"王德海额头沁出细汗，连连叩首，上下官吏为之肃然。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '信任内务府，照常用印',
                        subtext: '无即时收益 | 腐败风险微增',
                        effects: {},
                        hiddenEffects: { courtCorruption: 1 },
                        consequence: '您提笔盖上御印，将账册归还。王德海躬身接过，退出殿门时脚步轻快了许多，面上难掩一丝轻松。走廊尽头，几名内务府管事探头探脑地张望，见总管面色如常，都松了一口气——今月的账目，又这般过去了。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '削减宫中开支，厉行节俭',
                        subtext: '国库+8 | 民心微波动',
                        effects: { treasury: 8, popularity: -2 },
                        consequence: '朱笔一挥，数项宫中开销被大幅削减：每日膳食由十二品降至八品，宫灯用油减半，各宫绸缎配额也打了折扣。内务府上下愁眉不展，宫人们私下颇有怨言。然而消息传出宫外，百官竟纷纷称赞天子节俭，士林间更传为美谈。',
                        consequenceStyle: 'success'
                    }
                ]
            },

            /**
             * 8. 晨谒奉先殿
             * 类型：礼制 / 威望
             * 核心策略：隆礼强化权威但耗国库；免礼先政快速高效但礼制风评下降
             * 触发：晨起阶段，礼制与威望，较长冷却
             */
            {
                id: 'wakeup_ancestral_hall',
                title: '晨谒奉先殿',
                description: '天色尚在青灰与暖黄之间交替时，礼部尚书何敬之已率领属官恭候于奉先殿前。殿内供桌上香烛摇曳，列祖列宗的画像在烟雾中若隐若现。何尚书整衣上前，恭声奏道："陛下，今日乃先帝忌辰之月，宜谒奉先殿祭告列祖，以昭孝道、振朝纲。一应祭品已然备齐，只待圣驾。"',
                tags: ['wakeup', 'ritual'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 4,
                choices: [
                    {
                        text: '隆礼祭告，不可简省',
                        subtext: '权力+8 | 国库-5 | 礼制声望+',
                        effects: { power: 8, treasury: -5 },
                        flagEffects: { set: ['ancestral_rite_done'] },
                        consequence: '鼓乐齐鸣，香烟缭绕，您身着祭服，三跪九叩，祝文洋洋洒洒读了半柱香。文武百官肃立两侧，无人敢有丝毫懈怠。礼成之后，何尚书率众高呼"圣德巍巍"，朝野上下皆称天子孝义，这份威仪，胜过千言万语。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '常礼从简，略尽心意',
                        subtext: '权力+3 | 国库-2 | 均衡',
                        effects: { power: 3, treasury: -2 },
                        consequence: '祭仪从简，该有的跪拜祝告一应俱全，但省去了鼓乐与大排场。何尚书领着属官行完礼便退下，挑不出什么过失。您走出奉先殿时天光正好，朝务亦未延误，算是两全。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '免礼，先行议政',
                        subtext: '权力+5 | 礼制风评微降',
                        effects: { power: 5, popularity: -2 },
                        consequence: '您摆手道："今日朝政繁忙，祭告改日再议。"何尚书嘴唇动了动，终究躬身退下。您径直步入朝堂，身后几名礼部官员相顾苦笑，低声议论着"天子不重祖制"的话。这些话传到外头，怕是言官们又要上折子了。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            // ====================================================
            // ========== 朝政事件（原版，全部保留）==========
            // ====================================================

            {
                id: 'court_memorial_1',
                title: '批阅奏折',
                description: '内阁次辅陈廷敬领着两名书办，将三十余本奏折分门别类地码在御案上。红封是急务，蓝封是常务，另有几本黄绸封皮的密折单独搁在一旁。陈次辅拱手道："陛下，今日奏折较往常多了三成，其中边务、河工、吏治三类为重，请陛下裁夺。"案上烛火摇曳，窗外天色已渐暗沉。',
                tags: ['court', 'work'],
                scene: 'study',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                choices: [
                    {
                        text: '认真批阅每份',
                        subtext: '民心+5 | 权力+8 | 寿命-3',
                        effects: { popularity: 5, power: 8, health: -3 },
                        consequence: '您一本一本翻阅，朱笔不停，从午后批到掌灯时分。每一道奏折都有详细批注，边务中拣出三处紧急军情、河工里驳回了两项虚报、密折中更藏着一桩微妙的人事安排。陈次辅取回奏折时暗自叹服，只是您揉着酸痛的手腕，眉间倦色已掩不住了。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '重点批阅',
                        subtext: '权力+5 | 寿命-2',
                        effects: { power: 5, health: -2 },
                        consequence: '您挑出红封急务与密折先行批阅，余下常务交由内阁代拟。重点之处皆有圣裁，效率颇高。陈次辅领走蓝封时稍有迟疑，但见天子胸有成竹，便也释然——大政不失，细务自有臣下操持。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '草草了事',
                        subtext: '权力+2 | 民心-3 | 寿命-1',
                        effects: { power: 2, popularity: -3, health: -1 },
                        consequence: '您匆匆翻过几本，多数只写了一个"阅"字便合上。陈次辅暗暗蹙眉，取回奏折后发现数处紧要之事未获明确批示，只得自行揣摩圣意代为处置。几日后，有言官上折称"内阁专权"，根子却在今日的草草了事上。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            {
                id: 'court_tax_proposal',
                title: '增税提议',
                description: '户部尚书杨宗年面色凝重，手持一份收支总账跪奏："陛下，今岁国库收支已连续三季入不敷出，若不增税弥补，恐怕年底便要动用太仓存银。"他的声音在空旷的大殿中回荡，群臣面面相觑，有人暗自攥紧了笏板。赋税之事牵动千万百姓生计，此刻殿中的沉默比任何争论都更令人不安。',
                tags: ['court', 'work', 'economy'],
                scene: 'finance',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 7,
                choices: [
                    {
                        text: '大幅增税',
                        subtext: '国库+15 | 民心-12 | 寿命-2 | 赋税压力↑',
                        effects: { treasury: 15, popularity: -12, health: -2 },
                        hiddenEffects: { taxPressure: 3 },
                        consequence: '圣旨颁下，各省加征赋税的公文接踵而至。国库的银子很快充盈起来，杨尚书松了一口气。然而数月之后，各地奏报中"百姓困苦""逃户渐增"的字眼越来越多，茶馆里也隐隐有了不满的声音。这笔账，怕是要慢慢还了。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '轻徭薄赋',
                        subtext: '国库-5 | 民心+12 | 寿命-1 | 赋税压力↓',
                        effects: { treasury: -5, popularity: 12, health: -1 },
                        hiddenEffects: { taxPressure: -2 },
                        consequence: '您提笔写下"薄赋恤民"四字，命户部减免各省部分赋税。诏书传至地方，百姓奔走相告，集市上重新热闹起来。杨尚书虽面有忧色——国库的缺口还在——但望见天子坚毅的神情，也只好另想开源之策了。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '维持现状',
                        subtext: '国库+2 | 寿命-1',
                        effects: { treasury: 2, health: -1 },
                        consequence: '您沉吟良久，最终道："暂且维持，不必妄动。"杨尚书领旨退下，面上既无喜色也无失落——维持现状意味着问题依然悬而未决。国库虽能勉强支撑，但这根弦绷得越来越紧，早晚还要面对。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            {
                id: 'court_border_defense',
                title: '边境军报',
                description: '兵部侍郎匆匆入殿，手中的军报上沾着一路飞驰带来的尘土。他单膝跪地，急声禀道："陛下，宣大总兵八百里加急：北虏数百骑兵犯边，已连烧三座烽堠，掳走边民牛羊无数。总兵请旨，是战是和？"殿中气氛骤然紧张起来，武将们握紧了拳头，文臣们面露忧色。窗外恰好一阵北风呼啸而过，仿佛带来了边塞的杀气。',
                tags: ['court', 'work', 'military'],
                scene: 'military',
                character: 'general',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 5,
                choices: [
                    {
                        text: '派兵驱逐',
                        subtext: '军力+10 | 国库-10 | 民心+5 | 寿命-2',
                        effects: { military: 10, treasury: -10, popularity: 5, health: -2 },
                        hiddenEffects: { warWeariness: 1 },
                        consequence: '您拍案而起，下旨调遣精锐骑兵北上驱敌。三日后捷报传来：贼寇被击退百里，斩首数十级，边民欢呼雀跃。只是战后清点军需耗费甚巨，户部那边又要叫苦了。而北虏虽败，未必不会卷土重来。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '遣使交涉',
                        subtext: '军力-3 | 国库-5 | 民心-2 | 寿命-1',
                        effects: { military: -3, treasury: -5, popularity: -2, health: -1 },
                        consequence: '您命礼部遣使北上，携带绢帛茶叶，以求和议。使者出发后，边将上书直言"示弱只会助长贼焰"，民间也有不满之声传来。谈判桌上能否挽回颜面，尚在两可之间。您夜里翻来覆去，始终难以入眠。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '暂且观望',
                        subtext: '军力-2 | 民心-3',
                        effects: { military: -2, popularity: -3 },
                        consequence: '您沉吟片刻，说了一句"再看看"。兵部侍郎张了张嘴，终究没有再劝。军报被搁在案角，宣大总兵迟迟等不到圣旨，只能自行收缩防线。边民闻讯后纷纷南逃，沿途哭声不断。朝中渐有议论，说天子对边事过于迟疑。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            {
                id: 'court_disaster_relief',
                title: '赈灾请示',
                description: '江南巡抚的八百里急折上沾着水渍，字迹潦草中透着惊惶。折中写道：长江暴涨，堤坝多处溃决，苏州、松江二府一片泽国，百姓扶老携幼流离失所，已有饿殍倒于路边。随折附上的是一幅潦草的灾情图，河水漫过田野，房屋只露出屋脊。巡抚跪请朝廷速拨钱粮赈济，否则恐生大乱。',
                tags: ['court', 'work'],
                scene: 'study',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 10,
                choices: [
                    {
                        text: '开仓赈灾',
                        subtext: '国库-15 | 民心+18 | 寿命-2',
                        effects: { treasury: -15, popularity: 18, health: -2 },
                        consequence: '您即刻下旨开放太仓与沿途官仓，发粮赈济灾民。钦差大臣星夜赶赴江南，沿途设粥厂、搭帐篷、调医官。消息传开后，灾区百姓跪地高呼万岁，有老妪抱着孙儿泣不成声。只是国库骤然空了一大截，杨尚书连日愁眉不展，暗暗盘算着如何填上这个窟窿。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '拨款救济',
                        subtext: '国库-8 | 民心+10 | 寿命-1',
                        effects: { treasury: -8, popularity: 10, health: -1 },
                        consequence: '您拨出一笔银两，命地方官府就近购粮赈济，又令工部派人堵塞溃口。银子虽不算充裕，但也足以救急。江南巡抚收到旨意后连夜调配，灾情虽未尽消，至少不至于饿殍遍野。百姓们说朝廷到底是管了，只是管得晚了些。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '令其自救',
                        subtext: '民心-15 | 权力-5 | 寿命-1',
                        effects: { popularity: -15, power: -5, health: -1 },
                        consequence: '您批了一个"知"字，便将急折搁在一旁。江南巡抚望着空白的回旨，浑身发冷。灾民们等了十日不见朝廷赈济，怨愤之声如潮水般蔓延开来。有人在残垣断壁上写下匿名的诅咒之语，地方官吏人心惶惶，都察院也接到了弹劾天子"不恤民情"的密折。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                id: 'court_corruption_case',
                title: '贪腐大案',
                description: '都察院左都御史铁面无私的赵清风，今日一反常态地面色铁青入殿。他将一叠厚厚的证据呈上御案，沉声奏道："陛下，臣查实户部右侍郎周继昌在任三年间，勾结盐商、侵吞税银，贪墨总数高达白银十万两之巨。人证物证俱全，此案已无可抵赖。"殿中鸦雀无声，群臣噤若寒蝉——周继昌背后牵连甚广，此案若办，半个户部都要震动。',
                tags: ['court', 'work'],
                scene: 'censorate',
                character: 'censor',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 8,
                choices: [
                    {
                        text: '严惩不贷',
                        subtext: '国库+12 | 权力+10 | 民心+8 | 寿命-2 | 吏治改善',
                        effects: { treasury: 12, power: 10, popularity: 8, health: -2 },
                        hiddenEffects: { courtCorruption: -3 },
                        consequence: '您龙颜大怒，当庭下旨将周继昌革职抄家，牵连的盐商一并查办。锦衣卫连夜抄没周宅，搜出的金银珠宝装了十几辆大车。消息传出朝堂，百官战战兢兢，吏治为之一清。赵御史退朝时步伐坚定，而那些心中有鬼的大臣，今夜怕是难以安睡了。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '从轻发落',
                        subtext: '国库+5 | 权力-5 | 民心-3 | 寿命-1 | 吏治微恶',
                        effects: { treasury: 5, power: -5, popularity: -3, health: -1 },
                        hiddenEffects: { courtCorruption: 1 },
                        consequence: '您斟酌再三，只将周继昌降级留用，罚银了事。赵御史闻旨后沉默良久，终究只说了一句"臣领旨"。朝中暗流涌动——有人松了一口气，有人却在冷笑。民间传言说"十万两只换了个降级"，酒肆间的议论声越来越大。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '不予追究',
                        subtext: '权力-12 | 民心-8 | 吏治大恶',
                        effects: { power: -12, popularity: -8 },
                        hiddenEffects: { courtCorruption: 3 },
                        consequence: '您将证据退还都察院，淡淡说了句"证据尚不充分，再议"。赵清风如遭雷击，握着文书的手微微发抖。他退出殿门时，看见周继昌的门生们露出了如释重负的笑容。此事传出后，贪官们有恃无恐，清廉之士则寒了心，朝堂的风气，恐怕要坏上一大截。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                id: 'court_talent_recommendation',
                title: '举荐人才',
                description: '礼部尚书方子谦今日面带喜色入殿，手中一份举荐状写得工工整整。他拱手禀道："陛下，江西学子林逸才，年方二十四，经义策论俱佳，乡试省试连中两元。臣亲自考校过此人，确有经世致用之才，堪当大任。"他又取出林逸才的文章一篇呈上，文辞清朗、见解独到，颇有几分当年张居正年少时的锋芒。',
                tags: ['court', 'work'],
                scene: 'study',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 6,
                choices: [
                    {
                        text: '破格录用',
                        subtext: '民心+8 | 权力+5 | 寿命-2',
                        effects: { popularity: 8, power: 5, health: -2 },
                        consequence: '您读罢文章，拍案称好，当即下旨授林逸才翰林院编修之职，破例不经廷试直接任用。消息传至士林，天下读书人为之振奋，纷纷道"圣上求才若渴"。只是几位老臣私下议论，担心此例一开，日后举荐之风恐怕难以节制。林逸才入朝那日，在午门外跪了许久，眼中满是感激与壮志。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '按部就班',
                        subtext: '民心+3 | 权力+2 | 寿命-1',
                        effects: { popularity: 3, power: 2, health: -1 },
                        consequence: '您点了点头，命林逸才按例参加廷试，成绩合格再行授职。方尚书虽稍有遗憾，但也认为此举稳妥。林逸才在廷试中果然名列前茅，按部就班地入了翰林。他的才华终有施展之日，只是这条路走得慢了些。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '不予重用',
                        subtext: '民心-5 | 权力-3',
                        effects: { popularity: -5, power: -3 },
                        consequence: '您将举荐状搁在一旁，说了句"人才多的是，不急"。方子谦面色微变，躬身退下时脚步沉重。消息传出后，林逸才在京城旅舍中枯坐良久，最终收拾行囊回了江西。士林间渐有传言，说朝廷不识人才、埋没贤良，年轻学子的报国之心也冷了几分。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            {
                id: 'court_infrastructure',
                title: '河道修缮',
                description: '工部尚书惶恐跪奏，称黄河数段河堤年久失修，去岁汛期险些决口，今年雨水偏多，若不速修，恐成大患。他展开一幅河道图，用手指逐一点出险工之处："陛下请看，开封以东至归德段，堤身已有裂痕；徐州段更甚，河底淤泥高于城墙。若再拖延一年，臣不敢想后果。"说罢叩首不起，额头磕出了红印。',
                tags: ['court', 'work'],
                scene: 'works',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 12,
                choices: [
                    {
                        text: '立即拨款',
                        subtext: '国库-18 | 民心+12 | 寿命-2',
                        effects: { treasury: -18, popularity: 12, health: -2 },
                        consequence: '您挥手下旨拨银修缮河堤，工部尚书领旨谢恩，退下时脚步匆匆。大批民夫与石料沿运河北上，沿途百姓见朝廷如此迅速，皆安下心来。窗外的天色又暗了几分，远处隐隐传来雷声——但有了这道圣旨，今年的汛期应能安然度过。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '分期拨款',
                        subtext: '国库-8 | 民心+6 | 寿命-1',
                        effects: { treasury: -8, popularity: 6, health: -1 },
                        consequence: '您命户部先拨第一期银两，着工部即刻动工修补最危险的几段。工部尚书虽有些犹豫——银子不够修完全程——但至少最紧迫的隐患能先消除。后续拨款还要看今年的税收情况，这个承诺，悬在朝廷与百姓之间。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '暂缓工程',
                        subtext: '国库+3 | 民心-10 | 寿命-1',
                        effects: { treasury: 3, popularity: -10, health: -1 },
                        consequence: '您道："国库吃紧，此事明年再议。"工部尚书跪在地上，嘴唇哆嗦了半天没有说出话来。他退出殿门时脚步踉跄，属官们赶忙搀扶。沿河百姓听闻朝廷不修堤的消息后，村庄里哭声一片。入夏后若真有大水，这笔账可就不是银子能算得清的了。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                id: 'court_military_drill',
                title: '练兵奏报',
                description: '兵部尚书携总兵官联名奏折入殿，请示秋季大阅兵之事。总兵官魏良彪声如洪钟："陛下，京营三大营及各卫所兵卒久未操演，军纪松弛、阵法生疏。臣请旨举行一次大规模秋操，以振军威、察虚实。"兵部尚书在旁补充："只是秋操耗费甚巨，需调拨粮草军械，请陛下定夺规模。"两人一文一武，目光炯炯地望向御座。',
                tags: ['court', 'work', 'military'],
                scene: 'military',
                character: 'general',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 8,
                choices: [
                    {
                        text: '严格训练',
                        subtext: '军力+12 | 国库-12 | 寿命-2',
                        effects: { military: 12, treasury: -12, health: -2 },
                        hiddenEffects: { warWeariness: 2 },
                        consequence: '您下旨大阅，京营三大营全员出动，连操一月。校场上旌旗蔽日、鼓声震天，魏总兵亲自督阵，淘汰老弱、操练阵法。月余之后，军容焕然一新，各国探子将消息传回，边境上一时安静了许多。只是士卒疲惫不堪，军粮消耗也远超预算。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '常规训练',
                        subtext: '军力+6 | 国库-6 | 寿命-1',
                        effects: { military: 6, treasury: -6, health: -1 },
                        hiddenEffects: { warWeariness: 1 },
                        consequence: '您批准了常规规模的秋操，各卫所轮流操演半月。魏总兵虽觉力度不够，但也尽心督导。操演结束后，军纪有所恢复，至少阵法不至于生疏。兵部将操演报告呈上时，特意标注了几支表现优异的队伍，以备日后重用。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '减少训练',
                        subtext: '军力-5 | 国库+3',
                        effects: { military: -5, treasury: 3 },
                        consequence: '您道："今年国库紧张，秋操从简，减去一半规模。"魏良彪面色一沉，欲言又止。兵部尚书倒是暗自松了一口气——少花些银子也好。然而军中传开后，将士们怨言纷纷，说朝廷不把练兵当回事。几个月后，一支卫所在边境遇敌时阵脚大乱，追溯根源，竟与这次裁减秋操不无关系。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            // ====================================================
            // ========== 玩乐事件（V2.3.4 代价重构）==========
            // 重构原则：
            //   · 减少直接 health-，改为权力/信息流/状态/风评代价
            //   · 部分路线增加正向收益（降过劳/触发情报/提升关系）
            //   · 新增 rippleEffects 字段对接 Module 5
            // ====================================================

            {
                id: 'leisure_garden',
                title: '游览御花园',
                description: '午后日光倾洒，御花园中牡丹争艳、芍药含露，蝴蝶在花丛间翩跹起舞。掌事太监小步趋前，躬身笑道："陛下，今日天气晴好，园中百花正盛，御医也说过，偶尔散心对龙体大有裨益。陛下是否移驾一赏？"远处假山后传来泉水叮咚之声，空气中弥漫着桂花与青草的芬芳。',
                tags: ['leisure'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 2,
                choices: [
                    {
                        text: '悠然游园，放松心神',
                        subtext: '权力-2 | 过劳-1 | 次日政务效率微提',
                        effects: { power: -2 },
                        statusEffects: { overworked: -1 },
                        rippleEffects: {},
                        consequence: '花间漫步，微风拂面，连日来积压在胸中的闷气渐渐消散。您在一株百年古松下驻足良久，看落花飘入池塘泛起细小的涟漪。待回宫时，步伐轻松了许多，太医远远望见，暗暗点头——这比吃什么补药都管用。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '边走边听近臣汇报',
                        subtext: '权力+2 | 信息流微增 | 风评中性',
                        effects: { power: 2 },
                        rippleEffects: { intelFlow: 0.5 },
                        consequence: '御花园中步履不停，近臣随侍在侧低声汇报各部近况。花香与政务交织，您一边赏景一边点头批示，竟比在御案前更加耳聪目明。近臣退下时感叹，天子果然心系国事，连游园也不忘理政。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '回宫批阅，不去游园',
                        subtext: '权力+5 | 过劳+0.5',
                        effects: { power: 5 },
                        statusEffects: { overworked: 1 },
                        consequence: '您折返御案前，内侍默默退下，将准备好的茶点又原样端了回去。今日政务处理得格外顺畅，数份要紧奏折在午前便批完了。只是窗外那一片灿烂的花色，隐隐让人觉得有些可惜。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ── leisure_feast（饮酒作乐）────────────────────────
            // 重构：极端享乐改为权力/风评/状态代价，移除大额 health-
            // 保留少量 health- 仅在"彻夜纵饮"极端选项
            {
                id: 'leisure_feast',
                title: '饮酒作乐',
                description: '华灯初上，宫中内殿已摆好了一桌珍馐佳肴，酒香四溢。丝竹之声从帘后隐隐传来，数名舞姬候于廊下。贴身近侍凑近低声问道："陛下，今日几位近臣都在宫中候着，若设宴相邀，既可纾解龙体劳累，又可联络君臣之谊。不知陛下今夜打算尽兴到几时？"殿内烛光摇曳，映得一切都带着几分醉意。',
                tags: ['leisure'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 3,
                choices: [
                    {
                        text: '与近臣同乐，把酒言欢',
                        subtext: '国库-6 | 权力-3 | 过劳-1 | 忠臣密奏概率微增',
                        effects: { treasury: -6, power: -3 },
                        statusEffects: { overworked: -1 },
                        rippleEffects: { loyalistAudienceChance: 0.02 },
                        consequence: '觥筹交错间，几位近臣渐渐放下了朝堂上的拘谨，言辞间不经意透露出几句平日不敢说的真话。有人提及南方某地方官贪墨之事，有人暗示兵部近来人事有变。您面上含笑举杯，心中却已将这些信息一一记下。酒过三巡，宾主尽欢而散，这一夜的收获，比看十本奏折都多。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '适可而止，宴罢即退',
                        subtext: '国库-3 | 权力-1 | 风评中性',
                        effects: { treasury: -3, power: -1 },
                        rippleEffects: {},
                        consequence: '酒过三巡，您便放下杯盏起身离席，近臣们纷纷叩首恭送。舞姬的丝竹声在身后渐渐远去，夜风拂面带来一丝凉意。宫人们悄然收拾杯盘，今夜无甚波澜，明日的朝堂也不会有"天子纵饮"的闲话。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '彻夜纵饮，尽情欢愉',
                        subtext: '国库-12 | 权力-8 | 玩乐风评+2 | 寿命-2 | 次日过劳+1',
                        effects: { treasury: -12, power: -8, health: -2 },
                        statusEffects: { overworked: 1 },
                        rippleEffects: { leisureDisrepute: 2 },
                        consequence: '灯火通明直至天际泛白，您酣畅淋漓地饮到了最后一杯。舞姬们早已疲惫不堪，近臣中有几位已趴在桌上昏睡过去。次日晨起时头痛欲裂，奏折堆在案上无人批阅，内侍端来的醒酒汤换了三遍才勉强喝下。宫外已有消息传出，说天子昨夜纵饮通宵，言官们怕是又要磨墨写折子了。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '婉拒设宴，专心政务',
                        subtext: '权力+4 | 信息流微增',
                        effects: { power: 4 },
                        rippleEffects: { intelFlow: 0.5 },
                        consequence: '您摆手谢绝了设宴之议，近臣们各自散去，略带失望却也理解。今夜的御案上多了几盏烛火，朱笔批阅不停，又多处理了几件积压的要务。窗外月色清冷，偶尔传来巡夜禁军的梆子声，这份清净倒也难得。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ── leisure_reading（阅读诗书）───────────────────────
            // 重构：研读改为纯正向；"置之不理"改为状态代价而非-power
            {
                id: 'leisure_reading',
                title: '阅读诗书',
                description: '翰林院学士亲自送来新整理的经史典籍，三函十二册，从《资治通鉴》节选到前朝名臣奏议，装帧精美，墨香扑鼻。内侍将书册整齐地码在御案左侧，翰林学士拱手道："陛下，此次选编侧重治乱兴衰之鉴，望能有益于圣心。"午后的阳光斜照进来，尘粒在光柱中缓缓飘浮，殿中一片静谧。',
                tags: ['leisure'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 4,
                choices: [
                    {
                        text: '细细研读，以史为镜',
                        subtext: '民心+5 | 权力+6 | 信息流+1 | 过劳-0.5',
                        effects: { popularity: 5, power: 6 },
                        statusEffects: { overworked: -1 },
                        rippleEffects: { intelFlow: 1 },
                        consequence: '书卷展开，心神沉入千年兴衰之中。读到唐太宗与魏征的君臣论对时，您不觉停笔沉思——那句"兼听则明，偏信则暗"仿佛是写给自己的。午后的时光不知不觉过去了两个时辰，合上书卷时胸中豁然开朗，隐有所悟，提笔便在旁批下数行心得。翰林学士次日取回书册时，见天子批注之精妙，叹服不已。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '略作浏览，知其大略',
                        subtext: '权力+3 | 信息流+0.5',
                        effects: { power: 3 },
                        rippleEffects: { intelFlow: 0.5 },
                        consequence: '您粗略翻阅了几册，在目录上勾出了几篇感兴趣的文章标记了一下，其余的便合上了。虽未深入研读，但对前朝治乱有了个大致的轮廓。翰林学士得知后微微点头——读总比不读好，只是这批书的精华之处，恐怕还需日后再细品了。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '置之不理，移作他用',
                        subtext: '信息流-1 | 玩乐风评+0.5（懈怠之象）',
                        effects: {},
                        rippleEffects: { intelFlow: -1, leisureDisrepute: 0.5 },
                        consequence: '那三函书册被原封不动地搁在案角，日复一日积了薄薄一层灰。翰林学士次日来取时面露失望，低声叹了口气。此事不知怎的传到了外头，士林间有人议论天子不好读书，自此翰林院送书的热情也消减了几分。知识的河流被堵住了一条支流，日后或许会在某个关键时刻让人追悔莫及。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            // ── leisure_hunting（狩猎）──────────────────────────
            // 重构：狩猎增加"微服"路线可获民情情报；拒绝选项移除 health-
            {
                id: 'leisure_hunting',
                title: '秋狝',
                description: '秋高气爽，皇家南苑猎场已清场完毕，猎鹰猎犬精神抖擞地候在马厩旁。侍卫统领身披甲胄，大步入殿抱拳禀道："陛下，猎场方圆二十里已净场完毕，精骑百余人整装待发，随时可以出发。今年鹿群甚多，正是好时节。"他话语间难掩兴奋，殿外骏马的嘶鸣声隐约可闻。',
                tags: ['leisure'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 5,
                choices: [
                    {
                        text: '率卫队出猎，彰显武威',
                        subtext: '国库-8 | 军力+6 | 权力-3 | 民心+3（武功形象）',
                        effects: { treasury: -8, military: 6, power: -3, popularity: 3 },
                        rippleEffects: { warMobilizationEfficiency: 0.5 },
                        consequence: '旌旗猎猎，号角长鸣，百余精骑簇拥着天子纵马驰入猎场。您弯弓搭箭，一箭射倒一头壮鹿，侍卫们齐声喝彩。行猎归来时日已西斜，猎获颇丰，侍卫们的士气肉眼可见地高涨。消息传至边军，将士们闻天子善骑射，军心亦有几分提振。只是这一日的出行花销不少，户部的账上又多了一笔。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '轻装简从，顺道察访民情',
                        subtext: '国库-3 | 玩乐情报+2 | 民心+5 | 权力-2',
                        effects: { treasury: -3, popularity: 5, power: -2 },
                        rippleEffects: { leisureIntelBonus: 2, publicSupport: 0.5 },
                        consequence: '您换了一身便服，只带三五随从悄然出宫。沿途经过村庄集市，亲眼看到了百姓的真实生活——有人在田间忙碌，有人在路边叫卖，也有人蹲在墙根叹气。一位老农不知天子在侧，直言今年赋税比去年又重了。这些真话，比任何奏折都来得震撼。归宫后，您在御案前坐了很久，沉思不语。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '取消出猎，留守朝中',
                        subtext: '权力+3 | 无其他损耗',
                        effects: { power: 3 },
                        rippleEffects: {},
                        consequence: '您对侍卫统领说了句"今日不去了"，统领愣了一瞬，随即抱拳领命。猎场的精骑悄然散去，猎鹰被送回笼中。您转身回到御案前，拿起了搁置已久的几本奏折。窗外秋色正好，但今日的天子选择了案牍。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ── leisure_opera（观赏戏曲）─────────────────────────
            // 重构：戏班路线增加"民情线报"可能；拒绝移除 health-
            {
                id: 'leisure_opera',
                title: '观赏戏曲',
                description: '江南来的"春柳班"已在宫中戏台候场，班主是个白发苍苍的老者，据说走遍了大半个天下。内侍禀道："陛下，此班颇负盛名，这次新排了几出折子戏，据说其中《忠臣泪》一出暗含讽喻时政之意，朝中不少人都在议论。"戏台上的幔帐微微晃动，丝竹声隐隐传来，似乎正在最后调弦。',
                tags: ['leisure'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 4,
                choices: [
                    {
                        text: '细细品味，留意言外之意',
                        subtext: '国库-4 | 权力-2 | 玩乐情报+1 | 信息流+1',
                        effects: { treasury: -4, power: -2 },
                        rippleEffects: { leisureIntelBonus: 1, intelFlow: 1 },
                        consequence: '您端坐于戏台对面，细细品味每一句唱词。果然，《忠臣泪》中那位被奸佞陷害的忠臣，影射的正是去年被贬的某位御史。您若有所思，散场后密令人查访此戏的来龙去脉，竟由此得知了几件朝堂上刻意隐瞒的事端。戏曲之中藏着民间的真话，这一出戏看得值了。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '随意一观，不多留意',
                        subtext: '国库-3 | 权力-1 | 过劳-0.5',
                        effects: { treasury: -3, power: -1 },
                        statusEffects: { overworked: -1 },
                        consequence: '锣鼓铿锵，唱腔婉转，戏台上的故事热热闹闹地演着，您靠在椅背上，心神稍得放松。那些折子戏里的弦外之音您没有细究，但至少这半日的消遣让紧绷了多日的神经松弛下来。散场时您赏了几匹绸缎，戏班恭恭敬敬地谢恩退下。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '召见班主，问询民间风气',
                        subtext: '国库-2 | 信息流+2 | 民心+3',
                        effects: { treasury: -2, popularity: 3 },
                        rippleEffects: { intelFlow: 2, leisureIntelBonus: 1 },
                        consequence: '老班主受宠若惊，跪在戏台前连叩三首。您命人赐座，和颜悦色地询问沿途所见所闻。老者壮了胆子，将一路上经过的十几个州县的见闻娓娓道来——哪里丰收、哪里闹匪、哪里官吏苛刻，说得绘声绘色。其中有几件事朝廷竟全然不知，您听罢默然良久，暗暗记在心中。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '婉拒观看，遣散戏班',
                        subtext: '权力+2 | 风评中性',
                        effects: { power: 2 },
                        rippleEffects: {},
                        consequence: '戏班恭敬地领了赏银退出宫去。老班主走时回望了一眼金碧辉煌的戏台，叹了口气——天子不爱看戏，他们也无可奈何。您在御案前多批了几份奏折，今日的政务确实推进了不少，只是宫中少了些生气。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ── leisure_calligraphy（练习书法）──────────────────
            // 重构：书法增加"静心降压"路线；移除 health-
            {
                id: 'leisure_calligraphy',
                title: '练习书法',
                description: '午后的阳光斜照入殿，内侍已研好了一池浓墨，铺开上等宣纸。御案一侧的紫檀笔架上悬着几支上好的湖笔——有狼毫劲挺，有羊毫柔润。墨香与纸香在殿中交融，空气里带着一种让人安静下来的力量。内侍轻声道："陛下，一切已备妥，可以动笔了。"',
                tags: ['leisure'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 3,
                choices: [
                    {
                        text: '专心练字，静心养神',
                        subtext: '民心+3 | 权力+2 | 过劳-1',
                        effects: { popularity: 3, power: 2 },
                        statusEffects: { overworked: -1 },
                        rippleEffects: {},
                        consequence: '笔尖触纸的瞬间，心绪渐渐沉静下来。横竖撇捺间，朝堂上的纷扰仿佛退到了很远的地方。您写了一幅"静观天下"，笔力雄浑中带着从容。待搁笔时已过了两个时辰，腕力虽有些酸涩，但胸中那股郁结之气已然消散。内侍将写好的字小心晾干，暗暗赞叹天子笔意又精进了几分。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '挥毫数幅，赐予近臣',
                        subtext: '民心+5 | 权力-1 | 忠臣密奏概率微增',
                        effects: { popularity: 5, power: -1 },
                        rippleEffects: { loyalistAudienceChance: 0.02 },
                        consequence: '您挥毫写就数幅对联与条幅，命内侍裱好分赐几位近臣。近臣们接到御书时感激涕零，有人当场跪下叩谢。此举传出宫外，士林间纷纷称道天子雅量，翰林院的学士们更是引以为荣。一幅好字，有时胜过千金赏赐。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '随意挥毫，心不在此',
                        subtext: '权力-1 | 玩乐风评+0.5（懈怠之象）',
                        effects: { power: -1 },
                        rippleEffects: { leisureDisrepute: 0.5 },
                        consequence: '心神散漫，笔意全无，几笔下去字形歪斜，连自己都看不过去。您索性丢开笔，靠在椅背上出了一会儿神。内侍默默收起那几张写废的宣纸，面上保持着恭敬，心底却暗暗叹息——今日的天子，心思显然不在此处。这些宣纸怕是不能让外人看见了。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ====================================================
            // ========== 午休/晚膳事件（V2.3.4 微调）==========
            // 移除 dinner_minister 的 health-；rest 加过劳互动
            // ====================================================

            {
                id: 'rest_physician_advice',
                title: '太医建议',
                description: '御药房太医院首席太医孙鹤年已在殿外候了小半个时辰，手中捧着脉案与药方。内侍轻步入殿禀道："陛下，孙太医说今日例行请脉，观陛下近日面色微黄、脉象弦紧，龙体有劳累过度之象，恳请陛下容他进殿细禀调养之策。"殿外传来太医低声与药童交代药材的声音，显然是有备而来。',
                tags: ['rest'],
                character: 'doctor',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 3,
                choices: [
                    {
                        text: '听从医嘱，好好歇息',
                        subtext: '过劳-1 | 寿命+2 | 权力-2',
                        effects: { power: -2, health: 2 },
                        statusEffects: { overworked: -1 },
                        consequence: '您依言安卧于软榻之上，孙太医取出银针在几处穴位轻刺，又煎了一碗参芪益气汤奉上。药汁微苦，入腹后却渐渐生出暖意。您闭目养神约一个时辰，醒来时窗外已是午后的金色阳光。起身时精神焕然，伏案批阅时目光清明、思路敏捷，连内侍都看出了区别。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '稍作休息，片刻即起',
                        subtext: '过劳-0.5 | 权力+1',
                        effects: { power: 1 },
                        statusEffects: { overworked: -1 },
                        consequence: '您在软榻上小憩了片刻，约莫一刻钟便起身了。孙太医在旁叮嘱了几句——少饮浓茶、早些安歇、切忌熬夜——您点头应允，随即便回到了御案前。精神虽稍有恢复，但太医望着天子匆忙的背影，暗自摇了摇头。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '不理医嘱，继续批阅',
                        subtext: '权力+6 | 寿命-2 | 过劳+1',
                        effects: { power: 6, health: -2 },
                        statusEffects: { overworked: 1 },
                        consequence: '孙太医被挡在殿门外，无奈地收起银针与药方，退下时对药童低声叹道："圣上操劳过甚，长此以往恐怕……"话未说完便摇头不语。殿内，您伏案不辍，朱笔飞速批阅，今日处理的奏折确实比平日多了一倍。但入夜后头痛隐隐发作，太阳穴突突跳动，不得不强忍着才勉强入眠。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            {
                id: 'dinner_simple',
                title: '晚膳',
                description: '暮色渐浓，御膳房的太监们端着食盒鱼贯而入，将八道精致的菜品一一摆在紫檀食案上。热气腾腾的菜香弥漫殿中，掌膳太监躬身候于门侧，低声禀道："陛下，今晚备了您爱吃的清蒸鲈鱼与莲子羹，另有几道时令小菜。天色已晚，请陛下用膳。"窗外最后一抹夕阳沉入宫墙之下，殿内的烛火被点亮，暖黄的光照着满桌佳肴。',
                tags: ['dinner'],
                character: 'eunuch',
                category: 'regular',
                phase: 'regular',
                choices: [
                    {
                        text: '专心用膳，饭后小憩',
                        subtext: '国库-3 | 过劳-0.5',
                        effects: { treasury: -3 },
                        statusEffects: { overworked: -1 },
                        consequence: '您放下朱笔，安心坐到食案前，一口鲈鱼入嘴，鲜嫩可口。用膳时不看奏折、不议政事，难得地享受了一段安宁。饭后在殿中踱步消食，又小憩了片刻，疲惫的身体像是被温水浸润过一般，渐渐恢复了些气力。掌膳太监收拾碗碟时暗自高兴——陛下今日吃得比昨日多了。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '边用膳边批阅奏折',
                        subtext: '国库-3 | 权力+5 | 过劳+0.5',
                        effects: { treasury: -3, power: 5 },
                        statusEffects: { overworked: 1 },
                        consequence: '您一手执筷、一手翻着奏折，菜凉了也顾不上。掌膳太监几次想提醒都被挥手打断。鲈鱼吃了半条，莲子羹碰都没碰。效率倒是不低——一顿饭的工夫又批了五六份折子——但内侍私下忧虑，说天子如此用膳，恐怕伤了脾胃，日后必有积劳之患。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            {
                id: 'dinner_minister',
                title: '宴请大臣',
                description: '户部尚书杨宗年遣人递上名帖，恭请于晚膳时面圣。内侍呈上帖子禀道："陛下，杨尚书说近日财政诸事繁杂，有几桩要紧的数目须当面向陛下禀明，不便落于纸面。他问可否借晚膳之际从容叙谈。"帖子上措辞恭谨，但字里行间透着几分急切。看来国库的事情，比纸面上写的还要复杂。',
                tags: ['dinner'],
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 5,
                choices: [
                    {
                        text: '准其同膳，席间细谈',
                        subtext: '国库-8 | 民心+5 | 权力+8 | 信息流+1',
                        effects: { treasury: -8, popularity: 5, power: 8 },
                        rippleEffects: { intelFlow: 1 },
                        consequence: '杨尚书入殿后先行大礼，待赐座坐定，席间氛围融洽。酒过一巡，他渐渐打开话匣子：哪几省的税银尚未解齐、盐税被何处截留、漕运有哪些积弊。许多细节是奏折中不便写明的，此刻一一摊开。您听得仔细，不时追问几句，对财政全貌的掌握比从前清晰了许多。杨尚书退下时面有欣慰之色。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '准其同膳，但不谈公务',
                        subtext: '国库-6 | 权力-1 | 过劳-0.5',
                        effects: { treasury: -6, power: -1 },
                        statusEffects: { overworked: -1 },
                        consequence: '杨尚书入席后心领神会，绝口不提公务。两人聊些诗词典故、乡间趣闻，气氛轻松愉快。尚书几次欲言又止，终究没有谈及财政之事。您也难得放松了片刻，倒了两杯酒，窗外月色如水。待杨尚书告退时，您觉得这一顿饭虽没谈正事，却拉近了君臣之间的距离。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '婉拒，各自用膳',
                        subtext: '国库-3 | 权力-1',
                        effects: { treasury: -3, power: -1 },
                        consequence: '内侍传话："陛下今日疲倦，不便见客，请杨大人改日再来。"杨尚书闻言怔了一下，躬身领命退去。他原本急于面陈的几桩要事只好再等，回去的路上脚步沉重。今夜您独自用膳，殿中只有烛火噼啪作响，安静得有些冷清。',
                        consequenceStyle: 'info'
                    }
                ]
            },

            // ====================================================
            // ========== 其他政务事件（V2.3.4 微调）==========
            // work_memorial_pile 减少极端 health- 代价
            // work_envoy_visit 完整重构补全 rippleEffects
            // work_grain_price / work_science_project 移除 health-
            // ====================================================

            {
                id: 'work_memorial_pile',
                title: '奏折堆积',
                description: '内阁值房的书办搬来了两个大箱子的奏折，堆在御案一角几乎要倾倒。内阁首辅亲自跟来，面带歉意地拱手道："陛下，近日各部积压的奏折已到了非批不可的地步，其中有二十余本是各省年报，十余本是军务急件，还有数本是都察院的弹劾折子。若再拖延，恐怕政务运转都要停滞了。"他望了一眼那摇摇欲坠的折堆，暗自叹息。',
                tags: ['work'],
                scene: 'study',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 4,
                choices: [
                    {
                        text: '全部批阅，一件不落',
                        subtext: '民心+8 | 权力+12 | 寿命-2 | 过劳+1',
                        effects: { popularity: 8, power: 12, health: -2 },
                        statusEffects: { overworked: 1 },
                        rippleEffects: { intelFlow: 1 },
                        consequence: '您挽起袖子，逐件批阅，朱笔不停。从午后一直批到夜半三更，烛火换了三轮，砚中的墨加了两次。每一道奏折都有详细批注，军务急件全部当夜发回，年报中拣出数处疑点批注存疑。首辅次日取回奏折时暗自叹服，但也忧心天子的龙体——殿外的宫灯早已熄灭，只有御案上那盏孤灯亮到了最后。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '挑重点批，余者交内阁',
                        subtext: '权力+6 | 信息流-0.5 | 内阁自治微增',
                        effects: { power: 6 },
                        rippleEffects: { intelFlow: -0.5, bureaucraticAutonomy: 0.5 },
                        consequence: '您从折堆中挑出军务急件和弹劾折子亲自批阅，其余的年报与常务打包交还内阁，附上一句"依例酌办"。首辅领旨后松了一口气，但也暗自揣摩——哪些事天子在意，哪些事天子放手，日后行事便有了分寸。只是那些被略过的年报中，或许藏着某些值得关注的细节。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '全数交内阁，明日再看',
                        subtext: '权力-5 | 内阁自治+1 | 信息流-1',
                        effects: { power: -5 },
                        rippleEffects: { bureaucraticAutonomy: 1, intelFlow: -1 },
                        consequence: '您对首辅说了句"今日乏了，全数交你办理，明日再看"。首辅恭恭敬敬地将两箱奏折搬回值房，连夜组织阁臣们分头代拟批语。这一夜内阁灯火通明，而乾清宫则早早熄了灯。政务虽未停滞，但权柄又悄然向内阁移了一寸——那些以天子名义发出的朱批，实际上已非天子手笔。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            // work_envoy_visit 完整重构：补全 rippleEffects，对接 Module 5 外交线
            {
                id: 'work_envoy_visit',
                title: '外邦来使',
                description: '礼部尚书快步入殿呈报："陛下，邻国使节团已抵京三日，正使率随员三十余人下榻于会同馆。他们携来贡品颇丰——玉器、良马、毛皮——并递交了一封措辞恭敬的国书。使团规模与礼仪均属正式邦交之规格，非寻常朝贡可比。现请示接见之仪与宴饮之规。"他压低声音补充道："据探报，使团中似有几名军事随员，不可不察。"',
                tags: ['work', 'foreign', 'diplomatic'],
                scene: 'hall',
                character: 'envoy',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 8,
                choices: [
                    {
                        text: '隆重接见，厚礼相待',
                        subtext: '国库-12 | 民心+5 | 军力+3 | 外交分+2 | 边境紧张-1',
                        effects: { treasury: -12, popularity: 5, military: 3 },
                        rippleEffects: { foreignEtiquetteScore: 2, borderTension: -1 },
                        consequence: '太和殿上盛大的接见仪式隆重至极，鸿胪寺官员引导使节依礼觐见，正使献上国书与贡品后，您赐宴三日、回赠丝绸与瓷器。正使满意而归，临行前在午门外回望紫禁城，连声赞叹。礼部官员称此举有益于两国邦交大局，边境上的商旅也因此更加频繁了。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '常礼接见，不卑不亢',
                        subtext: '国库-5 | 外交分+0.5 | 边境无变化',
                        effects: { treasury: -5 },
                        rippleEffects: { foreignEtiquetteScore: 0.5 },
                        consequence: '接见一切如仪，不失礼数亦不过分热情。正使递交国书后礼貌告退，双方交换了寻常的外交辞令。邦交维持在平稳水准上，既未给对方可乘之机，也没有留下什么深刻的好印象。礼部将接见记录归档，一切波澜不惊。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '降礼接见，示以威严',
                        subtext: '国库-2 | 权力+3 | 外交分-1 | 累计轻慢+1',
                        effects: { treasury: -2, power: 3 },
                        rippleEffects: { foreignEtiquetteScore: -1, foreignInsultCount: 1 },
                        consequence: '接见规格被刻意压低，正使被安排在偏殿等候，座次也低于预期。正使面色数变，但碍于外交礼节未当场发作。退出宫门后，使团中的军事随员与正使密谈了许久。礼部官员退朝后面有忧虑，私下议论说此举恐怕会在邻国朝堂上引发不满，日后交涉时难免吃亏。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '托病推脱，令礼部代为接待',
                        subtext: '权力-2 | 外交分-2 | 累计轻慢+2 | 信息流-1',
                        effects: { power: -2 },
                        rippleEffects: {
                            foreignEtiquetteScore: -2,
                            foreignInsultCount: 2,
                            intelFlow: -1
                        },
                        consequence: '正使在会同馆苦等五日，始终未获天子接见。礼部不得不以"圣体微恙"为由草草安排了一场茶宴应付，场面极为尴尬。正使启程回国时面如寒霜，一路上对随员说了些什么，不得而知。但据边境哨探回报，邻国朝堂上已有人开始议论"是否还有必要维持朝贡关系"，此事的后续，恐怕不会太平。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                id: 'work_grain_price',
                title: '粮价飞涨',
                description: '户部的急报上写满了触目惊心的数字：京师米价较去年同期翻了一倍有余，南方数省更甚。各地藩司纷纷上书告急，称百姓已经开始以树皮草根充饥。户部尚书杨宗年在殿上声音发颤："陛下，今年南方旱灾、北方蝗灾交替为祸，秋粮歉收已成定局。若朝廷不出手干预，入冬之后恐有饥民揭竿之忧。"殿中一片沉寂，空气凝重得似乎连呼吸都变慢了。',
                tags: ['work', 'economy'],
                scene: 'finance',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 10,
                choices: [
                    {
                        text: '开仓平抑，果断干预',
                        subtext: '国库-15 | 民心+15 | 民意基础+1',
                        effects: { treasury: -15, popularity: 15 },
                        rippleEffects: { publicSupport: 1 },
                        consequence: '您当即下旨开放京师与各省常平仓，以官价售粮，同时严禁商贾囤积居奇。圣旨以六百里加急发往各省，沿途官员不敢怠慢。半月之后，粮价应声回落，百姓奔走相告，街巷间重新有了烟火气。杨尚书虽为国库的巨额支出犯愁，但看着京城恢复安宁的景象，也长舒了一口气。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '令地方自行应对，朝廷观望',
                        subtext: '民心-8 | 信息流-0.5（地方噤声）',
                        effects: { popularity: -8 },
                        rippleEffects: { intelFlow: -0.5, publicSupport: -0.5 },
                        consequence: '您将急报批转各省，附上一句"就地筹措，量力而行"。地方官员收到后各自愁眉，有的开仓放粮，有的两手一摊说仓中无粮可放。百姓们等了又等，见朝廷迟迟没有实质性的举措，怨声渐起。各地奏报也变得越来越简短客气——真话越来越少了，因为说了也没用。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            {
                id: 'work_science_project',
                title: '工艺改良',
                description: '工部侍郎兴冲冲地抱着一个木制模型入殿，身后还跟着两名风尘仆仆的匠人。侍郎拱手禀道："陛下，这两位匠人历时三载，研制出新式曲辕犁与脚踏水车，比旧制省力三成、效率提升一倍。臣已在京郊试验田中验证过，当真是利农之器。"他将模型摆在御案上，匠人们紧张地跪在一旁，粗糙的双手微微发抖——他们大概从未想过有一天能跪在天子面前。',
                tags: ['work'],
                scene: 'works',
                character: 'minister',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 12,
                choices: [
                    {
                        text: '全力拨款，在各省推广',
                        subtext: '国库-10 | 民心+10 | 民意基础+1 | 补给稳定+0.5',
                        effects: { treasury: -10, popularity: 10 },
                        rippleEffects: { publicSupport: 1, supplyStability: 0.5 },
                        consequence: '您仔细端详了模型，又亲自询问匠人制作细节后，龙颜大悦，当即下旨拨款在各省推广，并赐两名匠人官衔。诏书颁出后，各地州县纷纷派人来京学习制造之法。数月之后，新式犁与水车在田间渐次铺开，农民们省了力气，秋收时粮食产量果然有了回升。工部侍郎因此升了一级，匠人们的故事也在民间广为流传。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '先在数省试行，观其成效',
                        subtext: '国库-5 | 民心+3',
                        effects: { treasury: -5, popularity: 3 },
                        consequence: '您命工部先选三五个省份试行推广，观察一季再决定是否全面铺开。工部侍郎虽有些急切，但也认为此举稳妥。匠人们被安排在京郊指导制造，试行诏书颁出后，选定的几省很快有了反馈——效果不错，但也暴露出一些需要改进之处。这条谨慎的路，走得慢却走得稳。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '不予采纳，维持旧制',
                        subtext: '民心-5 | 信息流-0.5（创新之声被压）',
                        effects: { popularity: -5 },
                        rippleEffects: { intelFlow: -0.5 },
                        consequence: '您翻了翻模型，淡淡说了句"祖宗之法不可轻改"。工部侍郎面色一僵，嘴唇翕动了几下终究没有争辩。两名匠人跪在地上浑身发抖，被引出殿门后一路沉默。回到工坊后，他们将未完成的图纸锁进了箱底。此事传开后，工部衙门里那些有想法的匠人和官员都安静了下来——创新的火苗，就这样被一句话掐灭了。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            // ====================================================
            // ========== 外交礼仪涟漪链：起点事件（V2.3.4 新增）==========
            // 这两条是"外交线"的日常起点事件（regular 类型）
            // 玩家选择后通过 rippleEffects 积累变量，
            // Module 5 依据阈值在后续某日注入涟漪衍生事件（incident）
            // ====================================================

            {
                // 起点一：使节正式觐见（高礼仪规格版）
                // 比 work_envoy_visit 更强调礼仪选择的长远后果
                id: 'court_foreign_envoy_reception',
                title: '外邦正使觐见',
                description: '礼部尚书亲自引导，邻国正使身着金线绣袍、手捧国书步入午门。使团阵容齐整，仪仗旗帜在晨风中猎猎作响，沿途文武百官驻足观望。鸿胪寺官员快步入殿禀道："陛下，此乃两国二十年来最高规格的正式邦交之礼，正使乃邻国宗室亲王，身份极为尊贵。接见之仪关乎两国体面，请陛下亲定典礼规格。"殿外传来使团的鼓乐声，庄重而不失威严。',
                tags: ['court', 'work', 'foreign', 'diplomatic'],
                scene: 'hall',
                character: 'envoy',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 10,
                choices: [
                    {
                        text: '御座亲见，以最高礼仪接待',
                        subtext: '国库-15 | 民心+6 | 军力+3 | 外交分+3 | 边境紧张-1',
                        effects: { treasury: -15, popularity: 6, military: 3 },
                        rippleEffects: {
                            foreignEtiquetteScore: 3,
                            borderTension: -1,
                            publicSupport: 0.5
                        },
                        consequence: '太和殿上钟鼓齐鸣，百官列班肃立，您身着衮冕端坐御座之上。正使亲王以最高礼节三拜九叩，呈上国书与贡品。您赐座赐宴，回赐珍贵的御制瓷器与丝绸。整场典礼庄严华美、无一疏漏，正使当廷展颜，连声称赞"上国气象"。礼部官员退朝时喜形于色，称此举足令两国邦交再稳二十年。边境上的商旅闻讯，更加安心了。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '以常规宫廷礼节接见',
                        subtext: '国库-8 | 外交分+1',
                        effects: { treasury: -8 },
                        rippleEffects: { foreignEtiquetteScore: 1 },
                        consequence: '接见按照常规宫廷礼节举行，该有的仪式一应俱全，但没有额外的排场。正使领旨而退时面色平静，既不显喜也不显怒——这个规格说不上怠慢，但也称不上热情。礼部将接见记录存档，一切中规中矩，邦交维持在正常水准上。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '降格为偏殿接见，礼仪从简',
                        subtext: '国库-3 | 权力+2 | 外交分-2 | 累计轻慢+2',
                        effects: { treasury: -3, power: 2 },
                        rippleEffects: {
                            foreignEtiquetteScore: -2,
                            foreignInsultCount: 2,
                            borderTension: 0.5
                        },
                        consequence: '正使被引至偏殿等候，御座上只设了常朝的仪仗而非大典规格。正使入殿时环顾四周，面色明显沉了下来——他是邻国宗室亲王，这样的待遇在他看来无异于羞辱。接见草草结束后，使团当日便启程回国。数日后，礼部收到邻国回函，措辞已明显趋冷，边境上的哨报也多了几分不安。此事恐有后续。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '以"圣体欠安"为由推迟接见',
                        subtext: '外交分-3 | 累计轻慢+3 | 边境紧张+1',
                        effects: {},
                        rippleEffects: {
                            foreignEtiquetteScore: -3,
                            foreignInsultCount: 3,
                            borderTension: 1
                        },
                        consequence: '正使亲王在会同馆等了整整五日，每日只有鸿胪寺的低级官员来探望。他数次请求面圣均被以"圣体欠安"为由婉拒。终于，在第六日清晨，使团默然收拾行装离京而去。正使走时没有留下任何客套话语。礼部官员面色凝重，而边关传来的消息也随之微妙起来——邻国开始在边境增调兵马，名义是"秋季例行换防"。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                // 起点二：边境贸易谈判
                // 外交线的经济维度起点，影响 supplyStability 和 warRisk
                id: 'court_foreign_trade_negotiation',
                title: '边境互市谈判',
                description: '边境互市是两国百年惯例，每年为朝廷带来一笔可观的税入。然而今年邻国突然提出修改贸易条款，要求降低茶叶、丝绸的出口关税，同时提高他们马匹、皮货的售价。礼部尚书与户部尚书在殿前争论不休——礼部主张"以和为贵，不可因小利伤大局"，户部则坚持"让利太多，国库吃不消"。两人各执一词，目光都投向了御座上的天子。',
                tags: ['court', 'work', 'foreign', 'economy'],
                character: 'envoy',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 12,
                choices: [
                    {
                        text: '接受条款，维持互市畅通',
                        subtext: '国库+8 | 外交分+2 | 补给稳定+1 | 边境紧张-1',
                        effects: { treasury: 8 },
                        rippleEffects: {
                            foreignEtiquetteScore: 2,
                            supplyStability: 1,
                            borderTension: -1
                        },
                        consequence: '您拍板接受了邻国的新条款，礼部尚书松了一口气，户部尚书虽面有不甘但也领旨照办。互市如常开放，边境城镇的集市上很快恢复了往日的热闹——马帮驮着皮货从北方来，茶商带着新茶往北方去，商旅络绎不绝。户部官员盘算了一番，发现虽然单项利润薄了，但交易总量增加后税收反而有望小增。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '就关键条款据理力争',
                        subtext: '国库+3 | 外交分+0.5 | 补给稳定微波动',
                        effects: { treasury: 3 },
                        rippleEffects: { foreignEtiquetteScore: 0.5, supplyStability: 0.3 },
                        consequence: '您命谈判使臣在茶叶关税上小幅让步，但坚守丝绸的底线，同时要求邻国马匹售价维持原价。经过数轮艰难的拉锯，最终达成了一个折中方案。礼部尚书称"尚在可接受范围内"，户部尚书勉强点头。双方各有让步，谁也不算吃亏太多，但也都没得到最想要的东西。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '拒绝条款，暂停互市',
                        subtext: '国库-5 | 外交分-2 | 补给稳定-1 | 边境紧张+1',
                        effects: { treasury: -5 },
                        rippleEffects: {
                            foreignEtiquetteScore: -2,
                            supplyStability: -1,
                            borderTension: 1
                        },
                        consequence: '您断然拒绝了邻国的新条款，同时下令暂停边境互市。消息传出后，边境城镇一夜之间冷清了下来，商铺关门、商旅绝迹。邻国朝堂反应强硬，接连发来三道措辞激烈的外交函件。边将也送来了几封忧心忡忡的请示——边境上的紧张气氛肉眼可见地升温了，巡逻的骑兵频率比往常多了一倍。',
                        consequenceStyle: 'warning'
                    }
                ]
            },

            // ====================================================
            // ========== 反腐高压涟漪链：起点事件（V2.3.4 新增）==========
            // 这两条是"反腐线"的日常起点事件（regular 类型）
            // 选择后通过 rippleEffects 积累 antiCorruptionPressure /
            // officialFear / intelFlow 变量，
            // Module 5 在后续触发奏报骤减、忠臣密奏、代拟圣意等涟漪事件
            // ====================================================

            {
                // 起点一：反腐清查（高压版）
                // 比 court_corruption_case 更系统性，影响整体吏治生态
                id: 'court_corruption_sweep',
                title: '反腐清查',
                description: '都察院左都御史赵清风再度入殿，这一次他的手中不是一份证据，而是一整叠——厚达三寸的案卷，封面上赫然写着"六部涉贪官员查证汇总"。他跪奏道："陛下，臣历时半年暗中查访，查实涉嫌贪腐的官员多达十余人，遍及六部，上至三品侍郎，下至七品主事，盘根错节、牵连甚广。此案若全力追查，必将掀起一场朝堂大风波。"他说完便伏地不起，殿中一片死寂，连呼吸声都听得清楚。',
                tags: ['court', 'work'],
                scene: 'censorate',
                character: 'censor',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 14,
                choices: [
                    {
                        text: '全力彻查，绝不姑息',
                        subtext: '国库+15 | 权力+8 | 反腐压力+3 | 官员恐惧+3 | 信息流-2',
                        effects: { treasury: 15, power: 8 },
                        hiddenEffects: { courtCorruption: -4 },
                        rippleEffects: {
                            antiCorruptionPressure: 3,
                            officialFear: 3,
                            intelFlow: -2,
                            courtTrustSplit: 1
                        },
                        consequence: '雷霆整肃令下，锦衣卫连夜出动，数名三品以上大员当庭革职押送诏狱，抄没的赃银用大车运入国库。第二日早朝上，平日热闹的朝堂鸦雀无声，百官噤若寒蝉，有人甚至不敢抬头看向御座。国库虽充入了大笔赃款，但朝堂气氛骤然紧绷——人人自危之下，正常的政务运转也受到了影响，奏折数量骤减了三成。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '查办要犯，余者宽大处理',
                        subtext: '国库+8 | 权力+4 | 反腐压力+1 | 官员恐惧+1 | 信息流微降',
                        effects: { treasury: 8, power: 4 },
                        hiddenEffects: { courtCorruption: -2 },
                        rippleEffects: {
                            antiCorruptionPressure: 1,
                            officialFear: 1,
                            intelFlow: -0.5
                        },
                        consequence: '您下旨将名单中罪行最重的几名主犯严办，其余从犯给予戴罪留任的机会。赵御史虽觉得力度不够，但见天子手腕老练、张弛有度，也认可此策。主犯被押赴诏狱时面如土色，从犯们则战战兢兢地表态"洗心革面"。朝堂上一时警觉之风大盛，但因并未赶尽杀绝，政务运转尚未受到太大冲击。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '秘密处置，对外不作声张',
                        subtext: '国库+5 | 权力+3 | 信息流-1 | 忠臣密奏概率微增',
                        effects: { treasury: 5, power: 3 },
                        hiddenEffects: { courtCorruption: -1 },
                        rippleEffects: {
                            antiCorruptionPressure: 0.5,
                            intelFlow: -1,
                            loyalistAudienceChance: 0.03
                        },
                        consequence: '您将案卷收入袖中，低声对赵清风说了句"朕知道了，此事不宜声张"。赵御史领旨后退出殿外，面色复杂。数日后，名单上几名官员被悄然调离要害部门，但外间并不知晓详情。朝堂上一切如常，消息虽被压下，但知情者之间已有私下议论——有人说天子心中有数，也有人猜测这是在等更好的时机动手。',
                        consequenceStyle: 'info'
                    },
                    {
                        text: '搁置此案，暂不追究',
                        subtext: '权力-5 | 民心-3 | 反腐压力-0.5 | 腐败累积',
                        effects: { power: -5, popularity: -3 },
                        hiddenEffects: { courtCorruption: 2 },
                        rippleEffects: {
                            antiCorruptionPressure: -0.5,
                            courtTrustSplit: 1,
                            intelFlow: 0.5
                        },
                        consequence: '您将案卷退还给赵清风，淡淡说了句"证据尚需核实，此案暂且搁下"。赵御史如遭雷击，跪在地上良久不起，最终只说了一句"臣……领旨"。他退出殿门时步履蹒跚，脸上的表情复杂到难以形容。消息不知怎的走漏了出去，坊间流言说"天子不愿动贪官"，而名单上的那些人则暗自弹冠相庆。清廉之士寒了心，此后再有弊案，怕是无人愿意冒死揭发了。',
                        consequenceStyle: 'danger'
                    }
                ]
            },

            {
                // 起点二：举报有赏
                // 反腐线的正向激励起点，影响 intelFlow 和 loyalistAudienceChance
                id: 'court_corruption_intel_reward',
                title: '举报有赏',
                description: '御史中丞许文正今日在朝会上提出了一个大胆的建议。他朗声奏道："陛下，吏治之弊在于贪腐隐蔽、查证困难。臣建议设立举报贪腐的奖赏制度，凡举发属实者赏银百两、连升两级，以此激励百官互相监督。"话音未落，朝堂上已议论纷纷——支持者称此举可令贪官无所遁形，反对者忧虑此举会引发朝堂内耗、人人自危、诬告成风。两派争论不休，目光齐聚御座。',
                tags: ['court', 'work'],
                scene: 'hall',
                character: 'censor',
                category: 'regular',
                phase: 'regular',
                cooldownDays: 15,
                choices: [
                    {
                        text: '颁布举报令，重赏揭发者',
                        subtext: '权力+5 | 信息流+3 | 官员恐惧+2 | 朝堂分裂+1',
                        effects: { power: 5 },
                        hiddenEffects: { courtCorruption: -2 },
                        rippleEffects: {
                            intelFlow: 3,
                            officialFear: 2,
                            courtTrustSplit: 1,
                            loyalistAudienceChance: 0.04
                        },
                        consequence: '举报令一经颁布，御史台门前便排起了长队。三日之内收到检举信函数百封，其中不乏真凭实据的重大线索。信息量骤然暴增，御史台的官员日夜加班核查。然而暗流也随之涌动——官员之间互相猜忌，谁也不知身边的同僚是否正在写检举信。朝堂气氛变得微妙而紧张，政务效率反而有所下降。',
                        consequenceStyle: 'warning'
                    },
                    {
                        text: '小范围试行，仅针对要害部门',
                        subtext: '权力+3 | 信息流+1.5 | 官员恐惧+1',
                        effects: { power: 3 },
                        rippleEffects: {
                            intelFlow: 1.5,
                            officialFear: 1,
                            loyalistAudienceChance: 0.02
                        },
                        consequence: '您命许文正在户部、工部、兵部三个要害部门先行试点，设立密匣供官员匿名投书。一月之后，密匣中果然收到了不少有价值的线索，其中一封更直指某侍郎的隐秘贪行。虽然规模有限、尚不能全面铺开，但这扇窗口的打开已让一些隐藏在暗处的事情渐渐浮出水面了。许文正对试行效果颇为满意，只等天子首肯便扩大范围。',
                        consequenceStyle: 'success'
                    },
                    {
                        text: '婉拒此议，不设举报制度',
                        subtext: '权力-2 | 信息流-0.5 | 腐败压力不变',
                        effects: { power: -2 },
                        rippleEffects: { intelFlow: -0.5 },
                        consequence: '您沉吟片刻，缓缓摇头道："此议虽好心，但恐开诬告之门、乱朝纲之序，不予采纳。"许文正闻言默然，躬身退下时嘴角紧抿。朝中反对此议的官员暗自松了口气，而那些本想挺身举报的人也悄悄收回了手中的检举状。朝堂恢复了往日的平静，但这份平静之下，贪腐的暗流依旧在悄然涌动。',
                        consequenceStyle: 'info'
                    }
                ]
            }

        ]; // end return
    },

    hooks: {},

    cleanup: function() {
        console.log('GameEventsModule cleaned up');
    }
};

// 导出
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameEventsModule };
}