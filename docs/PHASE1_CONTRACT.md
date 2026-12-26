# 都市人生闭环契约

M2.4 的都市人生新局使用 v6、`contract=2` 与 `urban-v2`。既有 v6 的 `contract=1` 与 `urban-v1` 继续配对读取。增量定义见下文 M2.1 审计冻结，交付状态见[最新交接](../NEXT.md)。

**历史背景**　依据 [阶段指令](PHASE1_CORE_GAMEPLAY.md)、[M0](phase1/m0-method.md) 和 [验收标准](PHASE1_ACCEPTANCE.md)。tm78ue 续 tlauah，基准 f33614b。tovnsh 从 49cc4e5 锁定类型。M1 限内部开局与存读边界，M2 负责规则执行和 UI，验收前不开启。

r35 以 `phase1/integration` 的 `b4992b2` 为实际基线增补 M2.x 契约。已有 M1/M2 实现保持有效；当时新增的对象和接口均为待开发要求，不得把本文新增描述回写成 M2 已完成事实。

## 开局、快照与兼容

- 使用内部存档 version 6。现有 v1 仍按原路径读成 v2，v2 保持原规则，v4 仅修仙，3、5 和其他未知版本继续保护原档并拒绝覆盖（growth-mechanics.test.ts 已明确保护 5）。新格式让旧客户端走 unsupported，避免 v2 附加字段被旧客户端清洗。不升级外部世界卡。
- 仅新局 createGame 的显式 phase1Rules=true、内置 urban-life 创建钩子与 card 模块快照三者齐备才创建 v6。不得凭卡 ID、flags、模型输出、当前开关或存档缺字段推导权限。旧局无 life，禁止补写。v6 必须有 runId、完整开局快照、life，禁止 growth。缺项或非法组合拒绝读取，保留现有主备恢复和空档语义。未来版本不得回退旧备份覆盖。
- WorldState.life?: LifeState。life.contract=1，life.catalog='urban-v1' 对应不可变本地规则、机会、文案及动态故事表，life.stories:boolean 固定开局选择。静态内容取 worldSnapshot.module，动态内容按 catalog 查随包保留的版本，禁止直接取最新 story-events-live。未知目录进入只读 unsupported。旧规则仍按原注册表路径走。
- 本地规则用 (catalog,eventId,choiceId) 查找交易，禁止把新权限加入 ChoiceEffect、世界卡或 API。sanitizeEffect 和 decodeChoice 继续只处理旧效果。新局 pending 必须含本地生成的稳定事件与选择 ID，按冻结表及当前事实复核选项顺序和效果，缺失、重复、越权或清洗前后变化则拒绝。随机产生的选项保存抽取结果和抽后 rngState，恢复不重抽。模型只提供候选意图和叙事，不能自定 ID、效果、成本或奖励。API 失败回到同一本地待选。
- save.ts 的 decodeState 读写均走 decodeLife，phase1PayloadConsistent 核对待选与快照，preservesSubmittedEventPayload 在写入前另比对 life、待选和时间线。严格校验类型、唯一 ID、上限与引用，拒绝未知键、危险对象键、数组冒充枚举、溢出和截断。失败不消耗 RNG、不扣款、不写成功文案。GameSession 沿用串行、旧请求隔离及 meta-first 和 runId 防重。

### M1 实施边界

- src/core/types.ts 为共享类型。仅 src/scenarios/registry.ts 内置都市实例安装 Scenario.createLifeState(stories:boolean):LifeState，不在 withBuiltinScenarioExtensions 安装。compileWorldModule(urbanWorld) 即使同名也没有此能力。createGame 在显式 phase1Rules 且具备钩子时写 v6，禁止与 urbanProjectLive 混开。默认入口不切换。无 life 的旧局行为原样；其他版本携带 life 拒绝。
- src/core/life-contract.ts 导出 createLifeState(stories:boolean):LifeState 和 decodeLife(raw:unknown,turn:number):LifeState|null。初始目标 promotion、project，均为 available。ID 语法为小写英文字母起首，后接小写字母、数字或连字符，总长 1–60，拒绝原型键。解码负责结构，M2 规则表负责业务 ID 映射。since 不晚于当前回合，cooldown、pursuing 必填 due 且不早于 since，其他状态不得带 due。history 按 eventId 与 choiceId 组合防重。
- M1 在保存与恢复时核对 v6 的 card 模块、版本、局身份、待选原值与唯一 ID。未知目录和未来契约只读保护。M1 阶段没有交易执行入口。M2 必须先以 urban-v1 固定当前故事数据与生成算法，分发按 life.catalog 和 life.stories，老局仍走原逻辑，再开放 UI。禁止在未核对目录效果的待选上执行交易。

## 数据与本地接口

所有对象均为 JSON 纯数据。ID 为目录登记的短 ASCII 标识，最长 60 字符。计数为安全整数。未列为可选的字段不可缺省。默认值仅用于创建。

```ts
type LifeGoalStatus = 'available'|'pursuing'|'cooldown'|'expired'|'locked'|'achieved'
type LifeGoal = { id:string, status:LifeGoalStatus, since:number, due?:number, reason?:string }
type LifeState = {
  contract:1, catalog:'urban-v1', stories:boolean, goals:LifeGoal[],
  cash:number, debt:number, items:Record<string,number>, commitments:string[],
  work:'normal'|'overwork'|'resting'|'suspended', until?:number,
  history:{turn:number,eventId:string,choiceId:string}[]
}
type LifeCommand = {runId:string,turn:number,eventId:string,choiceId:string}
type LifeOffer = {id:string,label:string,needs:string[],costs:string[],risks:string[],goals:string[],blocked?:string}
type LifeCheck = {ok:true}|{ok:false,reason:string}
type LifeResult = {ok:true,state:WorldState}|{ok:false,reason:string}
interface LifeRules {
  decodeLife(raw:unknown,turn:number):LifeState|null
  offers(state:Readonly<WorldState>):LifeOffer[]
  check(state:Readonly<WorldState>,cmd:LifeCommand):LifeCheck
  resolve(state:Readonly<WorldState>,cmd:LifeCommand):LifeResult
  summary(state:Readonly<WorldState>):string[]
}
```

- 新局 goals 按目录初始化（至多 32 个，available、since=0），以现有职级、promoted、lead、partner 和角色关系为准，进展显示逐项条件，不另存进度副本。since 为进入状态的回合，due 为下次可申请或保底出现回合。reason 为公开原因 ID，锁定必填。时点范围 0 至 1000000。
- cash、debt 初始 0，范围 0 至 9999999，物品初始空、最多 32 种，每种 1 至 999999，用尽删除。承诺初始空，至多 16 个唯一 ID。work 初始 normal，无 until，其余状态必填恢复回合。history 初始空，仅记录不可重复的重大里程碑，目录上限 128 项，按回合排序，不能用可裁剪日志判断发奖。
- offers 和 check 共享条件，不消耗 RNG。resolve 先验证局、回合、待选与合法 ID，再 check，在副本一次结算原效果、交易、时间、经历与结局，拒绝时原状态不变。GameSession.choose 统一提交，手动主动入口在生成 pending 时加入合法选择，不覆盖既有待选。看海同一校验，跳过不可执行项。提交失败保留原待选。UI 仅展示已知成本、条件、目标和风险。

## 玩法与拒绝例

1. 准备项目积累 proven-skill，专业达到 50 才可申请评审。申请进入 pursuing，持续符合条件时最迟第二个可行动回合优先给机会，先于普通故事，同回合按 due、ID 排序。失去资格转 expired，补齐后重申。暂缓转 cooldown，两回合后可重申。新目录不沿用一次性晋升拦截。带队、合伙沿用 urban-lead、urban-partner 的职级和属性条件。接受后 achieved。明确签署互斥协议前展示关闭路线及原因，才允许 locked。保留主动离职与留任。
2. 项目预支增加现金和债务，后续回款检查债务。独家签约与留任互斥。购买工具扣现金并入库，使用后减少库存且改变准备条件。余额不足拒绝购买，不能仅发成功描述。借款须单独选择并提示偿还条件。承诺兑现移除 ID，重复提交拒绝。
3. 都市 health 表示精力。结算耗尽先进入 overwork，拦截通用陨落。允许休整并消耗一个月，恢复至可工作后回 normal。停职到期再评估，期间禁止签约。普通失败不直接死亡。数值在 M2 通过测试确定，禁止无条件回血。
4. summary 从 history、职级、目标、关系、资源、未清债务和既有世界事实取证，缺失不编造。summary 只负责展示，不再作为路线评分或奖励的事实来源。旧世界评分、继承和奖励队列保持独立；都市人生新规则使用下述结构化评价接口。

## M2.x 增补对象与边界

### 目标、机会、竞争与结果分层

以下类型表达语义和最小字段，具体字段名可在 M2.1 的实现契约中冻结；所有持久化对象必须是 JSON 纯数据，不得向 `LifeGoalStatus` 堆放机会与竞争状态。

```ts
type LifeOpportunity = {
  id:string, goalId:string,
  status:'offered'|'accepted'|'deferred'|'expired'|'missed'|'resolved',
  since:number, due?:number, causeIds:string[]
}
type LifeCompetition = {
  opportunityId:string, actorIds:string[], criteria:string[],
  outcome?:'player'|'other-actor'|'failed'|'abandoned', reason?:string
}
type LifeCauseRecord = {
  id:string, turn:number, eventId?:string, choiceId?:string,
  actorId?:string, kind:'choice'|'state'|'npc'|'opportunity'|'outcome',
  causeIds:string[], visibility:'public'|'rumor'|'hidden'
}
type LifeEvaluation = {
  routeId:'career'|'stable'|'independent',
  initiated:boolean, completion:number,
  factIds:string[], rank:'S'|'A'|'B'|'C'|'D', rewardTier:string
}
```

- `LifeGoal` 表示长期人生方向；`LifeOpportunity` 表示有时效的世界窗口；`LifeCompetition` 表示某次机会上的参与者、评价依据与结果；人生结局读取结构化结果，不读取未来隐藏计划。
- 原因 ID 只能引用已持久化的公开或授权内部事实。`visibility` 控制 UI 与 API 可见性，隐藏原因不得进入玩家上下文；结算时仍须能核验完整因果链。
- `LifeEvaluation` 必须由路线承诺、实际完成度、关系、资源、健康与未偿代价计算。三条路线具有相同评级上限，奖励档位读取事实，不保证无条件同酬。不得从 summary 文案或种子编造事实。

### 主动行动、世界机会与竞争裁决

- 学习、休息、经营关系、偿债等可重复行动可通过 `LifeOffer` 提供；评审、带队、合伙、独立创业等只有存在有效 `LifeOpportunity` 时才可进入待选。`withLifeOffers` 不得继续把全部合法职业命令无条件追加到每回合。
- 机会保底只保障 `offered`，不保障 `LifeCompetition.outcome='player'`。每个职业阶段提供一次正常竞逐，满足条件后最迟三个可行动回合出现；玩家拒绝后不反复推送。
- 竞争裁决读取专业、组织评价、竞争者进度、部门资源及玩家既有行为，并输出公开原因。失败必须进入补救、下一窗口或路线转向，不得通过重复等待把同一次失败刷成成功。
- 互斥机会须同时或在知情前提下先后出现，具有截止窗口；玩家选择后另一机会才关闭或转移。现有独家签约／留任属于承诺互斥，可直接复用，但不能冒充时间窗口型机会互斥。

### 三名 NPC 的最小自主行为

- 选取直属领导、同事、老朋友三名固定人物。现有 `Character`、好感、记忆和公开 `lastAction` 继续表达关系与可见事实；新增的计划和进度使用结构化、可序列化状态，不从叙事猜测。
- 每名 NPC 具有目标、当前计划、执行进度、行为条件和至少两种不依赖玩家帮助的阶段性归宿。玩家未参与时仍按固定种子和回合规则推进；玩家介入可以改变结果，但不是 NPC 成功的唯一条件。
- NPC 行为通过统一回合提交执行，存档恢复不得重复或漂移。UI 与 API 只获得角色有理由知道的公开结果或传闻，隐藏计划不得泄露。

### 版本与因果记录

- `WorldState.version=6` 是内部存档容器版本，`life.contract` 是都市人生契约版本，两者不得混同。
- 新增字段只能选择：向后兼容的可选字段与明确默认值解码，或提升 `life.contract` 并保留旧契约读取。禁止无版本说明地改变 `contract=1` 的键集合与语义。未知版本继续只读保护，不升级外部世界卡。
- 现有 `history` 继续承担重大里程碑与防重，不扩展成全量因果日志。新增因果记录必须能还原“选择 → 状态变化 → NPC／环境响应 → 结果”，并在保存、刷新、主备恢复后保持原因、顺序、可见性及幂等。
- M2.1 必须冻结新字段上限、解码规则、默认值、契约版本、文件归属及迁移测试。已有 v6 待选、RNG、备份、非法输入、主备恢复与跨世界拒绝测试不得降低标准。

### r35 当时的已实现与待开发边界

- **已实现并可复用**：v6 容器、worldSnapshot、catalog 冻结、现金、债务、库存、承诺、交易原子结算、目标状态、过劳与休整、待选恢复、事实 summary、旧规则隔离。
- **部分实现**：职业目标与优先出现、暂缓／重申、承诺互斥、非晋升命令、主动行动面板。它们不等于机会竞争、三主动路线或完整人生评价。
- **待开发**：独立机会对象、竞争与失败补救、三路线闭环、结构化路线评价、三名 NPC 自主计划、完整因果记录、12 组事件深度改造及双口径验收。

## M2.1 审计冻结(2026-12-23,差异与根因见 [PHASE1_M2_1_AUDIT.md](PHASE1_M2_1_AUDIT.md);本节为唯一权威冻结,取代此前未定稿)

### 复用与根因(确认)

已实现可复用:v6 容器、worldSnapshot、catalog 冻结、现金、债务、库存、承诺、applyLifeTransaction 原子结算、LifeGoal 状态机、过劳与强制休整、待选恢复(唯一选项 ID/RNG 冻结)、事实 summary(仅展示)、旧规则显式隔离、混配/未来契约只读保护、API 回退同权。部分实现(不等于新要求):优先出现、暂缓/重申、承诺互斥、非晋升命令。13 回合速通根因:withLifeOffers 无条件常驻追加、确定性评审、无机会对象、无竞争;修复走机会窗口与竞争,不抬门槛、不加冷却。现有评审失败已扣精力 4 并暂缓 2 回合,保留该代价。

### 版本(唯一确定,两种版本不并列待定)

- `WorldState.version=6` 容器与 `life.contract` 分开。旧 `(1,urban-v1)` 档**原样读写,不自动升级**;仅显式新局创建 `(2,urban-v2)`。混配 `(2,urban-v1)`、`(1,urban-v2)` 与 contract≥3 继续只读保护(补 contract=3 测试)。v6 pending/RNG/主备恢复语义不变;非 life 旧局完全隔离。

### contract=2 / urban-v2 新增对象(全部 JSON 纯数据;字段名、类型、默认、上限、公开性、解码拒绝如下)

```ts
// 机会:有时效的世界窗口。上限 16。public。
type LifeOpportunity = {
  id: string,              // opp-<slug>,ID 语法,≤60
  goalId: string,          // 引用 LifeGoal.id,必须存在
  stage: string,           // review|lead|partner|stable|independent
  status: 'qualifying'|'declined'|'offered'|'accepted'|'deferred'|'expired'|'missed'|'resolved',
  since: number,           // 出现回合,≤1000000
  windowTurns: number,     // 1–3,可行动回合窗口;出现非期限,只保 offered 不保底完成
  windowLeft: number,      // 剩余可行动回合,持久化;强制休整回合不计入,读档不漂移
  qualifiedWait: number,   // 条件已满足但窗口未开放的等待回合数(持久化)
  seenTurn?: number,       // 最近展示回合,未展示可缺;拒绝终止不再推送;再展示间隔≥2
  causeIds: string[],      // ≤8,引用 LifeCauseRecord.id,解码校验存在且 turn 不晚于本对象
}
// 竞争:一次机会的参与与裁决。上限 16。public(含公开原因)。
type LifeCompetition = {
  id: string, opportunityId: string,   // 引用机会,必须存在
  actorIds: string[],                   // player+NPC,1–8
  criteria: string[],                   // 评价维度 ID,≤8
  outcome?: 'player'|'other-actor'|'failed'|'abandoned',
  reason?: string,                      // 公开原因 ID;非 player 结果必填
  causeIds: string[],
}
// 路线结果(含独立路线,与 forced laid-off 区分)。上限 16。public。
type LifeOutcome = {
  id: string, routeId: 'career'|'stable'|'independent',
  competitionId?: string,               // 引用竞争,可缺(无竞争结果)
  result: 'achieved'|'partial'|'failed'|'abandoned',
  factIds: string[], causeIds: string[],
}
// 路线评价:三条路线各一条。上限 3。public;rewardTier 供桥接。
type LifeEvaluation = {
  routeId: 'career'|'stable'|'independent',
  initiated: boolean, completion: number,   // 0–100
  factIds: string[],                        // ≤32,只能引用已持久化 cause/outcome/fact ID
  causeIds: string[],                       // ≤16,同因果引用完整性
  rank: 'S'|'A'|'B'|'C'|'D',                 // 沿用现有 Rank 枚举
  rewardTier: 'S'|'A'|'B'|'C'|'D',          // 限定同枚举;多路线一次发奖,见桥接规则
}
// 因果记录:实际变更载荷+结果载荷,引用完整、防同回合环。上限 128,按 turn 升序。
type LifeCauseRecord = {
  id: string,              // cause-<turn>-<seq>,ID 语法,≤60
  turn: number,
  eventId?: string,        // 关联事件 ID,≤60,可缺
  choiceId?: string,       // 关联选择 ID,≤60,可缺
  actorId?: string,        // player 或 NPC id
  kind: 'choice'|'state'|'npc'|'opportunity'|'outcome',
  change: { path: string, before: number|string|boolean, after: number|string|boolean }[],
  // change 上限 16 项;path ≤120 字符
  result?: string,         // 结果载荷:状态/评价/结局引用,≤120
  causeIds: string[],      // ≤8,父因必须已存在、turn 不晚于本记录、不得自引用
  visibility: 'public'|'rumor'|'hidden',
}
// NPC 最小自主计划。上限 3(固定三名)。公开投影见下。
type LifeNpcPlan = {
  npcId: string, goalId: string, planId: string,
  stage: number,           // 0–3
  progress: number,        // 0–100
  dueTurn: number,         // 下次推进回合
  outcome?: 'achieved'|'settled'|'drifted',
  causeIds: string[],
}
```

解码:缺字段、类型不符、越上限、未知枚举、父因/opportunity/goal 引用缺失、乱序一律整档拒绝(fail-closed);旧 contract=1 键集合与语义不变。

### LifeStateV2 根键与创建默认值(新局显式构建,非派生)

- 沿用 v1 全部键:contract=2、catalog='urban-v2'、stories(开局选择)、goals(初始 promotion/project 均 available since 0)、cash=0、debt=0、items={}、commitments=[]、work='normal'、history=[]。
- 六数组新键,新局默认全空数组,逐键显式输入;M2.2 时空数组,M2.3 起新局按目录初始化 npcPlans:
  - opportunities: LifeOpportunity[] = []   // 上限 16
  - competitions: LifeCompetition[] = []    // 上限 16
  - outcomes: LifeOutcome[] = []            // 上限 16
  - evaluations: LifeEvaluation[] = []      // 上限 3,同分发奖稳定顺序 career→stable→independent
  - causes: LifeCauseRecord[] = []          // 上限 128,按 turn 升序
  - npcPlans: LifeNpcPlan[] = []           // 上限 3,固定三名;M2.2 空,M2.3 起初始化为三人计划
- 字段纪律:其余字段必填显式输入;可选默认一律缺席(不写 undefined 键);数组越上限整档拒绝。

### 机会状态补充

- 新增等待态 qualifying:条件满足但出现窗口未开放(qualifiedWait 从 0 开始计数);等待态 since 记资格回合,转 offered 重置为出现回合,windowLeft 在等待态为 0;seenTurn 在未展示前可缺席。
- offered 窗口初始化:windowTurns 1–3、windowLeft=windowTurns;主动拒绝记 declined 并终止(不再推送);到期/条件消失记 expired,错失记 missed——三者不混用。
- 容量过载处理(不死锁):causes 满 128 时,保留仍被引用与待触发链的记录,优先淘汰无引用且 visibility 非 hidden 的旧记录,淘汰本身不新增 cause;无可回收槽则保留已有链,暂停非必要新链,必要链在创建前预留结算空间;禁止运行时自写满载 cause 造成永久拒绝;opportunities/competitions/outcomes/evaluations/npcPlans 满时,先释放足够已结束无引用记录,无可回收槽则 createOpportunity 等返回 null 并写 cause,不卡局、不产生悬空引用。

### 三名固定 NPC(urban-v2 目录内置,行为不依赖玩家)

- **直属领导(现 npc-mentor 周主管)**:目标稳住部门业绩;计划培养提拔对象;每 4 回合按固定种子 progress+25;归宿二选一:提拔玩家或培养出竞对同事(部门平庸为第三归宿);投影:公开 lastAction/好感与传闻。
- **同事(npc-peer)**:目标完成项目晋升;与玩家同池竞争同一机会;归宿:晋升或离职;玩家不参与照常推进,部门资源影响裁决。
- **老朋友(npc-friend)**:目标维持旧谊;玩家多回合不互动则 progress 降;归宿:情谊保持或逐渐疏远。
无人推进规则:回合结算后对 dueTurn 到期者按 `state.rngState` 确定性推进,写 cause(kind:'npc');读档从结构化 plan 续推,不补推错过回合,planId+stage 幂等防重。可见投影:UI/API 只得 public/rumor(lastAction、传闻),hidden 计划不进玩家上下文。

### 主动行动与世界机会分流

可重复行动(学习/休息/经营关系/偿债)常驻 LifeOffer;评审/带队/合伙/独立创业须经 LifeOpportunity(offered)进入待选,`withLifeOffers` 不得再无条件追加职业命令。机会保底:条件满足后最迟 3 个可行动回合 offered(出现窗口≠完成期限);主动暂缓记 deferred,窗口内未接受记 missed(非主动),条件消失或超窗记 expired,拒绝终止后不再推送;强制休整回合不计入可行动回合;windowLeft 与 qualifiedWait 持久化,读档不漂移。竞争失败输出公开原因,进入补救、下一窗口或路线转向;路线结果写 LifeOutcome。独家/留任保持承诺互斥,不冒充时间窗互斥。

### 评价与奖励桥接(冻结接口)

```ts
// core/life-opportunity.ts(荔枝)
createOpportunity(state, spec): LifeOpportunity | null
  // 容量满(16)时返回 null 并写 cause,不卡局、不产生悬空引用
resolveCompetition(state, opp, actors): { competition, causes }
evaluateLifeRoutes(state: WorldState): LifeEvaluation[]
  // 入参为完整 WorldState:须读取关系(NPC 好感)、精力、资源与代价,不能只读 life
// scenarios/urban-npc.ts(荔枝)
advanceNpcPlans(state: WorldState): LifeCauseRecord[]   // 到期按 rngState 确定性推进
projectNpcVisibility(state: WorldState, plans: LifeNpcPlan[]): { npcId, text, visibility }[]
  // 只投影 public/rumor;hidden 记录的 id 与原因 ID 不得进入返回值
// 奖励桥接:rewardTier → endingRank(供 app ensurePreparedReward 与既有奖励队列)
bridgeRewardTier(evals: LifeEvaluation[], rank: WorldState['endingRank']): WorldState['endingRank']
  // 多路线一次发奖:按最高 completion 路线取 rewardTier,结局时发一次,幂等
```

评价读取路线承诺、完成度、关系、资源、健康与未偿代价;三路线同评级上限、非无条件同酬;meta-first 与 runId 防重不变;旧世界评分与继承不动。

### 文件归属

荔枝(实现):core/life-opportunity.ts、scenarios/urban-npc.ts、urban-life-v1.ts 及 phase1 测试;核心存读(save.ts/engine.ts/life-contract.ts)修改荔枝实现;评价奖励桥接荔枝实现。Codex:独立架构审查与回归验证,核心存读与桥接必审。薄荷:api-driver 及 UI/双宽度。types.ts、CONTRACT、AUDIT、NEXT 由荔枝统稿。

### M2.x 测试映射(12/6/4 为事件口径:12 组事件中 ≥6 组含延迟后果、≥4 组含机会互斥)

- M2.2:机会生命周期四分(offered/deferred/missed/expired)、出现≤3 可行动回合、拒绝终止不再推送、休整不计可行动、读档窗口不漂移、行动/机会分流、三路线原生新局各一链、混配/contract=3 只读、v1 原样读写、存读/RNG/主备、evaluateLifeRoutes 入参含关系与精力、rewardTier 桥接与一次发奖幂等、旧档隔离。
- M2.3:竞争裁决与失败补救、三名 NPC 无人推进与读档防重、因果引用完整与防环、可见投影不含隐藏原因、竞对上位改变机会、容量满不卡局。
- M2.4:九策略 100 回合观察口径(事业完成率≥80%)、理想区间冻结、十二组事件回归(≥6 延迟、≥4 互斥)、双口径与 M0 对照一致。

## 文件边界与验收（M1、M2 历史分工）

M1 茉莉负责本文件、src/core/types.ts 和 NEXT.md。荔枝按此接口实现 src/core/{save,life-contract,engine}.ts、src/scenarios/registry.ts 和 src/phase1-contract.test.ts。薄荷只读验收。测试覆盖非法数量、重复 ID、旧局、冒名卡、未知目录、待选与 RNG 往返。独审后跑 npm test、npm run build、git diff --check，保留 461 项原测试。以下为 M2 的文件归属预案，未派工。荔枝主开发，薄荷负责界面与独立验证，茉莉审核整合。任何人不得独自验收自己的实现。未列文件先协调。

| M2 预案 | 允许修改 | 测试 |
|---|---|---|
| A 荔枝 | src/core/{engine,session,local-driver,api-driver,life-runtime}.ts | src/phase1-runtime.test.ts |
| B 荔枝在 A 后接入，茉莉复核 | src/scenarios/urban-life-v1.ts | src/phase1-urban.test.ts |
| C 薄荷在 A 后执行 | src/ui/{app.ts,style.css,timeline-view.ts} | src/phase1-ui.test.ts |

禁止跨区改契约、旧故事库、世界卡协议或基准。M2.x 的新增文件归属由 Kimi 在 M2.1 后登记，Codex 负责独立架构审查。M3 由非作者复核，按 M0 配对种子和可见策略记录主动入口映射，分列达成、退场、进行中、意外死亡与过劳，并执行 [PHASE1_ACCEPTANCE.md](PHASE1_ACCEPTANCE.md) 的双口径、因果、NPC 与路线评价验收。保留制作人验收，禁止直接发版。
