# Phase 1 M2.4 九策略与双口径模拟方法

- 任务：`ty8hih`（初版）/ `t8sq3c`（可见性与归因返修；薄荷 / DSH）。
- 工作树：`/root/workspace/simulation-m24-observe`，分支 `phase1/m24-observe`。
- 基线：`eaf7024fd895ecc21839c50b4a0ca132f134bded`；本次返修基线：`0f29935a7ca88531bfa103f126f0fd7d0c15ded8`。
- 本任务只新增以下文件，不改原 M0 脚本、原 M0 JSON、旧世界、M0 数据、依赖或存档协议：
  - `scripts/phase1-strategies.mjs`
  - `scripts/phase1-observe.mjs`
  - `scripts/phase1-compare.mjs`
  - `src/phase1-observe.test.ts`
  - `docs/phase1/m24-method.md`（本文件）
- 执行边界：本地规则、模拟 API 无关；不联网、不调用真实付费 API；不推送、不转派。

## 1. 口径与运行命令

### 1.1 双口径

| 口径 | 种子 | 每局上限 | 策略数 | 总局数 | 新规则开关 | 结果 |
|---|---|---|---|---|---|---|
| 历史对照适配 | 1–200 | 50 回合 | 4 | 800 | 显式 `phase1Rules: true` | `scripts/phase1-compare.mjs` |
| 新增玩法观察 | 1–200 | 100 回合 | 9 | 1800 | 显式 `phase1Rules: true` | `scripts/phase1-observe.mjs` |

两套口径均使用 `urban-life`、`local`、月推进、无局外继承、`storyEvents: true`、`urbanProjectLive: false`；初始属性不人为调整（health 70 / spirit 35 / comprehension 45 / mindset 55）。`phase1Rules` 只在显式 `createGame` 选项中开启，不根据卡 ID、flag 或存档推导；`phase1Rules` 与 `urbanProjectLive` 不混开。

### 1.2 命令

在固定工作树根目录执行：

```bash
npm run build
node scripts/phase1-observe.mjs > /tmp/t8sq3c-observe-run1.json
node scripts/phase1-observe.mjs > /tmp/t8sq3c-observe-run2.json
cmp /tmp/t8sq3c-observe-run1.json /tmp/t8sq3c-observe-run2.json

node scripts/phase1-compare.mjs > /tmp/t8sq3c-compare-run1.json
node scripts/phase1-compare.mjs > /tmp/t8sq3c-compare-run2.json
cmp /tmp/t8sq3c-compare-run1.json /tmp/t8sq3c-compare-run2.json

npm test
git diff --check
```

脚本不写时间戳、不读真实时间、不调用未播种随机、不发起网络请求；对象键和数组顺序固定，默认结果可逐字节复现。测试和小样可使用 `--seeds=1-2 --max-turns=3 --policies=... --no-traces`；默认参数对应上表的完整口径。

### 1.3 决策与观察隔离

- 手动策略只接收 `buildVisibleView`：
  - 事件标题、事件正文、实际可见顺序和选项标签；
  - 已进入待选的人生选项公开字段：`needs`、`costs`、`risks`、`goals`、`blocked`；
  - 玩家四维、职级/境界、年龄、日期；
  - 玩家自己的现金、债务、工作态，以及白名单内的物品、承诺、目标状态和当前 `offered`/`accepted` 的公开机会窗口；
  - 公开关系好感。
- 不传给策略：`choice.effect`、`choice.outcomeText`、`eventId`、`flags`、`rngState`、未来事件/未来随机数、`npcPlans` 隐藏进度与归宿、`causes`、`competitions` 内部字段。观察层在决策后读取完整状态，仅用于汇总、轨迹和反例，不回传策略。
- **可见性白名单**（`VISIBLE_*` 常量，同时写入 `setup.visibilityBoundary`）：
  - 承诺仅保留当前玩家可解释的基础承诺与路线进度：`project-sponsor`、`tool-ready`、`exclusive-signed`、`referral-accepted`、`stay-kept`、`duty-1..3`、`indie-step-1..3`、`indie-ready`、`settled`、`independent`；
  - 目标仅 `promotion`/`project`，物品仅已知基础/事件物品；机会仅 `opp-review`/`opp-lead`/`opp-partner`/`opp-independent` 且状态为 `offered`/`accepted`；
  - `evp-gXX-a-tN` 未来回访码、事件专属义务/标记、未知物品/目标和全部未公开机会不进入；事件窗口剩余回合已通过当前事件选项的公开 `offer.risks` 文本提供，不再透传原始 `life.opportunities`；
  - 轨迹 `after` 的 `visibleSnapshot` 复用同一白名单，因此轨迹也不再输出隐藏承诺/机会标记。
- 策略中的路线规划器把“埋头做项目 / 经营人脉 / 独立项目准备”等可见标签与当前可见资源/阶段组合成固定启发式；不读取每次选择的效果预览或未来随机。
- `src/phase1-observe.test.ts` 用合成隐藏效果、隐藏结果文本、隐藏 `eventId` 和未来 RNG 检查可见视图不携带这些字段；并注入 `evp-g99-a-t99`、`secret-commitment-marker`、`shared-lease`、`opp-secret-marker`、`secret-item-marker`、`secret-goal-marker`，断言秘密标记不在可见视图，而 `project-sponsor`、`duty-3`、`opp-review` 等允许项仍可见。

### 1.4 合法结算

- 手动策略：`LocalDriver.presentTurn`（注入都市人生规则与 `urbanLifePriority`）→ 按实际可见顺序选一个合法选项 → 人生命令走 `settleLifeCommand`，普通事件走 `applyChoice`。选项不在当前待选或门控不通过时脚本直接报错退出，不重抽、不改状态、不绕过 `check`。
- 看海：与 `GameSession.stepAuto` 相同，`presentTurn` 后从可执行可见选项按原游戏 `nextRandom` 抽取；人生选项走 `settleLifeCommand`，普通选项走 `applyAutoTurn`；加人生命令时的选项门控由 `presentTurn` 的 `withLifeOffers` 和 `check` 决定。
- 每回合结算后按 `GameSession` 语义调用 `lifeRules.afterTurn`；终局评价/奖励桥接由引擎/人生运行时既有流程完成。
- 不直接写 `promoted/lead/partner`、现金、债务、物品或路线结果；只通过权威结算函数改变状态。

## 2. 独立选项 RNG

- 新增 100 回合的手动启发式策略在平票或事件回退的等分候选中使用独立选项 RNG：`mulberry32((seed * 0x9e3779b1) ^ fnv1a(policyId) ^ 0x6d2b79f5)`。同一 seed + policy 可复现，不读游戏 `rngState`、不消耗事件 RNG。
- `random-seas` 保持验收中的原看海路径：事件与选项使用游戏自己的随机流，不使用独立选项 RNG。
- 50 回合历史对照中的手工策略沿用 M0 的旧关键词平票规则（主动/冒险靠前、保守靠后）；`random-seas` 保持 M0 的原游戏选择 RNG。这样 M0 前后差异不混入新的策略 RNG 改动；独立选项 RNG 的用途在 `setup.optionRng` 与 `strategyDefinitions[id].optionRngUsed` 中明确标记。
- `fixed-first` / `fixed-last` 不使用随机，严格按 `presentation.choices` 的实际可见顺序取首/尾。
- 代表性轨迹逐回合保存完整 `visibleOrder`、`selectedIndex`、`selectedId`、`selectedLabel`，用于核对固定位置策略确实按实际顺序选择，而不是重排按钮或猜 ID。

## 3. 策略定义与映射

策略的可执行实现集中在 `scripts/phase1-strategies.mjs`；JSON 中的 `strategyDefinitions` 保存每个选中策略的 `tieBreak`、关键词规则、旧标题偏好（50 回合）和主动入口映射。

### 3.1 50 回合、4 策略（历史适配）

沿用 M0 的 `random-seas`、`active-promotion`、`conservative`、`risk-seeking` 名称和旧事件标题/关键词规则；新规则主动入口按下列映射适配，均只读可见信息：

- `random-seas`：原看海事件与选项，加人人生主动选项后仍在同一可见池中随机抽取。
- `active-promotion`：优先职业主动入口；按可见状态执行“埋头做项目 → 申请/重申评审 → 接受评审 → 接下带队 → 签下合伙”，等待窗口补人脉、精力与稳健履职。旧事件标题偏好仍优先保留（如“晋升评审”的“认真准备述职”）。
- `conservative`：优先安稳/健康入口；按“稳健履职累计三次 → 维护周主管关系至 60 → 规律作息/稳健履职补健康与现金 → 安顿下来”执行，回避独家/预支/冒险。旧事件标题偏好仍保留。
- `risk-seeking`：优先可见即时现金收益（独家签约、预支项目经费、接项目活等），忽略债务与过劳；旧事件标题偏好仍保留。

这是“新规则显式开关下的适配对照”，不是把 M0 静态结果改名：旧脚本和旧 JSON 未改，差异来自新规则主动入口与显式开关。对比字段覆盖 M0 的核心结果（四类 outcome、平均回合、阶段/旗标、属性收益、结局评级）以及新增路线/退出/休息指标。

### 3.2 100 回合、9 策略

| 策略 | 行为摘要 | 平票 / 随机 |
|---|---|---|
| `random-seas` | 原看海随机事件与选项，新人生主动选项进入同一合法池 | 原游戏选择 RNG |
| `career` | 准备→申请→评审→带队→合伙；等待窗口补人脉/健康/稳健履职，不取互斥支线 | 规则优先；事件回退用独立 option-rng |
| `stable` | 稳健履职×3 + 维护关系至 60 + 健康/现金 + 安顿下来 | 同上 |
| `independent` | 补专业/人脉、预支与接项目、三次独立准备、窗口开放后走独立 | 同上 |
| `fixed-first` | 永远取实际可见顺序第一个合法选项 | 无 RNG |
| `fixed-last` | 永远取实际可见顺序最后一个合法选项 | 无 RNG |
| `immediate-gain` | 只优先可见即时现金/属性/职级字样收益，忽略长期代价 | 独立 option-rng |
| `energy-first` | 健康低于 90 且有现金时规律作息，否则稳健履职；不主动完成终局路线 | 规则优先；事件回退独立 option-rng |
| `balanced` | 按事业/安稳/独立可见准备度选择当前路线，再走对应规划器；考虑关系、精力、成本与互斥 | 规则优先；事件回退独立 option-rng |

完整关键词表、旧标题偏好、各策略 `activeEntryMapping` 和 `tieBreak` 在结果 JSON 的 `strategyDefinitions` 中随结果保存。

## 4. 指标定义

### 4.1 退出与路线

对每局最终状态按互斥分类：

- `career-achieved`、`stable-achieved`、`independent-achieved`：`out-career` / `out-stable` / `out-independent` 的 `achieved` 结构化结果或对应终局标题。
- `unexpected-death`：终局为【陨落】或精力归零且未达成上述路线（新规则精力归零通常先进入过劳/强制休整，因此为 0 也是正常观察结果）。
- `still-playing`：到回合上限仍在进行。
- `normal-exit`：已结束、未达成上述路线且不是非预期死亡（含主动离职等）。

另外保留 M0 四类映射：`target-achieved`（事业/合伙人）、`normal-exit`（其余正常结束，含安稳/独立达成）、`still-playing`、`unexpected-death`，用于与 `docs/phase1/m0-baseline.json` 对齐。策略结果同时给出 `routeOutcomeCounts`（三路线 + none）和 `earlyExitRuns/Rate`、`earlyNonRouteExitRate`。

- **退场直接触发归因**：每策略 `exitAttribution` 以同一 `runs` 为分母，输出：`categoryCounts`（`route-achieved`、`voluntary-resignation`、`unemployment`、`unexpected-death`、`other-normal-exit`、`not-ended`）与 `directTriggerCounts`（`source`/`eventId`/`eventTitle`/`choiceId`/`label`/`count`，只统计已结束局）。最后动作为 `life:resign` 归主动离职；终局带 `laid-off` 且最后动作不是 `life:resign`（如事件选择的 `accept-package`）归失业/裁撤；`unexpected-death` 单独保留；路线达成与其余正常结束分列。
- **原口径与保守口径并列**：顶层 `randomSeasExitAttribution` 保留原 `outcomeCounts`、`exitReasonCounts`、`earlyExit*` 和 `earlyNonRouteExit*`，并给出 `conservativeTarget`：原定 `unexpected-death` 口径与包含主动离职/失业等提前 normal-exit 的保守 `early-non-route-exit` 口径在同一分母上并列。该归因字段只读观察，不改策略、不改变原定分母，也不通过删除选项或改门槛改善指标。
- 归因只回答“最后一步直接触发了什么”，不把提前退场重新定性成路线失败或死亡；更宽的提前退场仍由 `earlyNonRouteExitRate` 单列。

### 4.2 路线成功完成回合、中位数、直方图与负债封顶

每策略 `routeCompletion` 按 `career` / `stable` / `independent` 分列：

- `successRuns`：该路线达成且为已完成局的有效样本数；`medianTurns`、`turnHistogram`、`endingRankDistribution` 只基于这些成功局，未完成局不混入平均值或中位数；
- `incompleteRuns` 与 `incompleteByExitReason`：同一策略分母中未达该路线的局，按 `exitReason` 分列；
- `debtCappedSuccessRuns` / `debtCappedMedianTurns` / `debtCappedTurnHistogram` / `debtCappedEndingRankDistribution`：成功局中终局 `finalDebt > 0` 的样本（`evaluateLifeRoutes` 会在有债时把 S/A 封顶到 B）；
- `debtFreeSuccessRuns` 及对应中位数/直方图/评级分布：成功局中 `finalDebt === 0` 的样本。

`denominator` 为该策略全部局数；`setup.routeMetricNotes` 同步记录“成功/未完成/负债封顶”的定义。

### 4.3 休息、强休、过劳

- `voluntaryRestActions`：玩家选择 `life:maintain-health`（规律作息，有现金约束）的次数。
- `forcedRestTurns`：强制休整待选 `life:rest` 的次数。
- `restActions`：上述两者之和；另报每局均值、每 100 回合均值、涉及局数。
- `overworkEntries`：`life.work` 从非 overwork 进入 overwork 的次数；`overworkRuns` 为至少进入过一次过劳的局数；`overworkTurns` 为回合末状态为过劳的回合数。
- `healthRecoveredByForcedRest` / `healthRecoveredByVoluntaryRest` / `healthRecoveredByRest`：按行动前后可见精力差累计的实际恢复量。

### 4.4 机会、竞争与 NPC

`lifeMetrics` 保存每个机会被观察为 offered 的局数/回合数、竞逐结果与公开原因计数、出现过竞逐的局数、三名 NPC 最终归宿计数和终局工作态分布。它们只从观察层读取，不进入策略输入。

### 4.5 轨迹与反例

- 每个策略默认保存 1–4 条代表性轨迹（首种子、首个路线达成、首个非预期死亡、首个过劳见证，去重后最多 4 条）；逐回合包含实际可见顺序、选中索引/ID/标签、执行后的可见状态；终局保存可见结局、评级与结构化路线结果。`--no-traces` 可关闭（小样/测试用）。
- 轨迹里的 `after` 状态复用 `buildVisibleView` 的白名单（见 1.3），不携带 `evp-*`、事件专属承诺或未公开机会。
- `counterexamples` 保存：
  - `career` 目标达成率低于 0.8 的种子或空列表；
  - `random-seas` 的非预期死亡/非路线提前退场/正常结束率与种子；
  - `balanced` 每 100 回合休息行动超过 10 的种子；
  - 非预期死亡、过劳、强制休整见证；
  - 固定位置/即时收益策略与 `balanced` 的分路线达成、坏结局、配对胜/负/平及是否全面优于 `balanced` 的布尔判定。

## 5. 本次基线执行记录（2026-12-24，CST）

执行者：薄荷（DSH，自报 `deepseek-flash`；实际模型未独立核实）。额度、重置、限流与按量读数未知；零付费 API；网络零调用。

### 5.1 命令与退出码

| 命令 | 退出码 | 结果 |
|---|---|---|
| `node scripts/phase1-observe.mjs > /tmp/t8sq3c-observe-run1.json` | 0 | 1.81 MB；本轮约 2–3 分钟 |
| `node scripts/phase1-observe.mjs > /tmp/t8sq3c-observe-run2.json` | 0 | 同 run1；`cmp` 退出 0 |
| `node scripts/phase1-compare.mjs > /tmp/t8sq3c-compare-run1.json` | 0 | 597 KB；本轮约 20 秒 |
| `node scripts/phase1-compare.mjs > /tmp/t8sq3c-compare-run2.json` | 0 | 同 run1；`cmp` 退出 0 |
| `npm test` | 0 | 572/572（0 失败/取消/跳过/TODO） |
| `npm run build` | 0 | 成功；既有 >500 kB 主包警告 |
| `git diff --check` | 0 | 无空白错误 |

两次 100 回合运行 SHA-256 均为 `05efbb1dabca6dad109d395420b7f2a190d4c02141c167ba3920a2a1eb14856a`；两次 50 回合运行 SHA-256 均为 `35a0885709415d287027a14173c577edc3adafbad287024fce7f1fec881300f5`。

### 5.2 100 回合九策略基线（每策略 200 局，共 1800 局、92328 回合）

| 策略 | 平均回合 | 事业/安稳/独立达成 | normal-exit | still-playing | 非预期死亡 | 平均休息/100 回合 | 过劳局数 | 结局评级 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| random-seas | 10.64 | 1 / 0 / 0 | 199 | 0 | 0 | 5.968 | 3 | B32 C40 D128 |
| career | 13 | 200 / 0 / 0 | 0 | 0 | 0 | 7.6923 | 0 | S200 |
| stable | 10 | 0 / 200 / 0 | 0 | 0 | 0 | 10 | 0 | S200 |
| independent | 15 | 0 / 0 / 200 | 0 | 0 | 0 | 13.3333 | 0 | B200 |
| fixed-first | 100 | 0 / 0 / 0 | 0 | 200 | 0 | 4.94 | 200 | — |
| fixed-last | 100 | 0 / 0 / 0 | 0 | 200 | 0 | 6 | 200 | — |
| immediate-gain | 100 | 0 / 0 / 0 | 0 | 200 | 0 | 23 | 200 | — |
| energy-first | 100 | 0 / 0 / 0 | 0 | 200 | 0 | 22 | 0 | — |
| balanced | 13 | 200 / 0 / 0 | 0 | 0 | 0 | 7.6923 | 0 | S200 |

完整分母（1800 局）：`career-achieved 401 / stable-achieved 200 / independent-achieved 200 / normal-exit 199 / still-playing 800 / unexpected-death 0`；按 M0 四类则为 `target-achieved 401 / normal-exit 599 / still-playing 800 / unexpected-death 0`。

验收目标读数：
- `career` 的合伙人达成率为 **1.000（200/200）**，达到 100 回合目标 ≥0.80。
- `balanced` 平均休息行动 **7.6923 / 100 回合**，低于目标 10。
- `random-seas` 非预期死亡率为 **0**，但非路线提前退场率为 **0.995（199/200）**，主要是随机抽到主动离职后提前 normal-exit；`counterexamples.targetShortfalls.random-seas.shortfall = true`。这不是把死亡改为 0 就能忽略的问题，已在反例中单列。
- `fixed-first`、`fixed-last`、`immediate-gain` 与 `balanced` 配对均为 0 胜/200 负/0 平，`dominatesBalanced = false`；不存在固定位置或即时收益策略全面优于均衡策略。
- 过劳/强休：`fixed-first` 200 局全部过劳（共 996 次进入、988 次强制休整）；`fixed-last` 1200 次进入、1200 次强制休整；`immediate-gain` 4600 次进入、4600 次强制休整；`energy-first` 过劳 0 但主动规律作息 4400 次；`career/stable/independent/balanced` 无过劳。
- 路线完成分布（返修新增；完整字段在每策略 `routeCompletion`）：
  - `career`：career 成功 200/200，median 13，直方图 `{ "13": 200 }`，评级 S200；debtCapped 0 / debtFree 200。
  - `stable`：stable 成功 200/200，median 10，直方图 `{ "10": 200 }`，评级 S200；debtCapped 0 / debtFree 200。
  - `independent`：independent 成功 200/200，median 15，直方图 `{ "15": 200 }`，评级 B200；全部 `finalDebt > 0`，debtCapped 200 / debtFree 0；未完成 0。
  - `balanced` 与 `career` 相同；`random-seas` 仅 career 1 局完成（median 28，评级 B1，debtCapped1），其余 199 局未完成且为 `normal-exit`；`fixed-first`、`fixed-last`、`immediate-gain`、`energy-first` 三路线成功均为 0，未完成均按 `still-playing` 分列。
  - 任务方提供的“浏览器无债 35 回合 S”是本次 9×200 之外的外部参照；模拟中 `independent` 的 200 局均以债务完成路线且终局 `finalDebt > 0`，因此按规则封顶 B。本轮不改变策略或新增债务自由变体去生成该结果。
- `random-seas` 退场直接归因（返修新增）：`categoryCounts` 为 `route-achieved 1 / voluntary-resignation 199 / unemployment 0 / unexpected-death 0 / other-normal-exit 0 / not-ended 0`；`directTriggerCounts` 为 `life:resign`（主动离职）199 与 `life:join-partner`（签下合伙）1。`conservative.earlyNonRouteExitRate = 0.995`（199/200），`conservativeTarget` 中原 `unexpected-death` 率 0（shortfall false）与保守 `early-non-route-exit` 率 0.995（shortfall true）并列；原有 `outcomeCounts`、`exitReasonCounts` 和分母 200 不变。本样本没有命中 `accept-package` 等失业/裁撤触发；该类仍单列，没有把主动离职改记为失业或删除。

### 5.3 50 回合四策略适配对照（每策略 200 局，共 800 局、16725 回合）

- `random-seas`：M0 仍进行 200/200、正常结束 0；新规则下正常结束 198、事业达成 1、仍进行 1；`earlyExitRate` 0.99（198/200）、`earlyNonRouteExitRate` 0.985（197/200），`conservativeTarget` 保守口径 shortfall true。直接触发归因为 `life:resign` 198、`life:join-partner` 1，`categoryCounts` 为 route-achieved1 / voluntary-resignation198 / not-ended1。
- `active-promotion`：M0 非预期死亡 200/200、目标 0；新规则事业达成 200/200、非预期死亡 0，平均回合 41.015 → 13。
- `conservative`：M0 仍进行 200/200；新规则安稳达成 200/200、结局 S200，平均回合 50 → 10。
- `risk-seeking`：M0 非预期死亡 200/200；新规则仍进行 200/200、无路线达成，平均回合 39.665 → 50，过劳局数 200。
- 完整 M0 前后差异（四类 outcome、平均回合、阶段/旗标、属性收益、结局评级）在 `m0Comparison.policies` 中逐策略列出；`docs/phase1/m0-baseline.json` 未被修改。
- 50 回合路线完成分布：`active-promotion` career 200/200（median 13，S200，debtFree 200），`conservative` stable 200/200（median 10，S200，debtFree 200），`random-seas` career 1（median 28，B1，debtCapped1），`risk-seeking` 无路线成功；未完成局均在同策略 `routeCompletion.*.incompleteByExitReason` 分列。

### 5.4 参考合并版只读核对

参考工作树 `/root/workspace/simulation-m24-control` 停在合并基线 `bea4d993ed9d76187474fe15adf228d8d68760b1`（含事件 `3b7e9a5` 与上一个模拟基线 `0f29935`）；本次未修改该工作树、未重新构建其 `dist`。为核对合并事件版本的可见性边界，将本次新增脚本临时复制到 `/tmp/t8sq3c-control-check`，通过符号链接只读加载该版 `dist`（无构建、无联网）：

- `phase1-observe.mjs --seeds=1-2 --max-turns=8 --policies=random-seas,career,independent --no-traces` 退出码 0，输出 35 KB。
- 固定 `fixed-first` seed 1 跑到第 100 回合的终局可观察到 `opp-ev-*` 机会（均 `missed`/窗口关闭）；`buildVisibleView` 结果未出现 `evp-`、`opp-ev-`、`shared-lease`、`fixed-deposit`、`liquid-buffer`、`friend-loan` 等事件承诺/机会标记；事件标记注入覆盖见 1.3 的测试。
- 参考版事件窗口公开的“窗口剩余 N 回合”/互斥提示仍通过 `offer.risks` 提供，不依赖原始机会列表。
- 观察层 `lifeMetrics` 仍按设计记录 `opp-ev-*` 等完整机会统计；它们属于 §1.3 允许的观察层输出，不进入策略视图，也不在轨迹 `after` 中。

## 6. 风险、边界与未验证项

1. **策略是启发式，不是最优玩家**：所有 100 回合策略均为固定可见规则，`career/stable/independent/balanced` 在每个种子下很快完成，种子差异小；这反映的是当前规则下的可达性，不是 100 回合分布的代表性。100 回合只是观察上限，不是理想局长。
2. **50 回合适配不是原样旧策略**：旧标题/关键词保留，但新人生入口按各策略意图映射；因此 `active-promotion` 和 `conservative` 的 50 回合对照差异很大，不能解释为“只改开关”的纯因果。旧 M0 脚本/JSON 保持不变，便于审查。
3. **`random-seas` 的提前退场是当前规则与随机选项池的结果**：返修新增的直接归因显示 100 回合样本中 199/200 由 `life:resign` 主动离职触发、1/200 为路线合伙，失业/裁撤与非预期死亡均未命中；保守非路线提前退场率 0.995。本次没有改随机规则、移除选项或调整按钮顺序来改善指标，已将归因、原口径和保守口径并列上报。100 回合九策略目前不是“无死亡但都走满”的分布。
4. **隐藏信息边界**：策略只读可见视图；本轮把承诺、机会、物品和目标收进显式白名单，并让轨迹 `after` 复用同一过滤。白名单排除 `evp-*`、事件专属义务/标记和未公开机会；公开的事件窗口信息仍由当前事件 `offer.risks` 提供。固定启发式本身包含对可见行动语义的既有规则知识（例如“独立项目准备”是通向独立路线的可见入口），没有读取 `choice.effect`、结果文本、未来 RNG、NPC 隐藏计划或因果内部字段。未在真实 UI 中验证按钮点击。
5. **未验证**：真实浏览器/移动端试玩、真实 API 调用、存档刷新/主备恢复、跨版本旧档、M0 旧世界和原 M0 脚本的重新执行（本次没有改它们）；未做统计显著性检验。本次只验证本地 `LocalDriver` 与 `phase1Rules` 显式开关下的模拟；参考合并版只做了 5.4 的只读冒烟，未在合并版上跑全量测试。
6. **性能与等价性**：`scripts/phase1-strategies.mjs` 在模拟期间把 `globalThis.structuredClone` 临时替换为语义等价的纯 JSON 深拷贝（非普通对象回退原生实现），结束立即恢复；该优化只影响脚本运行时间。固定种子等价性测试覆盖：真实 `GameSession` 手动路径（`career`、`independent`）与看海路径（`random-seas` seed 1、30）的逐回合完整状态（剔除 `runId`/`autoPlay`/`pending`，含 `rngState`）与直接模拟一致；模拟侧使用缓存的 `simRules`、`GameSession` 使用原始 `urbanLifeRules`，因此同时验证流程、随机数消费与缓存等价；`runSimulationSet`（快速克隆）与原生克隆的直接模拟汇总在 `career`/`random-seas` 上也逐字段一致。
7. **RNG 说明**：独立选项 RNG 只供 100 回合新增启发式策略的平票/事件回退使用；`random-seas` 与 50 回合旧策略保持原游戏选择 RNG/旧平票规则，详见第 2 节和输出 `setup.optionRng`。
8. **负债封顶与无债参照**：`evaluateLifeRoutes` 在有债时把 S/A 封顶到 B；新增路线分布把 `finalDebt > 0` 的成功局单列为 `debtCapped*`，本次 `independent` 为 debtCapped B200、debtFree 0。任务方浏览器无债 35 回合 S 的外部参照没有纳入 9×200 统计，不能与这 200 局直接混算；若要验证无债路线，需要另立策略/样本且不应反向用来粉饰当前结果。

### 6.1 修正 `random-seas` 高退场的玩法方案（建议，未改生产）

1. **看海随机池隔离不可逆退场**：看海的随机选项池在包含 `life:resign` 等不可逆退场选项时，应将其降权、延后到已建立路线进展之后，或明确分成“职业随机”和“生活随机”两个开关；手动按钮仍保留给玩家主动选择。
2. **把退场从“随机事件”中显式确认**：`life:resign` 与事件裁撤/接受补偿离开都应由清楚的选择文案和二次确认承接，避免自动随机把“今天随机到离职”当成普通回合。
3. **验收口径保留双列**：既是“看海”就应同时报告 `unexpected-death` 原口径与 `earlyNonRouteExit` 保守口径；本返修只增加归因，不通过移除选项或改策略来压低数字。
4. **独立路线另立无债对照**：若希望覆盖浏览器中的无债 35 回合 S，应新建独立无债策略/固定种子对照并单独标注，不修改当前 `independent` 的债务路径或把它从 B 改成 S。

## 7. 回滚建议

本次改动是隔离工作树中的模拟脚本、测试和方法文档，不改玩法代码、存档协议、原脚本或原 M0 数据。回滚只需撤销本次本地提交，保留 `docs/phase1/m0-baseline.json` 与 M0 脚本不动；不需要数据迁移。若后续整合后需要回退，从本次提交之前的基线 `eaf7024` 建隔离修复分支，不要回写已发布历史或共享分支。
