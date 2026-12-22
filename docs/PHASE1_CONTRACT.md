# 都市人生闭环契约

依据 [阶段指令](PHASE1_CORE_GAMEPLAY.md) 和 [M0](phase1/m0-method.md)。tm78ue 续 tlauah，基准 f33614b。tovnsh 从 49cc4e5 锁定类型。M1 限内部开局与存读边界，M2 负责规则执行和 UI，验收前不开启。

## 开局、快照与兼容

- 使用内部存档 version 6。现有 v1 仍按原路径读成 v2，v2 保持原规则，v4 仅修仙，3、5 和其他未知版本继续保护原档并拒绝覆盖（growth-mechanics.test.ts 已明确保护 5）。新格式让旧客户端走 unsupported，避免 v2 附加字段被旧客户端清洗。不升级外部世界卡。
- 仅新局 createGame 的显式 phase1Rules=true、内置 urban-life 创建钩子与 card 模块快照三者齐备才创建 v6。不得凭卡 ID、flags、模型输出、当前开关或存档缺字段推导权限。旧局无 life，禁止补写。v6 必须有 runId、完整开局快照、life，禁止 growth。缺项或非法组合拒绝读取，保留现有主备恢复和空档语义。未来版本不得回退旧备份覆盖。
- WorldState.life?: LifeState。life.contract=1，life.catalog='urban-v1' 对应不可变本地规则、机会、文案及动态故事表，life.stories:boolean 固定开局选择。静态内容取 worldSnapshot.module，动态内容按 catalog 查随包保留的版本，禁止直接取最新 story-events-live。未知目录进入只读 unsupported。旧规则仍按原注册表路径走。
- 本地规则用 (catalog,eventId,choiceId) 查找交易，禁止把新权限加入 ChoiceEffect、世界卡或 API。sanitizeEffect 和 decodeChoice 继续只处理旧效果。新局 pending 必须含本地生成的稳定事件与选择 ID，按冻结表及当前事实复核选项顺序和效果，缺失、重复、越权或清洗前后变化则拒绝。随机产生的选项保存抽取结果和抽后 rngState，恢复不重抽。模型只提供候选意图和叙事，不能自定 ID、效果、成本或奖励。API 失败回到同一本地待选。
- save.ts 的 decodeState 读写均走 decodeLife，phase1PayloadConsistent 核对待选与快照，preservesSubmittedEventPayload 在写入前另比对 life、待选和时间线。严格校验类型、唯一 ID、上限与引用，拒绝未知键、危险对象键、数组冒充枚举、溢出和截断。失败不消耗 RNG、不扣款、不写成功文案。GameSession 沿用串行、旧请求隔离及 meta-first 和 runId 防重。

### M1 实施边界

- src/core/types.ts 为共享类型。仅 src/scenarios/registry.ts 内置都市实例安装 Scenario.createLifeState(stories:boolean):LifeState，不在 withBuiltinScenarioExtensions 安装。compileWorldModule(urbanWorld) 即使同名也没有此能力。createGame 在显式 phase1Rules 且具备钩子时写 v6，禁止与 urbanProjectLive 混开。默认入口不切换。无 life 的旧局行为原样；其他版本携带 life 拒绝。
- src/core/life-contract.ts 导出 createLifeState(stories:boolean):LifeState 和 decodeLife(raw:unknown,turn:number):LifeState|null。初始目标 promotion、project，均为 available。ID 语法为小写英文字母起首，后接小写字母、数字或连字符，总长 1–60，拒绝原型键。解码负责结构，M2 规则表负责业务 ID 映射。since 不晚于当前回合，cooldown、pursuing 必填 due 且不早于 since，其他状态不得带 due。history 按 eventId 与 choiceId 组合防重。
- M1 在保存与恢复时核对 v6 的 card 模块、版本、局身份、待选原值与唯一 ID。未知目录和未来契约只读保护。M2 接入前没有交易执行入口。M2 必须先以 urban-v1 固定当前故事数据与生成算法，分发按 life.catalog 和 life.stories，老局仍走原逻辑，再开放 UI。禁止在未核对目录效果的待选上执行交易。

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
4. summary 从 history、职级、目标、关系、资源、未清债务和既有世界事实取证，缺失不编造。评分、继承、奖励队列保持独立。

## 文件边界与验收

M1 茉莉负责本文件、src/core/types.ts 和 NEXT.md。荔枝按此接口实现 src/core/{save,life-contract,engine}.ts、src/scenarios/registry.ts 和 src/phase1-contract.test.ts。薄荷只读验收。测试覆盖非法数量、重复 ID、旧局、冒名卡、未知目录、待选与 RNG 往返。独审后跑 npm test、npm run build、git diff --check，保留 461 项原测试。以下为 M2 的文件归属预案，未派工。荔枝主开发，薄荷负责界面与独立验证，茉莉审核整合。任何人不得独自验收自己的实现。未列文件先协调。

| M2 预案 | 允许修改 | 测试 |
|---|---|---|
| A 荔枝 | src/core/{engine,session,local-driver,api-driver,life-runtime}.ts | src/phase1-runtime.test.ts |
| B 荔枝在 A 后接入，茉莉复核 | src/scenarios/urban-life-v1.ts | src/phase1-urban.test.ts |
| C 薄荷在 A 后执行 | src/ui/{app.ts,style.css,timeline-view.ts} | src/phase1-ui.test.ts |

禁止跨区改契约、旧故事库、世界卡协议或基准。M3 非作者复核，按 M0 配对种子和可见策略记录主动入口映射，分列达成、退场、进行中、意外死亡与过劳，测旧档、刷新、模拟 API、双宽度试玩。保留制作人验收，禁止直接发版。
