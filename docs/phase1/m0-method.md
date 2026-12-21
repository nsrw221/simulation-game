# Phase 1 M0 都市四策基准方法

## 1. 基线与固定口径

- 基线提交：`112793559396f6e9f7827da42c7ffbd231cddb3b`（`main` / `v0.10.1`）。
- 阶段指令：`a081eb8:docs/PHASE1_CORE_GAMEPLAY.md` 的 M0 与 M3 玩法口径。
- 世界：仅 `urban-life`；模式 `local`；每次行动推进一个 `month`；无局外继承/装备/`applyLoadoutToState`；不启用成长新规则。
- 开局开关：`storyEvents: true`、`urbanProjectLive: false`；初始属性固定为
  `health 70 / spirit 35 / comprehension 45 / mindset 55`，开局旗标含 `story-events-live`。
- 种子：`1..200`，四策各自独立使用同一初始种子起点；最多 50 回合，终局或到 50 回合即停。
- 规模：4 策 × 200 种子 = 800 局；不含局外奖励领取、继承、存档刷新或真实 API。
- 本轮没有修改 `src/`、世界卡、`package.json`、存档协议或测试；只提交本脚本、结果 JSON 与本方法文档。

## 2. 合法入口与决策/观察分离

### 2.1 回合入口

- 随机看海：完全走原驱动 `LocalDriver.presentAutoTurn(state, scenario)`，再用
  `applyAutoTurn` 提交。它的事件抽取与随机选项都由引擎状态内的 RNG 决定。
- 手动三策：每回合先调用 `LocalDriver.presentTurn` 取得待选和下一 RNG 状态，按
  `GameSession` 的 pending 流程写入当前状态，再调用 `applyChoice` 提交。
  不直接选择事件、不修改事件条件、不重排候选池、不改 RNG、不重抽。
- 三份观察统计（结局、事件 ID、关键机会可得性）只在回合前后读取状态；不会把隐藏
  状态或效果送回策略。

### 2.2 手动策略的可见信息白名单

`visibleView` 只传入：

- 事件标题、事件正文；
- 当前待选的选项 `{ id, label }`（`id` 仅用于最终提交，不参与评分）；
- 玩家可见的日期、年龄、职业阶段与四维属性。

明确不传入、也不读取：`choice.effect`、`choice.outcomeText`、事件 ID、旗标、
`rngState`、未来事件/未来随机数、静态事件定义或后续状态。v0.10.1 的都市事件卡只显示
选项标签，没有成本/结果预览，因此本轮四策只使用标签、标题和当前可见状态。

### 2.3 防作弊边界

- 手动选择必须属于当前 `pending.choices`；选择后只通过 `applyChoice` 结算。
- 看海不转换成手动策略，不使用外部随机数或自定义选项顺序。
- 两个策略在同一种子下分别从同一可复现初始状态开始；看海会额外消耗选择 RNG，
  三组手动策略不消耗选择 RNG，所以同一 seed 只保证“同起点配对”，不保证四策事件
  序列逐条相同。
- 脚本不访问网络，不调用真实 API，也不调用任何付费模型。

## 3. 四策定义

策略的权威实现是 `scripts/phase1-baseline.mjs` 中的 `TITLE_PREFERENCES` 与
`KEYWORD_RULES`。两者只用可见标题和选项标签。

| 策略 ID | 名称 | 决策规则摘要 | 平票处理 |
|---|---|---|---|
| `random-seas` | 随机看海 | 原 `LocalDriver.presentAutoTurn` 随机抽事件和选项，无手动偏好 | — |
| `active-promotion` | 主动追逐晋升 | 优先承担、接手、申请、准备述职、带队、合伙、专业积累与协作；回避让出机会、推给他人、婉拒和维持现状 | 取可见顺序靠前的选项 |
| `conservative` | 稳健保守 | 优先下班、休息、婉拒、撤回、留任、保持现状；回避连夜、加班、承担、签下、晋升、冒险 | 无关键词命中时取可见顺序靠后的选项 |
| `risk-seeking` | 积极承担风险、追逐收益 | 优先连夜、加班、自费、接下、签下、投资、兼职、冒险、当场和硬扛；回避下班、休息、推掉、撤回 | 取可见顺序靠前的选项 |

可见标题专用偏好用于固定的都市职业/重大事件：加班夜、部门团建、晋升评审、带队机会、
合伙邀请、部门调整/并组之后、一张交接单。其选择仍只读取标题和标签；例如主动策在
“晋升评审”中选择“认真准备述职”，保守策选择“主动把机会让给别人”。非固定标题使用
关键词评分。关键词命中后的正负权重与平票规则均在脚本内可读、可复跑。

## 4. 指标定义

### 4.1 结局四分法（互斥，和为 200）

- `target-achieved`：终结标题为“合伙人之路”（`partner` 旗标 + 职级 3 的即时隐藏结局）。
- `normal-exit`：已结束、非目标、非 `【陨落】` 的结局，包括离开写字楼、寿终等其他正常终点。
- `still-playing`：到第 50 回合仍 `status === 'playing'`。
- `unexpected-death`：终结标题为“陨落”（`health <= 0` 触发）的非预期提前死亡。

另外记录 `endingTypeDistribution`（原始终结标题；未结束记“进行中”）、
`finalStageDistribution`（结束时职级）、`peakStageDistribution`（过程中到达过的最高职级）、
`routeFlagRuns`（`proven-skill/promoted/lead/partner/laid-off` 的最终到达局数），以及
已结束局的 `endingRankDistribution` 与平均结局分数。

### 4.2 职业机会、拒绝后锁死与未抽到

关键职业事件固定为 `urban-review` / `urban-lead` / `urban-partner`（均 `once: true`）。
每回合抽事件前，观察层调用 `isEventEligible` 记录其是否在合法候选池中；这个结果
不进入策略。

- `eligibleTurns`：该事件成为合法候选的回合数（包含最终抽中的那一回合）。
- `drawnTurns` / `drawnRuns`：实际被抽到并进入待选的回合/局数。
- `acceptedRuns` / `declinedRuns`：已抽到后，分别以最终状态含目标旗标
  (`promoted`/`lead`/`partner`) 或缺少该旗标判定接受/拒绝。
- `declineLockRuns`：一局中至少出现一次关键职业事件被拒绝的局数。基线三事件均为
  `once: true`，拒绝选项又不写下一段所需旗标，因此该记录即“拒绝后路线锁死”。
- `neverSeenRuns`：该事件从未进入待选的局数。
- `eligibleButUnseenRuns`：该事件至少一次成为合法候选、但整局从未进入待选的局数；
  与“从未成为候选”分开。
- `eligibleButUnseenAnyRuns` / `neverSeenAnyRuns`：三事件中至少一个满足上述条件的局数。
- 每回合结算同时记录事件 ID 与机制骨架；关键机会的最终接受/拒绝在整局结束时按目标
  旗标判定；这些观察不回传策略，也不通过直接设置旗标伪造机会。

### 4.3 ID 与机制重复

- `eventIdRepeats`：同一局内，某事件 ID 已经出现过之后再次出现的回合数；分母为该策
  200 局的总回合数。`eventIdRepeatRate` 为比例（0–1）。
- `mechanismRepeats`：按已选选项的 **效果骨架** 归一后计算同局重复；骨架为
  `stats` 的排序差异、`setStage`、旗标个数（忽略事件专属旗标名）、记忆/ NPC/社会影响
  计数等。分母同样是总回合数。它用于量度“不同 ID 的事件是否在玩同一种按钮”。
- `distinctEventIdsObserved` / `distinctMechanismsObserved`：200 局内实际出现过的
  不同事件 ID / 机制骨架数。
- `storyTurns` / `staticTurns` / `interludeTurns`：按事件 ID 拆分的回合数。
- `staticAudit.storyPair`：对初始状态 `storyEvents` 动态库的静态审计：主事件/回访数量、
  选择数、每个位置的 effect 骨架分布、是否统一为固定结构。它只证明内容结构，不参与策略。

### 4.4 实际收益

- `finalStatsAvg`：结束时四维属性的平均；`statDeltaAvg`：相对该局原始开局属性的平均差；
  `finalStatTotalAvg` / `statTotalDeltaAvg`：四维合计；`endingScoreAvg` 只统计已结束局。
- 同一种子下四策都使用同一初始属性与同一 seed 范围；`strategyComparison` 把关键比率、
  平均回合与收益汇总在同一张机器可读表内，便于 M3 前后对照。
- 数值中比例保留 6 位小数，均值保留 4 位小数（脚本内 `rate`/`round`）。拒绝后锁死、
  未抽到、死亡和正常退场分列，不互相替代。

## 5. 与五问题一一对应的留证

`m0-baseline.json` 的 `knownIssues` 保存下列五项；`source` 是固定基线行号，
`evidence` 是本次可复跑数据或静态事件原文。

1. **`once-promotion-lock`**：`src/scenarios/urban.ts:105-128` 的
   `urban-review`/`lead`/`partner` 均 `once: true`；拒绝分支不写 `promoted`/`lead`/
   `partner`。`local-driver.ts:40` 的 once 判定使事件不在时间线重复。基线中看海策略
   实际出现 5 次拒绝（seed 34、61、80、146、165，均为晋升评审），并记为 5 局
   `declineLockRuns`。
2. **`career-opportunity-pool-competition`**：`src/core/local-driver.ts:77-100` 把
   `scenario.eventPool`（8 个静态事件）与 `buildDynamicEvents`（统一当前 280 个
   `story-*`）放进同一候选池后按权重抽取。主动策略在 118 局、2359 个回合里都满足
   晋升评审准入，却只有 17 局抽到；其中 101 局是“合法候选、整局未抽到”。三关键
   事件在策略结果中的 `eligibleTurns`/`drawnRuns`/`eligibleButUnseenRuns` 即留证。
3. **`story-pair-identical-effects`**：`src/scenarios/story-events.ts:129-157` 的
   `storyPair` 让主事件第一选固定 `health -2`、一个属性 `+1`、一个事件专属接手
   旗标，第二选空效果；回访第一选固定 `health -1, spirit +2`，第二选空效果。
   当前都市 140 个主事件与 140 个回访全部匹配（`staticAudit.storyPair` 的签名为：
   主选 140 个同骨架，主放空 140 个；回访跟进 140 个同骨架，回访拒绝 140 个空）。
4. **`energy-depletion-generic-death`**：`src/core/engine.ts:866-867` 在
   `health <= 0` 时统一写“气血耗尽”，但都市世界属性标签是
   `src/scenarios/urban.ts:53` 的“精力”。主动与冒险两策各 200/200 局死亡，
   合计 400 例；`unexpectedDeath` 见证 seed 1（第 41 回合，health=0）等已存入 JSON。
5. **`rental-transaction-facts-missing`**：`story-urban-33` 主事件第二选
   “拿盆接着，等房东处理”的结果文案写“押金扣了一半”，effect 是 `{}`；
   `story-urban-33-return` 的“接下小修小补并记好每次工时”写“年底房东主动降了
   续租价”，effect 只有 `health -1, spirit +2`。当前 `WorldState` 顶层字段与全部
   选择 effect 中没有资金/押金/租金/物品字段（`stateResourceFieldMatches: []`、
   `choiceEffectResourceFieldMatches: []`）。原文行号在
   `src/scenarios/story-text.ts:1043-1054`，效果类型定义在
   `src/core/types.ts:170-182`。

## 6. 运行与复现

在固定基线工作树根目录执行：

```bash
npm run build
node scripts/phase1-baseline.mjs > /tmp/phase1-baseline-run1.json
node scripts/phase1-baseline.mjs > /tmp/phase1-baseline-run2.json
cmp /tmp/phase1-baseline-run1.json /tmp/phase1-baseline-run2.json
npm test
git diff --check
```

提交的 `docs/phase1/m0-baseline.json` 即该命令的稳定输出。脚本不写时间戳、不读
实际时间、不调用未播种随机；对象键与计数排序固定，便于逐字节比较。

## 7. 已知边界与未验证项

- 只覆盖都市本地事件待选入口；不模拟自由行动、UI/移动端布局、API 模式、局外继承、
  奖励领取、存档刷新或真实供应商网络。
- 四策是固定的可见标签启发式，不是最优策略或贝叶斯玩家；没有选择随机化。
- 50 回合内未出现合伙人达成；看海/保守多数停在 50 回合；主动/冒险全部因
  `health <= 0` 陨落。目标率与死亡率的比较是基线事实，不是对 Phase 1 后目标的验收。
- 未做统计显著性检验、跨机器性能基准或真实付费 API 调用；本基准的全部用例使用
  本地 `LocalDriver`。
- M3 复跑需要沿用相同 seed、50 回合、四策口径，并允许适配 M1/M2 新增的玩家可见
  目标/主动入口；本脚本没有读取任何隐藏效果或未来随机。

## 8. 本轮执行记录

- 执行者：DSH（Pepper，`deepseek-flash`）。
- 额度/重置/限流/按量消耗：现有会话无客户端读数，按规范记为未知。
- 未调用真实付费 API；未修改 `src/`、世界卡、包版本、存档协议或测试。
- 本机复跑：脚本两次均退出 0（约 20 秒 / 24 秒），输出逐字节一致
  （`cmp` 退出 0），`m0-baseline.json` SHA-256 为
  `d0d1cb745bb7c64261a5771428c9be239126056fe811115f3b8c2f87ca013e5d`。
- 闸门：`npm test` 461/461 通过（退出 0）；`npm run build` 退出 0（仍提示
  主包超过 500 kB 的 Vite 警告）；`git diff --check` 退出 0。
