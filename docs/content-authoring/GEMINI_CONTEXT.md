# Simulation Game 离线内容创作总文档（Gemini 独立上下文）

- **源码基线**：`1be2e2e2a93f94d7a1394a31167a5e8e31e28f79`
- **资料日期**：2026-12-18
- **用途**：本文件可单独上传给无法访问 Git 仓库的外部模型。它整合产品定位、当前字段规范、三个世界的完整事件库存/人物/路线和内容待办。
- **边界**：只用于提出内容草案；不能直接发布、改引擎、改权威规则或改写已有 ID/flag 语义。资料以基线源码为准，未来变化必须同步维护。

## 1. 项目是什么

Simulation Game 是以模拟流、无限流、文字 Roguelike 为核心的开放式世界模拟游戏基座。目标体验：插卡即玩、无 AI 也能完整游玩、人物拥有独立人生、世界变化和历史持续影响未来、跨局积累评价/天赋/装备/成就。

它不是 AI 聊天软件、纯随机事件游戏或全量社会仿真器。分工是：世界负责运行，人物负责生活，规则负责裁决，叙事系统负责呈现，AI 负责可选增强。玩家负责生活和选择，不负责创造世界接下来的一切。

**设计原则**：Local First、AI Optional、Data Driven、Graceful Degradation、Gameplay First、Content Driven；v1.5 进一步强调 World Autonomy（世界自主性）、Causality First（因果优先）、Narrative Independence（叙事独立）、Player Agency（玩家主体性）、Progressive Detail（渐进式叙事）。这些是方向；其中大量能力仍是规划，不能据此假定已有调度器、资源系统或 NPC 自主行动。

**当前已实现的主要能力**：

- 本地与 API 双模式；`local` 可独立完成一局；API 失败回退本地。
- 固定四维属性、寿命、阶段、flags、记忆、NPC 好感/目标/最近行动。
- 本地事件池前置条件、权重、`once`、近期避重、事件与选项效果。
- 基于时间线的动态事件权重（未经历优先、重复递减、近期降权），`sect-invite` 加入宗门后不再重复触发。
- 组合式事件原型「同道求助」（代码侧 `buildDynamicEvents`/`resolveDynamicEvent`）：从存活同行者中按目标类别生成不同动机、选项与后果，pending 读档不重抽。
- 隐藏分支/immediate 隐藏结局、世界规则、社会指标与按身份缩放的社会影响。
- 修仙静态人物模板与运行时状态隔离、生命周期一致性（已故/寿终人物不再破境回血或被效果覆盖死亡状态）、组合式人物生成（`core/character-gen.ts`，固定 5 次抽样 + 权重/兼容校验，4 位固定涌现人物后可生成 1 名游历散修）、目标/性格效用驱动的年度行动（`proposeCompanionYearlyAction`）和代码侧运行时事件参与门槛（`Scenario.canPresentEvent`）；苏晚晴共享传承后续事件「青灯拆篇」（`inheritance-study`）。
- 时间单位周/月/季/年，看海自动推进/暂停/倍速，手动待选持久化。
- 自由行动：规则层按行动类别、属性、世界铁律和种子判定；AI 只负责意图与叙述。
- 结局评级（S–D），跨局天赋/装备/合成/星尘/奖励队列；存档三态与备份。
- 世界卡协议 `schemaVersion: 2`：背景、世界书、阶段、属性标签、静态 NPC、事件池、隐藏分支、起点 flags、依赖。
- 三个内置世界：《缥缈仙途》《都市浮沉》《边陲佣兵》。
- H1-lite 可选本地事件 AI 叙事增强：关闭/手动/自动，默认手动；只在本地手动事件或看海最近一回合按需/自动增强；自动不看海；不阻塞选择/推进；旧响应丢弃；失败回退本地；可切换本地原文。只改叙事正文，不改事件 ID、选项、权威效果或随机数。它不是 HybridDriver。

**规划中/未实现（不能当作现存字段）**：

- 世界自主性、通用事件调度器、事件实例层、完整混合驱动/高保真模式。
- 独立数值资源/货币/物品栏/装备定义、独立于阶段的身份/职位/门派、多成长轨道。
- 事件级延迟/冷却/优先级/互斥/链 ID、事件包组合与版本约束。
- 通用 NPC 自主行动/年度演化（当前只有修仙有专属年度演化）、独立记忆系统。
- 任意自定义结局触发、评分权重、称号池、时间/行动规则。
- C1 正式内容规范、C2 链设计、C3+ 完整内容阶段仍未正式交付；本文件不是它们的验收记录。

## 2. 当前可写的创作字段

### 2.1 事件（`ScenarioEvent`）

- 必填：`id`、`title`、`narration`、`weight`、`choices`。
- 限制：事件池 ≤250；标题 ≤120 字；叙事 ≤8000 字；权重 0.01–10000（导入缺省为 1）；选项 1–12 个；选项 `label` ≤300，`outcomeText` ≤2000。
- 可选事件条件：`minRealm`、`requiredFlag`、`excludedFlag`、`once`、`requirement`。
- `requirement` 实际支持：`minRealm`、`maxRealm`、`minAge`、`maxAge`、`dead`、`stats`（只是最低值）、`society`（只是最低值）、`requiredFlags`、`excludedFlags`（各 ≤20）、`requiredTraits`（≤20）。
- **没有**：选项级 requirement、事件冷却/延迟/优先级/互斥、`outcomes`、`items`、`minTurn`、`worldState`、随机概率条件、NPC 好感/关系作为条件、`requiredMemory`。
- 内置代码世界可用 `Scenario.canPresentEvent` 检查人物存活（修仙 `old-friend` 检查莫老樵，`rival-duel`、`cave-return`、`sect-exam`、`inheritance-study` 检查苏晚晴存活且未坐化）；该钩子与组合式人物生成都属于代码侧能力，不属于世界卡 JSON，外部卡不能声明 NPC 存活条件或随机人物模块。

### 2.2 选项效果（`ChoiceEffect`）

- `stats`：只能 `health`/`spirit`/`comprehension`/`mindset`；世界卡单项 -20 至 20（内置修仙存在合法 -25 历史效果）；总值裁剪 0–100。
- `lifespan`：-10 至 20；总寿命至少 1。
- `addMemory`：≤120 字符；追加玩家记忆。
- `setFlag`（单个） / `setFlags`（≤8 个）：只写不删；不能清除。
- `society`：`stability`/`prosperity` 基础 -20 至 20；按社会地位倍率缩放，最终 0–100。
- `npcEffects`：≤6 个；每项 `npcId`、可选 `affinity`（-20 至 20，结果裁剪 0–100）、`memory`（≤120）、`lastAction`（≤120）。
- `setStage`：直接设置当前世界有效阶段索引（0–阶段数-1）。

没有物品/资源/清除 flag/删除记忆/改 NPC relationships/随机结果字段。

### 2.3 隐藏分支 `HiddenBranch`

- `id`、`title`（≤120）、`narration`（≤800）、`requirement`、可选 `reward`、`rankBonus`（0–500）、`secretTitle`（≤120）、`ending`（只能是 `immediate`）。
- 条件满足时自动解锁；**immediate** 表示条件达成即结局，优先于普通死亡/寿终/最高阶段；普通分支是隐藏机缘奖励。
- 奖励可含属性、寿命、flags、记忆、NPC 效果、阶段、社会指标；不能改评分权重/称号池。
- 引擎自动写入 `secret:<分支 ID>`；不要手写这个前缀。

### 2.4 世界规则

```json
{
  "taboo": ["只是提示文本，不会自动执行"],
  "constraints": [{
    "id": "rule-id",
    "description": "规则说明",
    "message": "触犯提示",
    "forbiddenFlags": ["..."],
    "forbiddenKeywords": ["..."],
    "unless": { "minRealm": 2 },
    "penalty": { "stats": { "health": -15 }, "addMemory": "..." }
  }]
}
```

- `constraints` 对事件选项文本/待写入 flags 和自由行动文本做检查；`forbiddenKeywords` 是字符串包含，不是正则。
- `unless` 是条件例外。违规时正向效果被惩罚替换；实际只结算惩罚中的 `stats`、`lifespan`、`society`、`addMemory`。
- `taboo` 只用于提示，不等于自动约束。

### 2.5 世界卡/NPC 限制

- `format: "simulation-game/world"`，`schemaVersion: 2`；`contentVersion` 1–1e9；`background` ≤8000；`realms` 2–12 项；`socialRanks` 2–12 项；`npcs` ≤20；`lorebook` ≤1000；`eventPool` ≤250；`hiddenBranches` ≤60；`worldRules.constraints` ≤40；`dependencies` ≤10 个世界 ID（只检查存在，不是事件包组合）。
- 属性必须 3–4 项，key 只能是固定四键；**只能改标签/描述，不能新增属性机制**。内置世界都使用四项。
- 世界卡 NPC 字段：`id`、`name`、`age`、`goal`、可选 `affinity`、`traits`、`lastAction`。只有静态数据；没有 `realmIndex`/`stats`/`relationships`/自主行动作者字段。
- 普通世界卡 NPC 编译后基础属性沿用世界 `initialStats`，寿命取 `max(initialLifespan, age+1)`，阶段 0；不会自动年度演化。当前只有专属代码世界《缥缈仙途》拥有年度演化、涌现 NPC 和 `relationships`。
- 世界书 (`lorebook`) 用于 API 提示，不是本地事件触发条件；H1-lite 默认不会发送全部世界书。
- ID 规则：安全 ID `[a-zA-Z0-9_-]{1,80}`；事件池内唯一、选项事件内唯一、NPC 世界内唯一；玩家 ID 固定为 `player`；不得重命名/复用现有 ID 或 flag。

### 2.6 世界规则/字段的真实边界

- 当前没有资源系统：**不能**写“金币/灵石/物品栏/数量/所有权/交易”；文本里的符纸、充电宝、遗物只是叙事，不能假设有物品实体。
- 没有结构化身份：`sect-member`、`job` 等只是 flag，不是独立身份/职位。
- 没有通用的 NPC 自主行动；修仙年度演化是特例。
- 没有事件调度器；链只能靠事件 A 写 flag、事件 B 的 requiredFlag/requirement 读取，再加 `once` 防重复。
- 没有“进入候选池后必在下一回合出现”的保证，也没有显式冷却/错过期限。
- NPC 好感/关系不能作为事件触发条件；`npcEffects` 只能写入好感/记忆/最近行动。

## 3. 内容质量与事实规则

- 呈现一个正在运行的世界，而不是每段都追求小说式高潮；允许平淡、直接、琐碎、不完整。
- 人物按身份、利益、目标和已知信息行动；不要凭空让 NPC 知道秘密或未来。
- 不替玩家决定感受、价值判断或尚未选择的行为；叙事文本不得改变已确定事实/规则。
- 避免修辞堆砌、刻意象征、机械悬念、模板化对白和无实际价值的描写。
- 不泄露未揭示的隐藏分支/未来条件；H1-lite 的上下文只含公开世界、时间、玩家阶段、与事件文本相关的公开人物/已知记忆、过去历史。
- 每个 flag 应有来源和消费者，或明确标记为记录/预留；没有来源的 requiredFlag 会导致不可达。
- 选项失败/退出状态要可读；重要的分支选择要保留替代路线。

## 4. 《缥缈仙途》（`cultivation`）

### 4.1 世界与玩家

- **设定**：凡人散修从山村踏上求仙路，经青云宗、坊市/青石镇、古修洞府、心魔与雷劫求长生。当前没有独立世界卡/世界书；由专属代码场景和事件文本构成。
- **简介**：从凡人散修起步，在宗门倾轧、雷劫心魔间求一线长生。
- **玩家**：`player`，无名散修，16 岁，寿命 80，阶段 凡人（0）；属性（气血/灵力/悟性/心性）= 80/30/50/50；特质 勤恳、谨慎。
- **阶段**：凡人 → 炼气 → 筑基 → 金丹 → 元婴 → 化神。`autoBreakthrough: true`，跨年自动突破（灵力≥45、气血>15 时尝试）；手动突破也可用，消耗灵力。
- **世界规则**：
  - `taboo`：凡人不可御空/呼风唤雨；未得传承不可凭空知晓上古禁制；重伤不可强渡大劫（提示性）。
  - `mortal-flight`：关键词 凡人御空/御剑飞行/凭空飞行/踏空而行；例外 minRealm2；惩罚 气血-15 + 记忆。
  - `forbidden-tribulation`：禁止 flags `thunder-tempered`/`inheritance`；关键词 强行渡劫/硬抗天雷；例外 health≥25；惩罚 气血-25、心性-8 + 记忆。
- **初始 NPC**：
  - `npc_su` 苏晚晴，17 岁，目标“成为青云宗内门弟子”，特质 好胜/重情，好感 50；与莫老樵关系 55。
  - `npc_mo` 莫老樵，61 岁，目标“守着山门看尽人来人往”，特质 豁达/健谈，好感 50；与苏晚晴关系 55。
- **涌现模板**：`npc_liu` 柳青禾、`npc_zhao` 赵铁山、`npc_bai` 白芷、`npc_shen` 沈砚；跨年后按概率加入（最多 4 个，角色总数受上限约束），初始关系值 50。
- **年度演化**：NPC 年龄增长；寿命耗尽坐化；好感≥60 可能送灵丹（玩家气血+8，NPC 好感+3，写记忆）；好感≤30 可能散播流言（玩家心性-6，写记忆）；NPC 可自主破境（灵力≥40，阶段+1，寿元+30）；玩家/NPC 阶段差会令好感缓慢漂移 1；NPC 两两关系随机 ±1，跨 75/25 写入 `bond:<id>:<id>`/`rift:<id>:<id>`。这些都是当前引擎专属逻辑。

### 4.2 修仙全部事件（15）

- `herb-valley`（灵药谷奇遇，w3）：`sneak` 灵力+15/气血-5 + 记忆；`fight` 灵力+10/气血-20/心性+8；`leave` 心性+2。
- `sect-invite`（宗门招新，w2）：`join` 灵力+12/心性+5/寿元+5 + `sect-member` + 社会稳定+2；`refuse` 悟性+6。
- `inner-demon`（心魔滋生，w2，minRealm1）：`meditate` 心性+12/悟性+5/灵力-5；`force` 气血-25/灵力+10/心性-8。
- `ancient-cave`（古修洞府，w1，minRealm2）：`explore` 灵力+20/悟性+10/气血-5 + 记忆（不设入口 flag）；`seal` 心性+5 + `cave-secret`。
- `cave-return`（重返洞府，w3，minRealm2 + `cave-secret`，once）：`open` 悟性+15/灵力+15 + `inheritance` + 记忆；`share` 悟性+8 + `shared-inheritance`。
- `inheritance-study`（青灯拆篇，w3，minRealm2 + `shared-inheritance`，once，需 `npc_su` 存活且未坐化）：`cross-check` 悟性+8/灵力+6/心性+3 + `inheritance-studied`，苏晚晴好感+4/记忆/最近行动；`split-work` 悟性+5/灵力+10 + `inheritance-studied`，苏晚晴好感+2/记忆/最近行动；`keep-core` 灵力+12/心性-2（不写 `inheritance-studied`），苏晚晴好感-3/记忆/最近行动。
- `world-event`（天地异象，w1）：`listen` 悟性+12/灵力+8 + 社会民生+3；`cultivate` 灵力+14/心性+3；`fly` 灵力+12/气血+2 + 记忆“初次御剑飞行”（文本涉及御剑，注意与 `mortal-flight` 的语义边界）。
- `old-friend`（故人来访，w2）：`drink` 心性+6/悟性+4 + 记忆；`decline` 灵力+6/心性-3。
- `rival-duel`（同门论剑，w2，minRealm1 + `sect-member`）：`accept` 气血-8/心性+6/悟性+4；`yield` 心性+4。
- `tribulation`（雷劫将至，w3，minRealm3 + `inheritance`，once）：`face` 气血-15/灵力+20/心性+8 + `thunder-tempered` + 社会稳定+3；`array` 气血-5/灵力-8/心性+3。
- `market-day`（坊市晨雾，w3）：`buy` 灵力+3/心性+2 + 记忆；`browse` 悟性+4；`leave` 心性+1。（没有物品系统）
- `mountain-rain`（山雨夜话，w2）：`read` 悟性+5/灵力+2；`sleep` 气血+5/心性+2；`repair` 气血+2/心性+3 + 记忆。
- `sect-duty`（外门当值，w2，minRealm1 + `sect-member`）：`report` 心性+3 + `sect-strict`；`let-go` 心性+2/悟性+1 + `sect-kind`；`inspect` 悟性+3 + `heard-poor-disciple`。
- `sect-exam`（宗门大比，w1，minRealm2 + `sect-member`，once）：`fight` 气血-10/悟性+5/心性+5 + `sect-tournament`；`watch` 悟性+6。
- `refugees`（流民入城，w2）：`help` 气血-3/心性+3 + 社会民生+3/稳定+2 + 记忆；`call` 悟性+2 + 社会稳定+3/民生+1；`leave` 心性-1。
- `night-sword`（夜半剑鸣，w1，minRealm1）：`listen` 悟性+4/心性+2；`draw` 气血+2/悟性+2/心性+1 + 记忆。
- 后续扩充 24 个（凡人 `mortal-labor`/`roadside-tomb`/`beggar-alms`/`broken-umbrella`；修炼 `bottleneck`/`night-cold-pond`/`dream-wander`/`sword-rust`；游历 `caravan-escort`/`wolf-trail`/`ferry-crossing`/`traveler-news`；宗门 `sect-meal`/`sect-night-watch`/`sect-library`/`sect-rival-taunt`/`sect-elder-advice`；人际 `old-friend-letter`（莫老樵存活）/`su-sparring-note`（苏晚晴存活，消费 `sect-tournament`）；机缘 `beast-cub`/`spirit-vein`（once）/`hermit-hut`（once）；局势 `bandit-raid`；岁月 `aging-mortal`（minAge40））。另有动态原型 `companion-request`（同道求助，按参与者目标类别实例化）。

### 4.3 修仙隐藏分支与 flag

- `sword-heart`（剑心通明）：`sect-member` + mindset65/comprehension55 + minRealm1；奖励 悟性+8/心性+5、`sword-heart`、记忆；rankBonus45；非 immediate。
- `reincarnate`（轮回逆命，immediate）：`dead:true` + mindset55；奖励 心性+10、`reincarnated`、记忆；rankBonus80。
- `ascend`（白日飞升）：minRealm5 + spirit60/mindset60；奖励 `ascended`；rankBonus60；非 immediate。

主要 flag 消费者：

- `sect-member` → rival-duel / sect-duty / sect-exam / sword-heart。
- `cave-secret` → cave-return。
- `inheritance` → tribulation；同时是 forbidden-tribulation 禁止 flag。
- `thunder-tempered` → forbidden-tribulation 禁止 flag（无正向后续）。
- `shared-inheritance` → `inheritance-study`；`sect-tournament` → `su-sparring-note`；`inheritance-studied`、`sect-strict`、`sect-kind`、`heard-poor-disciple`、`sword-heart`、`reincarnated`、`ascended` 当前无普通事件消费者（多为记录/隐藏分支标记）。

### 4.4 修仙主要路线与缺口

- 宗门线：`sect-invite:join` → `sect-member` → 三个宗门事件 → `sword-heart`。
- 洞府线：`ancient-cave:seal` → `cave-return`（once）→ `open` → `inheritance` → `tribulation`（once）。
- 秘密/独享/共享：`cave-return:open` vs `share`；`share` 目前没有后续。
- 缺口：`inheritance-study` 已补齐共享传承第一步；后续“外门风声”需先定义真实信息来源，“分道或同契”需关系/契约模型；另有宗门当值三标记、`sect-tournament`、`thunder-tempered` 后续及洞府链可发现性待完善。

## 5. 《都市浮沉》（`urban-life`）

### 5.1 世界与玩家

- **设定**：沿海大城市，项目制公司，季度评审决定资源与晋升；职场生存与从新人到合伙人的城市生活。
- **背景**：你在沿海大城市的一家公司入职。房租、业绩、人情与选择，都会影响你在这里能走多远。
- **玩家**：`player` / 林舟，24 岁，寿命 65（标签“人生”），阶段 职场新人（0）；属性（精力/人脉/专业能力/心态）=70/35/45/55；特质 细心、要强。
- **阶段**：职场新人 → 业务骨干 → 部门主管 → 合伙人；`allowBreakthrough:false`，阶段由事件 `setStage` 推进。
- **社会层级**：普通职员 → 中产 → 管理层 → 行业精英；评级 modern。
- **世界书**：公司（项目制、季度评审）与城市（节奏快、机会压力）两条。
- **世界规则**：`taboo` 为“伪造履历”“篡改报表”（提示性）；`urban-fraud` 约束关键词“伪造学历”“篡改报表”，惩罚心态-5 + 记忆“做了违背职业底线的事”，无例外条件。
- **NPC**：`npc-mentor` 周主管，38 岁，目标“带好新人，稳住部门业绩”，特质 务实/严格，好感 55，最近行动“在会议室准备季度汇报。” 林岚只在文本/记忆中，**不是 NPC 实体**。

### 5.2 都市全部事件（8）

- `urban-overtime`（加班夜，w4，可重复）：`stay` 精力-4/专业+5/心态-1 + `proven-skill`；周主管 好感+3、记忆“见过你在加班夜赶完方案”、最近行动“注意到你留到最后。”；`leave` 精力+3/心态+2；`ask` 精力-1/人脉+2/专业+2；周主管 好感+2、最近行动“被你请去把关方案。”
- `urban-dinner`（部门团建，w3，可重复）：`join` 人脉+5/精力-2 + `networked`；`early` 心态+2/精力+2。
- `urban-review`（晋升评审，w2，once；`proven-skill` + 专业≥50）：`apply` 专业+3/精力-2 + `promoted` + setStage1；`wait` 心态+1。
- `urban-lead`（带队机会，w2，once；minRealm1 + `promoted`）：`take` 人脉+4/专业+2/精力-3 + `lead` + setStage2；`decline` 专业+2/精力+1。
- `urban-partner`（合伙邀请，w2，once；minRealm2 + `lead` + 人脉≥45/专业≥60）：`accept` 心态+3 + `partner` + setStage3；`stay` 精力+2。
- `urban-restructure`（部门调整，w2，once；minRealm1，排除 `networked`/`restructure-done`）：`accept-package` 精力+2/心态+2 + `laid-off`/`restructure-done`；`stay` 人脉+1/心态-2 + `restructure-done`。
- `urban-restructure-referral`（并组之后，w2，once；minRealm1 + `networked`，排除 `restructure-done`）：同样有 `accept-package`/`stay`；`apply-transfer` + `restructure-done`/`transfer-applied` + 记忆“通过团建认识的林岚申请转去产品组，等候答复。” 林岚和充电宝是文本人物/道具，不是实体。
- `urban-handover`（一张交接单，w3，once；`transfer-applied`，排除 `laid-off`/`partner`/`transfer-closed`）：`take` 精力-3/人脉+2 + `transfer-closed`/`joined-product` + 记忆；`withdraw` 心态+2 + `transfer-closed` + 记忆。

### 5.3 都市隐藏分支与路线

- `urban-partner-ending`（合伙人之路，immediate）：minRealm3 + `partner`；奖励记忆“成为团队合伙人。”
- `urban-exit-ending`（离开写字楼，immediate）：`laid-off`；奖励记忆“离开了写字楼。”
- 晋升线：`urban-overtime:stay` → `proven-skill` → `urban-review:apply` → `promoted` → `urban-lead:take` → `lead` → `urban-partner:accept` → `partner` → immediate 结局。
- 内推线：`urban-dinner:join` → `networked` → `urban-restructure-referral:apply-transfer` → `transfer-applied` → `urban-handover`。
- flag 消费者：`proven-skill`→review；`networked`→referral（且普通调整排除它）；`promoted`→lead；`lead`→partner；`partner`→ending/handover 排除；`laid-off`→ending/handover 排除；`restructure-done`→两版调整排除；`transfer-applied`→handover；`transfer-closed`→handover 排除；`joined-product` 当前无消费者。
- 缺口：林岚不是 NPC、`joined-product` 无后续、周主管关系后无内容、早退线缺组织差异、事件池小；没有企业/财务/资源系统。**候选：产品组后续/林岚实体化（需单独审查）、周主管关系线。**

## 6. 《边陲佣兵》（`fantasy-adventure`）

### 6.1 世界与玩家

- **设定**：王国边境旧路荒废，遗迹与流民常见；灰石镇佣兵营地按巡逻、护商和遗迹委托记录职级，玩家背旧剑求名。
- **背景**：王国边境的旧路早被荒草覆盖，遗迹与流民都不少见。你背着旧剑，来到灰石镇佣兵营地，决定在这里闯出自己的名字。
- **玩家**：`player` / 艾德，19 岁，寿命 60（标签“生命”），阶段 流浪佣兵（0）；属性（生命/战技/洞察/意志）=75/45/40/50；特质 警觉、实干。
- **阶段**：流浪佣兵 → 注册佣兵 → 资深佣兵 → 佣兵团长；`allowBreakthrough:false`，由 `setStage` 推进。
- **社会层级**：无名佣兵 → 边境佣兵 → 资深佣兵 → 佣兵团长；评级 fantasy。
- **世界书**：灰石镇佣兵营地（巡逻/护商/遗迹，按任务记录职级）；边境遗迹（机关、旧时代守卫、值钱遗物）。
- **世界规则**：`taboo` 为“背弃誓约”“出卖同伴”（提示性）；`fantasy-oath` 约束关键词“背弃誓约”“出卖同伴”，惩罚意志-5 + 记忆“做了背弃誓约的事”，无例外条件。
- **NPC**：`npc-captain` 格里姆，41 岁，目标“带佣兵团在边陲活下去”，特质 寡言/可靠，好感 50，最近行动“在营帐里修补旧甲。”

### 6.2 西幻全部事件（9）

- `fantasy-patrol`（边境巡逻，w4，可重复）：`track` 洞察+4/生命-3 + `scouted`；格里姆 好感+2、记忆“听你汇报了巡逻发现”、最近行动“听你汇报巡逻发现。”；`report` 意志+2/战技+1；`rest` 生命+4。
- `fantasy-loot-disposition`（石廊余物，once，需 ruin-loot，排除 loot-decided、loot-reviewed）：keep 保留、hand-over 上交、lose 换药救人。均写 loot-decided，保留写 loot-kept，后两者写 loot-gone 和各自的 loot-handed 或 loot-lost。
- `fantasy-loot-held` 与 `fantasy-loot-gone`（纹盘对证与空手说廊，均 once）：需 ruin-loot、loot-decided 和对应的持有或无物标记。两版互斥，均可 recall 口述（洞察 +1）或 leave 退出。仅持有版可 present 出示后收回（洞察 +2）。均写 loot-reviewed 并关闭核对。
- `fantasy-ruins`（遗迹入口，w3，once，`scouted`）：`enter` 洞察+3/生命-5 + `ruin-loot`；`mark` 洞察+1/意志+2。
- `fantasy-trial`（佣兵考核，w2，once，`scouted` + minRealm0 + 洞察≥45）：`pass` 生命-2/战技+2 + `ranked` + setStage1；`defer` 意志+1。
- `fantasy-captain`（副团长考验，w2，once，`ranked` + minRealm1）：`accept` 战技+3/生命-3 + `trusted` + setStage2；`decline` 生命+2/洞察+1。
- `fantasy-legend`（团长之位，w2，once，`trusted` + minRealm2 + 洞察≥50/意志≥55）：`lead` 意志+4 + `captain` + setStage3；`step-back` 生命+2。
- `fantasy-oath-break`（旧路来客，w2，once，minRealm1）：`take-coin` 战技+1/意志-4 + `oath-broken`；`refuse` 意志+2；格里姆 好感+2、最近行动“听你报告了陌生人的来意。”

### 6.3 西幻隐藏分支与路线

- `fantasy-captain-ending`（佣兵团的旗帜，immediate）：minRealm3 + `captain`；奖励记忆“成为佣兵团长。”
- `fantasy-oath-ending`（背誓者，immediate）：`oath-broken`；奖励记忆“背弃了佣兵誓约。”
- 正常成长：`scouted` → `ranked` → `trusted` → `captain` → immediate ending。
- 遗迹支线：`scouted` → `fantasy-ruins:enter` → `ruin-loot`（进入遗物处置）。
- 背誓支线：`oath-broken` → immediate ending。
- 缺口：只有格里姆一个 NPC；无宏观事件；8/9 事件 once；没有金币/背包/装备/物品/营地成员实体；`oath-broken` 立即结局，不能假定结束后还能继续。**候选：营地关系线。**

## 7. 共同待办与优先级

1. **修仙：共享传承后续第二/三步（C2 候选）**。`inheritance-study`（青灯拆篇）已实现；“外门风声”需先定义信息传播来源，“分道或同契”需先评估关系/契约表达，不要直接堆固定事件。
2. **修仙：宗门当值/大比/雷劫标记后续**。补齐 `sect-strict`、`sect-kind`、`heard-poor-disciple`、`sect-tournament`、`thunder-tempered` 后续；注意不要破坏既有隐式/明确语义。
3. **都市：`joined-product` 后续 / 林岚实体化**。林岚实体化会增加世界卡 NPC 数据，需单独立项；可先写不需要新 NPC 的产品组后续。
4. 西幻遗物已验证单件物证的去向。多物品交易仍需另行评估。
5. **通用**：缺少调度/冷却/延迟/概率/资源系统/NPC 好感条件时，先记录需求；不要为了剧情编写非法字段。C0 的历史都市“6 事件/networked 死标记”已过时；当前源码已是 8 事件且 `networked` 已消费。

## 8. 外部模型输出格式

```text
世界：...
来源：作者固定 / 组合情境 / 人物行为 / 历史后续 / 世界变化 / AI 候选
拟新增事件 ID：
关联人物 ID：
触发条件：...
读取 flags：
写入 flags：
选择：ID / label / outcome / effect / failure-exit
后续/互斥：
需要的新引擎能力（如有）：...
```

提交前检查：

- 不改/复用现有 ID 或 flag；不发明字段。
- 每个必需 flag 有可达来源；每个新增 flag 有消费者或明确记录用途。
- 有条件/无条件对照和失败退路；固定种子可验证。
- 不替玩家决定感受/行为；不泄露隐藏未来；人物行为符合目标/利益/已知信息。
- 需要引擎能力时明确标注，不把规划项写成已经存在。
