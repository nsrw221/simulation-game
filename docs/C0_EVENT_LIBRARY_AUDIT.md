# C0 事件库、内容资产与规则表达能力审计

- 日期：2026-12-17
- 基线提交：`194cf991b74cf2104a2e04ab17cbea806cf0c55b`
- 审计性质：只读审计；未修改生产代码、测试、事件、世界卡、存档、数值、奖励或已有文档。
- 唯一新增文件：`docs/C0_EVENT_LIBRARY_AUDIT.md`
- 审计方法：读取指定文档与源码；使用现有公开接口在内存中执行固定种子模拟；临时统计脚本未写入仓库。

## A. 基线与审计范围

### A.1 基线命令

```text
$ git status --short
（无输出，工作区干净）

$ git rev-parse HEAD
194cf991b74cf2104a2e04ab17cbea806cf0c55b

$ git log -5 --oneline
194cf99 docs: revise development roadmap and introduce content development track
194f683 test: characterize attribute and progression behavior before refactoring
052bee8 docs: audit P3.1 attribute and progression dependencies
e5a74e8 docs: add P1/P2 development changelog and release notes
0086d19 feat: complete P2 world cards and content registry
```

`npm test` 退出码 `0`：

```text
ℹ tests 144
ℹ suites 0
ℹ pass 144
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2063.9575
```

`npm run build` 退出码 `0`：

```text
> tsc && vite build
vite v8.4.4 building client environment for production...
✓ 34 modules transformed.
✓ built in 173ms
npm_build_exit=0
```

### A.2 阅读范围

已阅读：

- `README.md`
- `docs/DEVELOPMENT_PLAN.md`
- `docs/CONTENT_PLAN.md`
- `docs/ARCHITECTURE.md`
- `docs/P3_1_A_DEPENDENCY_AUDIT.md`
- `docs/P3_1_B_TEST_REPORT.md`

检查了 `src/scenarios/` 全部世界与事件、`src/core/types.ts`、`engine.ts`、`rules.ts`、`world-rules.ts`、`world-module.ts`、`world-schema.ts`、`local-driver.ts`、`api-driver.ts`、`free-action.ts`、`session.ts`、`time.ts`、`society.ts`、相关测试与 `src/ui/world-editor.ts`。

### A.3 审计边界

- 本报告只回答“现状是什么”和“当前引擎能表达什么”，不修复、不扩充、不设计新协议。
- 所有模拟只使用 `createGame`、`LocalDriver`、`applyChoice` 及合法的 `attemptBreakthrough`；没有直接改人物状态、flags、traits、阶段或结局条件，没有使用 `satisfyRequirement()`。
- 模拟状态只存在内存中，没有读写真实存档或 localStorage，没有调用真实 AI API。
- 有限样本未触发不等同于不可达；对未观察到的内容单独标注“未观察/待核实”。

## B. 三个世界的内容资产统计

### B.1 统计口径

- **普通事件**：世界 `Scenario.eventPool` 中的显式事件定义。
- **隐藏分支/隐藏结局**：`Scenario.hiddenBranches`；其中 `ending:'immediate'` 的才是 immediate 隐藏结局；没有 `ending` 字段的隐藏分支单独计数。
- **不混合统计**：
  - `LocalDriver` 的兜底事件 `quiet-interlude`（运行时 fallback，1 个事件、2 个选项）不进入三个世界的普通事件总数。
  - `buildFallbackEvents()` 为“事件池为空的 custom world”生成的 `wander`（1 个事件、2 个选项）不作为内置事件。
  - API 动态生成事件数量无法预先枚举，不进入本表。
- **带前置条件**：事件自身有 `minRealm`、`requiredFlag`、`excludedFlag` 或 `requirement` 任一字段；不等同于“有 `requirement` 对象”。
- **涉及剧情标记**：事件读取（`requiredFlag`、`requiredFlags`、`excludedFlags`）或写入（`setFlag`、`setFlags`）任一 flag 的事件。
- **多标签内容分类**：按 `CONTENT_PLAN.md` 的八类事件做人工多标签分类；分类不是引擎字段，见 B.3。

### B.2 基础统计

| 指标 | 修仙 cultivation | 都市 urban-life | 西幻 fantasy-adventure |
|---|---:|---:|---:|
| 普通事件数 | 15 | 6 | 6 |
| 事件选项总数 | 36 | 13 | 13 |
| 平均每事件选项数 | 2.400 | 2.167 | 2.167 |
| 可重复事件数（无 `once`） | 12 | 2 | 1 |
| 一次性事件数（`once:true`） | 3 | 4 | 5 |
| 带前置条件的事件数 | 8 | 4 | 5 |
| 带 NPC 影响的事件数（`npcEffects`） | 0 | 1 | 2 |
| 带社会状态影响的事件数（`effect.society`） | 4 | 0 | 0 |
| 带成长阶段变化的事件数（`setStage`） | 0 | 3 | 3 |
| 涉及剧情标记读写的事件数 | 7 | 6 | 6 |
| 隐藏分支总数 | 3 | 2 | 2 |
| 其中 immediate 隐藏结局数 | 1 | 2 | 2 |
| 其中非 immediate 隐藏分支数 | 2 | 0 | 0 |

补充口径：

- 修仙的 8 个前置事件全部来自 `minRealm` 和/或 `requiredFlag`；修仙普通事件没有使用 `requirement` 对象。都市 4 个、西幻 5 个前置事件使用 `requirement` 对象（都市含 `requiredFlags`/stats/minRealm，西幻含 `requiredFlags`/stats/minRealm）。
- 修仙没有事件级 `npcEffects`（0），但 `cultivationScenario` 有年度 `evolveYear` NPC 演化；不能把“没有事件级 NPC 效果”等同于没有 NPC 内容。
- 都市的 `npcEffects` 只出现在 `urban-overtime`；西幻只在 `fantasy-patrol`、`fantasy-oath-break` 出现。
- `once` 事件数 + 可重复事件数等于普通事件数（15/6/6）。
- 隐藏分支的 reward 不是普通事件效果；不纳入上面的选项总数。

### B.3 按 CONTENT_PLAN 事件分类的内容分布

分类为审计级人工多标签，按事件标题、叙事、条件和效果判断；同一事件可属于多个分类，因此各分类之和大于事件数。分类不是当前 `ScenarioEvent` 的数据字段。

| 分类 | 修仙（事件 ID） | 都市（事件 ID） | 西幻（事件 ID） |
|---|---|---|---:|
| 日常 | `market-day`、`mountain-rain`、`night-sword`（3） | `urban-overtime`、`urban-dinner`（2） | `fantasy-patrol`（1） |
| 机缘 | `herb-valley`、`sect-invite`、`ancient-cave`、`cave-return`、`world-event`（5） | 0 | `fantasy-ruins`（1） |
| 成长 | `inner-demon`、`rival-duel`、`tribulation`、`sect-exam`、`night-sword`（5） | `urban-review`、`urban-lead`、`urban-partner`（3） | `fantasy-trial`、`fantasy-captain`、`fantasy-legend`（3） |
| 人物关系 | `old-friend`、`rival-duel`（2） | `urban-overtime`、`urban-dinner`（2） | `fantasy-patrol`、`fantasy-oath-break`（2） |
| 连锁剧情 | `cave-return`、`tribulation`（2） | `urban-lead`、`urban-partner`、`urban-restructure`（3） | `fantasy-ruins`、`fantasy-trial`、`fantasy-captain`、`fantasy-legend`、`fantasy-oath-break`（5） |
| 组织与势力 | `sect-invite`、`sect-duty`、`sect-exam`（3） | `urban-review`、`urban-lead`、`urban-restructure`（3） | `fantasy-trial`、`fantasy-captain`、`fantasy-legend`（3） |
| 宏观世界 | `world-event`、`tribulation`、`refugees`（3） | 0 | 0 |
| 结局与隐藏（隐藏分支） | `sword-heart`、`reincarnate`、`ascend`（3） | `urban-partner-ending`、`urban-exit-ending`（2） | `fantasy-captain-ending`、`fantasy-oath-ending`（2） |

分类观察：

- 修仙的日常/机缘/成长/宏观类型较齐全，但许多事件彼此独立，且成长阶段事件不是通过普通事件触发的。
- 都市没有“机缘”和“宏观世界”普通事件；内容集中在职场成长、组织与关系，事件池只有 6 个。
- 西幻没有“宏观世界”普通事件，机缘事件只有 1 个（`fantasy-ruins`），大量事件属于成长/组织/连锁。
- 隐藏分支数量少（3/2/2）；都市与西幻所有隐藏分支都是 immediate 结局，没有“非 ending 的隐藏机缘分支”。

### B.4 运行时 fallback 与 AI 事件

- **本地驱动 fallback**：`src/core/local-driver.ts:8-15` 定义 `quiet-interlude`（2 个选项），在无 eligible 事件时使用；`src/core/local-driver.ts:17-36` 的 fallback 分支见代码。
- **自定义世界空事件池 fallback**：`src/core/world-module.ts:189-212` 的 `buildFallbackEvents()` 生成 `wander`（2 个选项），仅用于编译时 `mod.eventPool.length === 0` 的自定义世界（`world-module.ts:185`）。
- **AI 动态事件**：`src/core/api-driver.ts:159-181` 通过模型生成事件 JSON，不经过本地 `eventPool`；其数量不可枚举。
- 三个内置世界都有显式事件池，因此 B.1/B.2/B.3 不包含上述两个 fallback；AI 事件也不包含。

## C. 事件关联与剧情路线分析

### C.1 修仙事件关联表

| 事件 ID | 前置/条件 | 读取或写入的标记 | 直接后续/消费者 |
|---|---|---|---|
| `herb-valley` | 无 | 无 | 无；独立日常/机缘事件 |
| `sect-invite` | 无 | 写入 `sect-member` | `rival-duel`、`sect-duty`、`sect-exam`、隐藏 `sword-heart` |
| `inner-demon` | `minRealm:1` | 无 | 无；阶段门控的独立事件 |
| `ancient-cave` | `minRealm:2` | `seal` 写入 `cave-secret` | `cave-return` |
| `cave-return` | `minRealm:2`、`requiredFlag:cave-secret`、`once` | `open` 写入 `inheritance`；`share` 写入 `shared-inheritance` | `inheritance` → `tribulation`；`shared-inheritance` 无消费者 |
| `world-event` | 无 | 无 | 无 |
| `old-friend` | 无 | 无 | 无 |
| `rival-duel` | `minRealm:1`、`requiredFlag:sect-member` | 读取 `sect-member` | 无 |
| `tribulation` | `minRealm:3`、`requiredFlag:inheritance`、`once` | 写入 `thunder-tempered`；读取 `inheritance` | `thunder-tempered` 仅作为铁律匹配标记被引用，无后续状态消费者 |
| `market-day` | 无 | 无 | 无 |
| `mountain-rain` | 无 | 无 | 无 |
| `sect-duty` | `minRealm:1`、`requiredFlag:sect-member` | 分别写入 `sect-strict`、`sect-kind`、`heard-poor-disciple` | 无消费者 |
| `sect-exam` | `minRealm:2`、`requiredFlag:sect-member`、`once` | 写入 `sect-tournament` | 无消费者 |
| `refugees` | 无 | 无 | 无 |
| `night-sword` | `minRealm:1` | 无 | 无 |

### C.2 都市与西幻事件关联表

**都市**

| 事件 ID | 前置/条件 | 写入/读取标记 | 直接后续 |
|---|---|---|---|
| `urban-overtime` | 无 | `stay` 写入 `proven-skill` | `urban-review` |
| `urban-dinner` | 无 | `join` 写入 `networked` | 无消费者（死标记） |
| `urban-review` | `requirement`：`proven-skill`、comprehension 50；`once` | 写入 `promoted`、`setStage:1` | `urban-lead` |
| `urban-lead` | `requirement`：`promoted`、`minRealm:1`；`once` | 写入 `lead`、`setStage:2` | `urban-partner` |
| `urban-partner` | `requirement`：`lead`、`minRealm:2`、spirit 45、comprehension 60；`once` | 写入 `partner`、`setStage:3` | 隐藏 `urban-partner-ending` |
| `urban-restructure` | `requirement`：`minRealm:1`；`once` | `accept-package` 写入 `laid-off` | 隐藏 `urban-exit-ending` |

**西幻**

| 事件 ID | 前置/条件 | 写入/读取标记 | 直接后续 |
|---|---|---|---|
| `fantasy-patrol` | 无 | `track` 写入 `scouted` | `fantasy-ruins`、`fantasy-trial` |
| `fantasy-ruins` | `requirement`：`scouted`；`once` | 写入 `ruin-loot`；读取 `scouted` | 无消费者（`ruin-loot` 为死标记） |
| `fantasy-trial` | `requirement`：`scouted`、comprehension 45；`once` | 写入 `ranked`、`setStage:1` | `fantasy-captain` |
| `fantasy-captain` | `requirement`：`ranked`、`minRealm:1`；`once` | 写入 `trusted`、`setStage:2` | `fantasy-legend` |
| `fantasy-legend` | `requirement`：`trusted`、`minRealm:2`、mindset 55、comprehension 50；`once` | 写入 `captain`、`setStage:3` | 隐藏 `fantasy-captain-ending` |
| `fantasy-oath-break` | `requirement`：`minRealm:1`；`once` | `take-coin` 写入 `oath-broken` | 隐藏 `fantasy-oath-ending`；`refuse` 无后续 flag |

### C.3 隐藏分支关联

| 世界 | 分支 | 条件 | 结果类型 | 后续 |
|---|---|---|---|---|
| cultivation | `sword-heart` | `sect-member`、mindset 65、comprehension 55、minRealm 1 | 非 immediate 隐藏机缘；奖励 stats、`sword-heart`、rankBonus | `sword-heart` 标记无后续状态消费者；`secret:sword-heart` 用于评级 |
| cultivation | `reincarnate` | `dead:true`、mindset 55 | immediate 隐藏结局；奖励 mindset、`reincarnated`、rankBonus | `reincarnated` 无后续事件 |
| cultivation | `ascend` | minRealm 5、spirit 60、mindset 60 | 非 immediate 隐藏分支；奖励 `ascended` | 无后续事件；正常最高阶段仍触发“飞升”常规结局 |
| urban-life | `urban-partner-ending` | minRealm 3、`partner` | immediate 隐藏结局 | 无 |
| urban-life | `urban-exit-ending` | `laid-off` | immediate 隐藏结局 | 无 |
| fantasy-adventure | `fantasy-captain-ending` | minRealm 3、`captain` | immediate 隐藏结局 | 无 |
| fantasy-adventure | `fantasy-oath-ending` | `oath-broken` | immediate 隐藏结局 | 无 |

### C.4 路线结构识别

#### 完全孤立或无 flag 关联的事件

- 修仙中不读不写任何 flag 的事件：`herb-valley`、`inner-demon`、`world-event`、`old-friend`、`market-day`、`mountain-rain`、`refugees`、`night-sword`（8 个）。其中 `inner-demon`、`night-sword` 仍有 `minRealm` 门控，其余 6 个没有事件级 flag/阶段前置。
- 都市与西幻每个普通事件都读或写 flag，没有“完全无 flag 关联”的普通事件。
- “无 flag 关联”不等于“无内容价值”：这些事件提供属性变化、社会指标或日常节奏，但缺乏后续关联。

#### 具有后续影响的事件

- 修仙：`sect-invite`（`sect-member`）、`ancient-cave`（`cave-secret`）、`cave-return`（`inheritance`）有实际后续消费者；其余设置标记的事件没有后续事件消费。
- 都市：`urban-overtime`（`proven-skill`）、`urban-review`（`promoted`）、`urban-lead`（`lead`）、`urban-partner`（`partner`）、`urban-restructure`（`laid-off`）有后续消费者；`urban-dinner` 的 `networked` 无消费者。
- 西幻：`fantasy-patrol`（`scouted`）、`fantasy-trial`（`ranked`）、`fantasy-captain`（`trusted`）、`fantasy-legend`（`captain`）、`fantasy-oath-break`（`oath-broken`）有后续消费者；`fantasy-ruins` 的 `ruin-loot` 无消费者。

#### 多阶段剧情链（当前靠 flags + requirement 模拟）

- 修仙：`sect-invite:join → sect-member → rival-duel / sect-duty / sect-exam / 隐藏 sword-heart`；`ancient-cave:seal → cave-secret → cave-return → inheritance → tribulation`；`cave-return:share → shared-inheritance` 为无后续分支。
- 都市：`urban-overtime:stay → proven-skill → urban-review → promoted → urban-lead → lead → urban-partner → partner → 隐藏 urban-partner-ending`；`urban-restructure:accept-package → laid-off → 隐藏 urban-exit-ending`。
- 西幻：`fantasy-patrol:track → scouted → fantasy-ruins / fantasy-trial → ranked → fantasy-captain → trusted → fantasy-legend → captain → 隐藏 fantasy-captain-ending`；`fantasy-patrol:track → scouted → fantasy-oath-break:take-coin → oath-broken → 隐藏 fantasy-oath-ending`。

以上链条是**事件数据层面的条件串联**，没有引擎级“链 ID / 阶段 / 前置事件 ID / 延迟调度”字段。

#### 互斥路线

- 三个内置世界没有任何事件使用 `excludedFlag` 或 `requirement.excludedFlags` 声明互斥。
- 互斥主要来自：`once`、隐藏结局优先且立即结束、选择后 flag 不同。例如都市 `partner` 与 `laid-off` 路线、西幻 `captain` 与 `oath-broken` 路线、修仙 `inheritance` 与 `shared-inheritance` 分支。
- 没有声明式“同一轮只允许其中一个事件”或“事件 A 出现后永久禁止事件 B”的引擎字段。

#### 可能的循环或重复触发

- 非 `once` 事件可以无限重复；本地驱动只做最近 3 个时间线条目的避重（`local-driver.ts:28-35`），不是硬性冷却或次数上限。
- `quiet-interlude` fallback 不在 `scenario.eventPool` 中，也不受 `once` 约束，可作为 fallback 重复出现。
- 未发现静态 flag 依赖环（所有 required flags 均可追溯到显式 setter）；没有证据表明存在事件循环依赖。

#### 无明确来源的前置标记

- 三个内置世界的显式 `requiredFlag`/`requiredFlags` 均有显式 setter（见 C.1/C.2），没有发现静态无来源前置标记。
- 未发现内置事件使用 `requiredTraits` 或 `excludedFlag`/`excludedFlags`。
- 运行时 API 或自由行动可能引入额外 flags；本结论只针对显式事件定义。

#### 设置后没有消费者的标记

按“有 setter 但没有 required/requiredFlags 消费者”统计：

- 修仙：`sect-strict`、`sect-kind`、`heard-poor-disciple`、`sect-tournament`、`shared-inheritance`、`sword-heart`、`reincarnated`、`ascended`、`thunder-tempered`（`thunder-tempered` 只在铁律的 `forbiddenFlags` 中被引用，未见后续状态条件）。
- 都市：`networked`。
- 西幻：`ruin-loot`。

这些标记可能是为未来内容预留、用于记录选择结果或仅用于铁律/显示，不直接等同于缺陷；但当前事件库没有把它们转成后续剧情、条件或结局。

#### 可能不可达的事件与结局

- **不是静态缺失**：修仙的 `cave-return`、`tribulation` 需要 `cave-secret`/`inheritance`，静态链路完整；在简单策略中未触发，是因为策略没有选择 `ancient-cave:seal` 或没有完成前置条件。
- **已在有限合法模拟中观察**：
  - 修仙全部 15 个显式事件均在不同策略/种子中观察（`cave-return` 种子 1，`tribulation` 种子 2 的定向策略）。
  - 都市全部 6 个显式事件和两个 immediate 结局均观察（首选项策略与结构化策略合起来）。
  - 西幻全部 6 个显式事件和两个 immediate 结局均观察（首选项策略与结构化策略合起来）。
- **未观察到**：修仙隐藏分支 `ascend`；其静态条件（minRealm 5、spirit 60、mindset 60）看起来可能通过正常数值积累满足，但本轮没有验证正常路线可达，标记为待核实，不声称不可达。
- **重要边界**：有限种子/策略没有触发某事件，不能推出事件不可达；本报告只记录实际观察和策略原因。

## D. 事件调度能力矩阵

### D.1 调用链

1. `GameSession` 在开局、选择后、自由行动后请求下一回合（`session.ts:169-180`、`209-222`、`224-256`、`272-282`）。
2. 手动模式调用驱动 `presentTurn()`；本地驱动在 `local-driver.ts:42-55` 调用 `eventPool()` 和 `pickWeighted()`。
3. 本地 `eventPool()`（`local-driver.ts:17-36`）按阶段、flag、`once`、`checkRequirement` 过滤，再按最近 3 个时间线条目避重；无 eligible 时返回 `quiet-interlude`。
4. 选择经 `applyChoice()`（`engine.ts:82-104`）进入 `settleYear()`（`engine.ts:126-208`）；隐藏分支在每次结算后自动检查（`engine.ts:180-191,211-235`）。
5. API 模式调用 `ApiDriver.presentTurn()`（`api-driver.ts:173-181`），模型生成事件/选项，失败时才回退本地；其效果由 `sanitizeEffect()`（`rules.ts:13-61`）和运行时规则约束。

### D.2 能力表

| 能力 | 状态 | 证据与实际行为 |
|---|---|---|
| 事件筛选时机 | 已实现 | 手动抽事件在 `LocalDriver.presentTurn()`；每次 `GameSession` 请求下一回合时筛选；有 `pending` 时复用（`api-driver.ts:173-181`、`session.ts:169-180`、`local-driver.ts:42-55`） |
| 事件权重 | 已实现（本地） | `weight` 由 `pickWeighted()` 按总权重比例抽取（`rng.ts:13-28`、`local-driver.ts:45`）；API 模型不读取该权重池 |
| 不满足条件的事件 | 已实现（本地跳过） | `eventPool()` 过滤 `weight<=0`、`minRealm`、`requiredFlag`、`excludedFlag`、`once`、`checkRequirement`（`local-driver.ts:17-27`）；API 生成事件没有等价池过滤 |
| 一次性事件 | 已实现（本地） | `once` 事件用 `state.timeline` 的 `eventId` 集合排除已见事件（`local-driver.ts:19,25`）；API 生成事件没有 `eventId`，不参与此记录 |
| 冷却时间 | 部分实现/非正式 | 本地驱动避免最近 3 个时间线条目，并避开同标题（`local-driver.ts:28-35`）；没有事件级 cooldown 字段，API 事件无此机制 |
| 延迟触发 | 未实现 | `ScenarioEvent` 无延迟字段；调度只在当前 `presentTurn` 或动作后发生；依赖时间/条件的事件只能靠状态近似 |
| 指定事件优先触发 | 未实现（事件层） | 事件选择仅按权重；没有 priority 字段。隐藏分支在每次结算后按 `matchHiddenBranch()` 自动检查，优先级独立于普通事件池（`engine.ts:180-191`、`world-rules.ts:100-112`） |
| 事件互斥 | 未实现（声明式） | 没有事件 ID 级互斥字段；`excludedFlag`/`excludedFlags` 在内置事件中未使用；只能通过 flag/once/隐藏结局间接互斥 |
| 多阶段剧情 | 部分实现（数据串联） | flags + requirement 可以串联多事件；没有链 ID、链阶段、前置事件引用或链级调度；见 C.4 |
| 无可用事件的降级 | 已实现（本地） | `eventPool()` 返回 `quiet-interlude`（`local-driver.ts:8-15,36`）；API 请求异常时回退本地驱动（`api-driver.ts:177-181`），但 API 成功生成时不使用本地事件池门槛 |
| 不同时间单位影响事件频率 | 部分实现（间接） | 每次选择/自由行动推进一个时间单位并请求一个新事件；`time.ts:3-15` 与 `engine.ts:135-160` 决定日历推进；`WorldModule` 初始 `timeUnit:'month'`（`world-module.ts:173`），世界卡没有时间规则字段。没有按时间单位缩放的冷却/年度事件调度 |
| AI 与本地等价校验 | 部分实现（效果）/未实现（事件门槛） | API 事件的效果经过 `sanitizeEffect()`（`rules.ts:13-61`）、世界铁律和运行时 `checkEnding`；但 API 事件没有本地 `eventPool` 的 `minRealm`/flag/`requirement` 过滤，且 `eventId` 为空（`api-driver.ts:65-75,159-181`、`engine.ts:82-104`）。这是已确认的 A-06 |

### D.3 调度结论

- 本地事件系统具备基础的**权重 + 条件 + once + 最近避重 + fallback**能力。
- 没有事件级冷却、延迟、优先级、声明式互斥、链模型或事件包调度。
- 事件按“每次行动一个事件”工作；时间单位改变日历与年度触发，但没有自动按周/月/季/年重新计算事件频率。
- API 属于独立的事件生成路径，不是本地事件池的等价执行器；两者只在效果清洗和部分运行时规则上收敛。

## E. 规则表达能力矩阵

分类：A = 无需修改源码、仅通过世界卡配置；B = 可用现有机制间接表达但有明显限制；C = 必须修改引擎源码才能完整实现；D = 尚无法确认。对存在“标签级近似”的能力，明确不把它算作完整原生支持。

| 能力 | 分类 | 当前可用字段/限制与代码证据 |
|---|---|---|
| 自定义属性 | **C**（新 key）；B（仅改标签/描述） | `WorldModule.attributes` 只能声明 3–4 项，且 `key` 必须是 `health/spirit/comprehension/mindset`（`world-schema.ts:5,288-304`；`types.ts:116-120`）；`attributeLabel()` 只改显示（`attributes.ts:12-20`）。更换名称不等于新增属性 |
| 属性上下限 | **C** | `clampStat()` 固定 0–100（`rules.ts:3-6`）；`initialStats` 校验 0–100（`world-schema.ts:404-418`）；世界卡没有 min/max 字段 |
| 自定义资源（粮食、银两、现金、门派贡献等） | **C** | `WorldState` 只有固定 `Stats`、`flags`、`society`（`types.ts:228-256`）；`society` 只有 stability/prosperity；flags 是布尔标记，不能作数值资源；世界卡顶层无资源字段（`world-schema.ts:8-13`） |
| 成长阶段 | **A（声明）**；B（行为耦合） | `realms` 可声明 2–12 个阶段；`minRealm`/`setStage` 可用（`world-schema.ts:368-376`、`engine.ts:62-64`）；但阶段同时控制社会身份、评级和结局（见 E/ I 及 P3.1-A），不能独立配置规则 |
| 社会身份 | **B**（仅名称） | `socialRanks` 只替换展示名称；位置仍取 `realmIndex`（`society.ts:9-31`、`world-schema.ts:377`）；无独立官职、门派身份、企业职位或身份变化机制 |
| 人物关系 | **B** | 世界卡可声明静态 NPC（`WorldNpcDef`，`types.ts:331-340`；`world-schema.ts:307-327`）和 `npcEffects`（affinity/memory/lastAction）；关系值只由 cultivation 的 `evolveYear` 等现有逻辑演化，世界卡没有通用关系/目标演化字段（`types.ts:132-139`） |
| 事件选项（行动定义） | **A** | `eventPool[].choices` 可声明标签、结果文本和效果；受 `world-schema` 的事件/选项白名单约束（`world-schema.ts:197-234`） |
| 自由行动规则 | **C** | 行动类别和收益/风险由固定 `ACTION_RULES`（`free-action.ts:31-92`）决定；世界卡没有行动规则字段；`parseLocalAction()` 关键词也固定（`free-action.ts:94-112`） |
| 事件触发条件 | **A（白名单子集）**；B（新条件） | 可用字段：`minRealm`、`maxRealm`、`minAge`、`maxAge`、`dead`、`stats`、`society`、flags、traits（`world-schema.ts:79-93`；事件级 `minRealm`/flag/once 见 `world-schema.ts:197-204`）；不能新增条件变量 |
| 事件效果 | **A（白名单子集）**；B（自定义资源/实体） | 可用字段：stats、lifespan、clear/reset 以外的 flags、`setStage`、society、npcEffects、addMemory（`world-schema.ts:120-147`；`engine.ts:53-79`）；没有自定义资源、组织、地图或实体效果 |
| 时间推进 | **B（全局单位）**；C（世界规则） | `time.ts:6-15` 和 UI 支持 week/month/quarter/year；`WorldModule` 没有时间规则字段，编译时 `timeUnit` 固定初始为 month（`world-module.ts:173`）；不能声明每行动耗时、延迟或年度事件频率 |
| 世界状态 | **B** | 只有 `society.stability/prosperity` 和 `flags`；无自定义世界指标、组织、地区、资源实体（`types.ts:228-256`；`world-schema.ts:8-13` 无对应字段） |
| 结局条件 | **B** | `hiddenBranches` 可用现有条件字段并声明 `ending:'immediate'`（`world-schema.ts:264-285`）；常规死亡/寿终/最高阶段结局由引擎固定（`engine.ts:211-235`）；不能声明任意结局触发规则 |
| 评级规则 | **B（仅风格）**；C（权重/规则） | 世界卡只能声明 `rankStyle`（`world-schema.ts:347-348`）；分数权重、最高属性、称号池和阈值在 `ranking.ts:13-19,42-49,109-155` 固定 |
| 天赋与装备 | **C** | `TalentDef`/`EquipmentDef` 和固定四维池在代码中（`talents.ts:67-104`、`equipment.ts:14-41`）；世界卡没有天赋映射/装备定义字段；`TalentScope` 只筛选现有池（`talents.ts:33,90-92`） |
| 内容依赖 | **A（世界级、仅存在性）** | `WorldModule.dependencies` 和世界卡存储检查依赖 ID 是否存在（`world-schema.ts:354-365`、`world-store.ts:110-115`）；没有版本约束、事件包级依赖或内容组合语义 |
| 事件包组合 | **C** | 没有 event pack 结构、组合、启停或事件级依赖；`dependencies` 只是世界 ID 列表，未实现 package composition |

### E.1 典型限制

- 世界卡允许字段清单见 `world-schema.ts:8-13`；没有 `resources`、`actions`、`timeRules`、`ratingConfig`、`talentMap`、`eventPacks`、自定义世界状态实体等顶层字段。
- 世界编辑器表单覆盖属性、阶段、社会层级、初始属性、rankStyle、lifespanLabel、allowBreakthrough、世界规则、隐藏分支等（`world-editor.ts:175-200`）；事件池/NPC 仍需导出/导入 JSON 编辑，编辑器不是完整事件内容编辑器。
- “更换属性名称”是 B 级的显示适配；“使用 flags 模拟资源”是 B 级的布尔近似；“关闭 allowBreakthrough”是 C 级成长的开关，不是任意成长规则。

## F. 三个假设世界的泛化分析

以下场景只用于验证表达边界，未创建世界卡、未实现功能。

### F.1 明末生存世界

需求：粮食/银两/人口独立资源；灾荒影响粮价；粮价影响民生和秩序；官职不依赖个人战斗力。

- **当前可表达部分**：用 `society.stability/prosperity` 表达民生和秩序；用 flags 记录二元历史事件；用 `realmIndex`/`socialRanks` 显示某种身份阶段；用事件 `requirement.society` 让某些事件依赖社会指标。
- **当前无法表达**：粮食、银两、人口不是固定四维或 flags 可表达的数值；没有资源存储、资源阈值条件、资源效果、粮价等派生变量；灾荒→粮价→民生/秩序的后继因果和延迟变化没有机制；官职与战斗力无法独立，因为官职若使用 `realmIndex` 会同时影响社会倍率/评级，战斗能力仍由固定 stats 和突破系统绑定。
- **需要的底层机制**：自定义数值资源/世界状态；事件条件与效果对该状态的读写；派生/延迟效果或后续事件；独立于战斗/成长阶段的身份与权力模型。

证据：`types.ts:228-256`（世界状态字段）、`world-schema.ts:8-13`、`world-schema.ts:79-93,120-147`（条件和效果白名单）、`society.ts:9-31`（身份来自 `realmIndex`）、`free-action.ts:31-92`。

### F.2 都市商业世界

需求：现金/负债/企业资产；职业晋升与专业能力分别变化；商业决策延迟收益/损失；企业经营影响后续事件。

- **当前可表达部分**：`urban-life` 已能用 `realmIndex` + `setStage` 模拟职业阶段，用 `comprehension` 模拟专业能力，用 flags 记录二元商业节点，用 `socialRanks` 显示职位标签，用事件条件/隐藏分支做后续剧情；`society` 可模拟两种全局指标。
- **当前无法表达**：现金、负债、企业资产等连续变量；资产负值/成本/收益计算；企业实体和经营结果；延迟到未来回合的收益/损失；事件依赖动态财务阈值；职业晋升与专业能力分别变化的独立规则（当前晋升写 `realmIndex`，会牵动社会与评级；专业能力只能用固定 `comprehension` 近似）。
- **需要的底层机制**：世界级数值资源/企业实体；资源读写条件和效果；延迟/计划事件或回合外结算；独立的职业身份/职位模型；必要时世界化行动规则与评级。

证据：`WorldState` 无资源字段（`types.ts:228-256`）；世界卡无资源/企业/延迟字段（`world-schema.ts:8-13`）；晋升事件直接 `setStage`（`urban.ts:73` 等）；固定属性/阶段耦合见 P3.1-A A-01/A-02/A-03。

### F.3 武侠江湖世界

需求：门派身份与武学境界分别变化；多条独立武学成长路线；师徒/敌对关系；秘籍获取触发后续剧情。

- **当前可表达部分**：可以用 `flags` 表示门派归属和秘籍是否取得；用事件 `requiredFlag`/`requiredFlags` 串起秘籍→后续事件；用 `.hiddenBranches` 写结局；用静态 NPC + `npcEffects` 表达好感/关系提示；用 `stats` 近似若干武学能力。
- **当前无法表达**：多个彼此独立的武学成长层级（flags 只能表示布尔路线，不能稳定记录等级/进度；`realmIndex` 只有一个总阶段；固定四维不够表达多种武学）；门派身份与武学境界独立变化且不互相牵动社会/评级；通用师徒、敌对关系网络和关系演化（静态 NPC 只有 affinity/lastAction 等基础字段）；秘籍引发的复杂多分支、延迟或互斥线索链（当前只能靠 flags 手工串联）。
- **需要的底层机制**：多条独立成长轨道或资源化武学进度；独立身份/门派实体；更通用的人际关系状态与事件效果；显式事件链/延迟/互斥（取决于 C2 设计）。

证据：`types.ts:102-139`（固定四维/单一 realmIndex）、`types.ts:331-340`（静态 NPC 字段）、`world-schema.ts:79-93,120-147`、`world-module.ts` 的事件导入/编译、`local-driver.ts:17-27` 的 flag 门控。

### F.4 泛化结论

当前引擎可表达“固定四维 + 单一成长阶段 + flags + 两种社会指标 + 静态 NPC + 白名单条件/效果”的世界内容，并已能支撑都市/西幻的最小闭环；但一旦世界需要独立资源、独立身份、多成长轴、延迟/派生因果或世界专属行动/评级规则，就必须新增底层机制。**标签替换、flag 近似和关闭突破不能当作这些能力的完整实现。**

## G. 实际模拟验证结果及限制

### G.1 方法

- 使用公开接口：`createGame(scenario,'local',seed)`、`LocalDriver.presentTurn()`、`applyChoice()`；修仙策略额外调用合法的 `attemptBreakthrough()`。
- 种子：基线实验使用 `1..50`，每局最多 80 回合；结构化策略使用 `1..50`，每局最多 200 回合；定向洞府链搜索使用 `1..100` 种子内的合法策略，找到种子 1/2 的结果。
- 状态只在内存中；不读写真实存档，不调用真实 API；没有直接修改 `characters.player` 的 stats/realmIndex/flags/traits/ending；没有 `satisfyRequirement()`。
- 首选项策略：每个事件选择第一个选项。结构化策略在城市/西幻按事件 ID 选择既定合法路线，在修仙按 flag 链和手动突破策略选择。
- `GameSession.start()` 不暴露种子参数，因此本审计使用同一本地驱动和引擎的 `createGame` 路径；不验证 UI 存档事务。

### G.2 首选项策略（50 种子 × 最多 80 回合）

| 世界 | 总回合/均回合 | 结束 | 观察到显式事件 | fallback 次数 | 结局分布 |
|---|---:|---:|---|---:|---|
| cultivation | 3152 / 63.04 | 50/50 | 7/15 | 0 | 轮回逆命 50 |
| urban-life | 253 / 5.06 | 50/50 | 6/6 | 0 | 离开写字楼 45；合伙人之路 5 |
| fantasy-adventure | 250 / 5.00 | 50/50 | 5/6 | 0 | 背誓者 50 |

首选项事件重复计数（按出现次数）：

- 修仙：`herb-valley` 550、`market-day` 530、`mountain-rain` 464、`refugees` 447、`old-friend` 441、`sect-invite` 426、`world-event` 294。未触发：`inner-demon`、`ancient-cave`、`cave-return`、`rival-duel`、`tribulation`、`sect-duty`、`sect-exam`、`night-sword`。原因是策略不进行突破、也没有选 `seal` 等 flag 前置；不是静态不可达。
- 都市：`urban-dinner` 60、`urban-lead` 28、`urban-overtime` 65、`urban-partner` 5、`urban-restructure` 45、`urban-review` 50。
- 西幻：`fantasy-captain` 28、`fantasy-oath-break` 50、`fantasy-patrol` 72、`fantasy-ruins` 50、`fantasy-trial` 50；`fantasy-legend` 未触发。原因是首选项在 `fantasy-oath-break:take-coin` 直接走背誓结局，路线在到达 legend 前结束。

### G.3 结构化策略（50 种子 × 最多 200 回合）

| 世界 | 策略摘要 | 总回合/均回合 | 结束 | 显式事件覆盖 | fallback | 结局 |
|---|---|---:|---:|---|---:|---|
| urban-life | 固定选择 stay/join/apply/take/accept/stay | 380 / 7.60 | 50/50 | 6/6 | 0 | 合伙人之路 50 |
| fantasy-adventure | 巡逻追查至理解≥50；遗迹进入；考核通过；拒绝背誓；接任团长 | 513 / 10.26 | 50/50 | 6/6 | 63 | 佣兵团的旗帜 50 |
| cultivation | 合法手动突破；按 flag 链选择 sect-invite join、ancient-cave explore 等 | 1714 / 34.28 | 50/50 | 13/15 | 0 | 飞升（50 局；回合数不同） |

修仙结构化策略未触发 `cave-return`、`tribulation`：策略在 `ancient-cave` 选择 `explore`，没有取得 `cave-secret`；这不是事件不可达。`sect-duty`、`sect-exam`、隐藏 `sword-heart` 等已在该样本中触发。

### G.4 定向洞府链验证

将策略改为 `ancient-cave:seal` 后：

- 种子 1：32 回合，观察到 `cave-return`，最终飞升；未在同一局观察到 `tribulation`。
- 种子 2：40 回合，观察到 `cave-return` 与 `tribulation`，最终飞升。
- 在这组策略/种子中，修仙 15/15 个显式事件均至少被观察到一次。

### G.5 隐藏结局与不可达判断

- 都市两个 immediate 隐藏结局（合伙人、离开写字楼）均被实际策略/种子观察到。
- 西幻两个 immediate 隐藏结局（背誓者、佣兵团的旗帜）均被实际策略/种子观察到。
- 修仙 `reincarnate` 在首选项 50 局中全部被观察到；`sword-heart` 在结构化/定向样本中通过 `secret:sword-heart` 观察到；`ascend` 未观察到，保留为待核实，不声称不可达。
- 没有执行真实存档往返、UI 点击或真实 API 调用；这些不属于本轮 F 的模拟范围。

### G.6 限制

- 固定策略和有限种子只能证明样本内行为，不能代替全策略/全路径可达性证明。
- 首选项策略会快速收敛到单一结局，不能用于估计全部内容质量；结构化策略证明“至少有一种合法策略”可到达目标，但不证明普通玩家容易发现。
- 回合数上限使部分长路线可能被人为截断；本轮所有模拟均在 80/200 回合内结束，未观察到因达到上限而中止的局。
- 本审计没有真实 AI API、网络、真实时间等待、持久化存档或 UI 交互数据。

## H. AI 内容生产准备度

### H.1 可用材料

| 材料 | 现状 | 证据/缺口 |
|---|---|---|
| 清晰世界设定 | 部分具备 | 三个内置世界有 `background`、`lorebook`、事件文本；但没有面向外部作者的世界设定模板或资料包 |
| 事件字段说明 | 部分具备 | `types.ts`/`world-schema.ts` 是 schema 事实来源；世界编辑器提示字段；没有独立的内容作者字段手册 |
| 合法条件/效果清单 | 部分具备 | `world-schema.ts` 白名单、`world-rules.ts` 执行逻辑、P3.1-A 审计可参考；没有简洁的作者可读清单与示例 |
| 标准参考事件 | 部分具备 | 三个世界有事件和测试，但没有“参考事件 + 为什么这样写”的标注样例集 |
| 连锁剧情示例 | 部分具备 | 已有 flag 串联（如洞府链、都市晋升链），但没有文档化标准范例或链模板 |
| 属性与阶段定义 | 部分具备 | 世界卡可声明标签/阶段/初始值；作者指南未整理；真实变量仍是固定四维 |
| 合法 ID 与引用规则 | 部分具备 | `world-schema.ts`、`world-store.ts` 校验 ID/引用/重复/依赖；缺少面向作者的规则速查 |
| 内容导入及校验工具 | 具备基础 | 世界编辑器可导入预览、校验错误提示、导出、复制编辑（`world-editor.ts`）；没有独立 CLI 内容校验器或批量校验流程 |
| 可复现内容验收 | 部分具备 | P3.1-B 提供固定种子正常路线与 `[LEGACY]` 路线；缺少 C1 内容清单、标准路线矩阵和自动审计命令 |

### H.2 准备度结论

项目已有可作为“事实来源”的代码 schema、内置事件和正常路线测试，也有世界编辑器的导入/导出/校验基础；但**尚未形成可直接交给独立 Gemini/Kimi 模型的一整套自包含内容创作包**。主要缺口是作者向字段/条件/效果文档、标注参考事件、连锁示例、ID/引用速查和统一的内容验收流程。建议由 C1 补齐，不需要先设计全新 JSON 协议。本审计未调用外部 AI，也未生成正式事件。

## I. 已确认问题、风险及代码证据

### I.1 已确认内容资产与机制问题

#### C0-01【中】都市与西幻事件池过小，首选项策略快速收敛到单一结局

- **证据**：都市 6 个普通事件、2 个可重复；西幻 6 个普通事件、1 个可重复（B.1）；首选项 50 种子分别平均 5.06/5.00 回合结束，45/50 都市走向离开写字楼、50/50 西幻走向背誓者（G.2）。
- **触发条件**：玩家持续选择相近选项或进入早期结局；事件池不大且部分 once 事件决定结局。
- **影响**：单局可玩内容短、不同种子体验差异有限，重复游玩价值不足；这不代表没有完整闭环，而是内容深度不足。
- **测试/证据范围**：固定首选项策略样本，不代表所有玩家策略；不存在总事件数量目标。

#### C0-02【中】多个剧情标记没有消费者，部分选择没有后续内容

- **证据**：修仙 `sect-strict`、`sect-kind`、`heard-poor-disciple`、`sect-tournament`、`shared-inheritance`、`sword-heart`、`reincarnated`、`ascended`、`thunder-tempered`；都市 `networked`；西幻 `ruin-loot` 无后续状态消费者（C.4；来源见 `src/scenarios/cultivation-events.ts`、`urban.ts`、`fantasy.ts`）。
- **触发条件**：玩家选择设置这些标记的分支。
- **影响**：选择可能只有即时数值/文本变化，没有后续事件/结局/状态差异；削弱选择有效性和世界因果感。
- **说明**：部分标记可能是未来预留或记录用途，不直接等同于缺陷；需要 C1 定义“有意死标记/结算标记”与“未完成剧情”。

#### C0-03【中】修仙洞府/雷劫链对策略高度敏感，正常路线可发现性不足

- **证据**：`ancient-cave` 的 `explore` 与 `seal` 是不同选择（`cultivation-events.ts` 约 89-109 行）；只有 `seal` 写入 `cave-secret`，才能触发 `cave-return`；`cave-return` 的 `open` 才写入 `inheritance`，才能触发 `tribulation`。首选项 50 种子只覆盖 7/15 事件；结构化策略因选择 explore 只覆盖 13/15；改为 seal 后种子 1/2 分别观察到 cave-return/tribulation（G.2-G.4）。
- **影响**：内容本身可达（有合法路线证据），但玩家容易进入“看起来很多事件却永远看不到”的体验；需要 C1 明确关键路线提示、内容层级和退出/替代路径。
- **说明**：不是静态不可达，也不是要求增加自动导航。

#### C0-04【中】事件调度缺少声明式冷却、延迟、优先级、互斥与链模型

- **证据**：`ScenarioEvent` 字段只有固定条件/once/choices（`types.ts:172-185`）；本地事件池只做近期避重（`local-driver.ts:17-36`）；权重只由 `pickWeighted` 决定（`rng.ts:13-28`）；无延迟/优先级/事件互斥/链字段。多阶段目前只能靠 flags + requirement（C.4）。
- **影响**：内容作者可以手工模拟简单链，但难以表达延迟后果、并行/互斥剧情、全局事件优先和内容包组合；复杂世界内容将受限于引擎能力。
- **说明**：这是能力缺口，不等于应立刻建设完整调度器；先由 C1/C2 验证内容是否需要。

#### C0-05【中/高】API 事件生成不等价于本地事件池过滤（已知 A-06）

- **证据**：本地 `eventPool()` 过滤 `minRealm`、flags、`once`、`requirement`（`local-driver.ts:17-27`）；API `presentTurn()` 直接解析模型场景（`api-driver.ts:159-181`），事件没有 `eventId`，`applyChoice()` 不重查事件池条件（`engine.ts:82-104`）。P3.1-A A-06 已记录，P3.1-B 已复现。
- **影响**：API 模式可能提前生成不属于当前阶段的剧情，内容作者无法用本地事件池条件约束 AI 事件。
- **风险**：这是现有高优先级内容一致性风险，应先于 C3 事件扩充处理。

#### C0-06【中/高】内置快照与无效快照回退影响内容版本可复现性（已知 A-04/A-05）

- **证据**：builtin 快照只有 ID/版本（`world-module.ts:421-436`）；cultivation 无卡（`registry.ts:18-22`）；无效快照被 `save.ts:241,267` 丢弃并由 `session.ts:54-62` 补当前世界；P3.1-B 已复现。
- **影响**：内容修改后旧修仙局可能运行当前内容，难以保证事件路线/结局复现；内容验收应区分卡世界和 builtin 世界。

#### C0-07【中】固定四维/单一 realmIndex/固定社会身份限制内容表达（已知 A-01–A-03）

- **证据**：`Stats`/`Character.realmIndex`/`Scenario.realms` 固定（`types.ts:102-139`）；属性 key 校验固定（`world-schema.ts:288-304`）；社会身份由 `realmIndex` 推导（`society.ts:9-31`）；世界卡无资源/独立身份/自由行动规则字段（`world-schema.ts:8-13`）。
- **影响**：明末资源与官职、都市财务/企业、武侠多武学轨道等目标世界无法仅靠现有世界卡表达（F）。
- **说明**：这是 P3.1-A 已记录的架构债务；C0 从内容角度再次确认，不将其标记为 C1 可自行修复的问题。

### I.2 代码证据与现有测试

- 事件调度与 fallback：`src/core/local-driver.ts:8-55`、`src/core/rng.ts:13-28`、`src/core/session.ts:169-222,272-282`。
- 规则执行与效果：`src/core/engine.ts:53-104,126-235`、`src/core/rules.ts:13-61`、`src/core/world-rules.ts:14-138`。
- 条件/效果白名单：`src/core/world-schema.ts:79-147,197-234,288-304,368-418`。
- API 差异：`src/core/api-driver.ts:65-83,159-181`；快照：`src/core/world-module.ts:421-467`、`src/core/save.ts:241,267`。
- 模拟没有直接修改状态的代码路径：`createGame`/`LocalDriver.presentTurn`/`applyChoice`/`attemptBreakthrough`（见 G.1）；未调用 `satisfyRequirement()`。

## J. C1 事件设计规范的建议范围

C1 应优先把“内容作者可执行的材料”补齐，而不是先设计新协议或设定事件数量目标：

1. **世界观与内容模板**：世界背景、事件类型、主角定位、初始状态、阶段与结局边界；以现有 `WorldModule` 字段为准。
2. **事件字段参考**：面向作者的 `ScenarioEvent` 字段说明、必填项、可选条件、选项结构和限制；同步说明现有字段与引擎行为的差异。
3. **合法条件与效果清单**：按当前白名单列出支持的条件、效果、范围、引用类型、失败处理和示例；明确哪些能力只能靠 flags/既有机制近似。
4. **ID/引用规则**：世界 ID、事件 ID、选项 ID、NPC ID、flag、trait、阶段下标、属性 key 的命名与引用规则；说明旧卡/旧档约束。
5. **标准参考事件与反例**：至少一组事件示例、一组伪选择/无后续 flag 反例、一组条件门控错误示例；说明为什么不合格。
6. **连锁与状态卫生**：flag 的来源和消费者登记、终结分支处理、一次性事件/重复事件、独立事件与后续事件的设计规范；不先要求新链协议。
7. **内容验收清单**：每个事件是否有明确触发、可见后果、合理条件、路线位置、是否影响后续；每个世界是否有主题/类型/结局/正常路线检查。
8. **可复现验收**：固定种子与合法路线的内容验收流程、覆盖记录、未触发说明和失败记录；以现有公开接口为限。
9. **AI 辅助生产流程**：向外部模型输入的字段说明/示例/校验输出格式与人工审核关口；不得直接发布未经审查的输出。

不在 C1 阶段设计完整新 JSON 协议、不规定必须新增多少事件、不确定未经验证的数值阈值。

## K. 后续开发优先级建议

### K.1 可以立即通过内容扩充解决的问题

- 为无消费者 flag 增加后续内容（或明确其记录/预留用途），尤其是修仙 `sect-strict/sect-kind/...`、都市 `networked`、西幻 `ruin-loot`。
- 扩充都市/西幻的事件池与路线，补充都市缺失的机缘/宏观事件、西幻缺失的宏观事件；增加关系、势力与结局分支的后续内容。
- 为修仙洞府/雷劫链提供更清楚的线索提示和替代路线；为大量独立事件建立可选的前后关联（不强行增加事件数量目标）。
- 整理 C1 作者规范、标准事件和内容验收清单，供人工和外部模型内容生产使用。

### K.2 必须先修复的正确性缺陷

- **A-06**：API 事件缺少与本地事件等价的 `minRealm`/flag/requirement 门控；在扩大 API 内容生产前应修复或明确约束。
- **A-04/A-05**：内置修仙快照与无效快照静默回退会使内容更新改变旧局规则；内容验收/旧档复现前应处理。
- 这些修复不由内容扩充替代，也不属于 C0 的修复范围。

### K.3 必须先完成的引擎能力（按内容需求证据排序，需 C1/C2 确认）

1. 可声明数值资源/世界状态及事件条件/效果读写（支持 F.1/F.2 的资源需求）。
2. 独立于成长阶段的社会身份/职位/门派身份（支持明末官职、都市职业与武侠门派）。
3. 多成长轨道或可配置成长规则（支持多条武学路线；不是简单加属性标签）。
4. 世界级行动规则/时间规则/评级规则（若内容需要世界专属玩法，见 E）。
5. 事件链/延迟/冷却/互斥/优先级的最小必要模型（若 C2 内容设计证明必须；先记录依赖，不预设完整协议）。
6. 事件包组合与更细的内容依赖/版本规则（支持社区内容包；不等同于现有世界级 `dependencies`）。
7. 通用 NPC 关系/目标/演化与跨世界天赋装备映射（分别与 P3/P5 协调）。

### K.4 可以暂缓的远期功能

- 完整事件包市场、任意脚本/插件运行时、复杂链调度器或全局社会仿真，只有 C1/C2 证明有真实内容消费者后再立项。
- 跨世界内容联动（C5）与跨世界天赋/装备映射（P5）应在来源/版本/兼容规则明确后推进；当前不把它们当作 V1.0 必须完成项。
- 多人联机、持久化 MUD、完整地图探索不进入当前 V1.0 必须实现范围。
- 不在 C0 中确定事件数量目标或完整新协议；C1/C2 先验证内容与机制需求。

### K.5 优先级结论

1. **C1（内容规范）和内容资产修补可先于大规模引擎扩张**：先把作者材料、死标记、路线可读性和都市/西幻内容缺口补齐。
2. **A-06 与 A-04/A-05 应在扩大事件和 AI 内容生产前处理**，否则内容验收和旧局一致性会被底层行为污染。
3. **资源、独立身份、多成长轨道等引擎能力**应由 F 类假设世界和 C1/C2 需求驱动，先做最小能力与测试，不做一次性大重构。
4. **不通过增加测试数量或事件数量来代替可玩性验收**；后续 C1/C3 使用工程、内容和游玩三类验收（见 `DEVELOPMENT_PLAN.md` 第 5.1 节）。
