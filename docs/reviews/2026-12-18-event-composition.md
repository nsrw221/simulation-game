# 2026-12-18 事件与选项组合实现：开发模型自审

> **性质说明**：本文是开发模型 DeepSeek Harness（雪纺）在实现完成后的自我审查，**不是第三方独立审查**。结论以本分支实际 Git 差异、源码、自动化测试和固定种子复算为依据；未测量的内容均标为未验证，不把测试通过等同于制作人验收通过。

## 1. 基线与提交

- 基线主线：`bc0ad829379ba3a88592482e2df913b0116ea2f9`（`main` / `origin/main`）
- 设计基线：`6f91631`（`feature/event-composition`，含[事件与选项组合设计](../EVENT_COMPOSITION.md)和初始交接）
- 本次实现提交：`e8283e853ffdb7072e497fd3ce786d6dd8fc34d3`（`feat: compose event choices from reusable sources`）
- 首轮复核返修提交：`993735c456b542eeee2f1383d1051f98e580e917`（`fix: gate shared inheritance option and guard API exclusive effects`）
- 开发分支：`feature/event-composition`，独立工作区 `/root/workspace/simulation-events`
- 未合并 `main`、未发布版本、未打标签、未新增或修改依赖；待棉麻独立复核。
- 实现提交差异：

```text
 src/core/event-composition.ts    |  81 ++++++
 src/event-composition.test.ts    | 144 ++++++++++
 src/p3-event-composition.test.ts | 607 +++++++++++++++++++++++++++++++++++++++
 src/scenarios/cultivation.ts     |  62 +++-
 src/scenarios/urban.ts           |  43 ++-
 5 files changed, 926 insertions(+), 11 deletions(-)
```

## 2. 实际修改的文件、接口与行为

| 文件 | 实际变化 |
|---|---|
| `src/core/event-composition.ts`（新增） | 新增只读情境类型 `EventSituation`（原型 ID、已绑定参与者、动机、事实）、`ChoiceSource`（来源 ID、适用条件、具体行动）和 `composeChoices(situation, sources)`。按来源声明顺序汇合；拒绝空/重复来源 ID、空/重复选项 ID、空行动/结果文本、无效果的选项、适用来源没有行动以及最终没有选项；对每个选项做深克隆，避免来源之间共享可变效果。模块内不出现任何具体人物名或剧情标记名，不读取随机数、不修改状态。 |
| `src/scenarios/cultivation.ts` | `resolveCompanionRequest` 在确定性绑定参与者后构造短暂情境（`archetypeId`、参与者快照、`motive`、`flags`/`year`），通过 `choice/base`（原有全部目标行动和婉拒）与 `choice/experience`（仅“存活的 `npc_su` + 修行动机 + `shared-inheritance`”时追加）组装选项。新选项 `use-shared-inheritance` 复用现有 `ChoiceEffect`，有明确灵力代价（灵力 -3，悟性 +3，心性 +1）、玩家记忆、苏晚晴好感/记忆/最近行动，不设置任何 flag；只有命中条件时正文追加古修手书来由。`buildCompanionRequest` 的候选准入与参与者抽取逻辑未改。 |
| `src/core/types.ts`、`src/core/api-driver.ts`（返修） | 见 §7：`Scenario` 增加代码侧可选 `canAcceptApiEffect(state, effect)` 守卫；API 原创内容未匹配静态事件时，手动与自动路径在回退前检查该守卫，不把结果写进世界卡/快照/存档，也不消耗随机。 |
| `src/scenarios/urban.ts` | 静态建卡时用**同一个** `composeChoices` 组装两版调整的选项：基础来源提供 `accept-package`/`stay`，内推来源仅在 `facts.networked === true` 时追加 `apply-transfer`。两个原事件 ID、条件、标题、叙述、权重、选项顺序、文案、效果、共同互斥 `restructure-done` 和角色文本均保留；`urbanWorld` 运行时 JSON 与改动前比对完全一致。 |
| `src/event-composition.test.ts`（新增） | 4 项通用组合函数契约测试：顺序汇合、无适用扩展保留基础选项、拒绝重复/空 ID 与空选项/占位文案、克隆效果、跳过不适用来源。 |
| `src/p3-event-composition.test.ts`（新增） | 10 项集成/回归测试：候选生成纯函数性、共享传承新选项、反例作用域、初始目标分类可达、固定种子正常开局路径、pending 读档冻结、看海同一列表、都市两版组装与互斥、模拟 API 静态匹配/防伪造、青灯拆篇独立性与旧 pending/手动/看海。 |

### 通用组合函数的输出约束

- 输入只读，不写 `WorldState`、`rngState`、世界卡或存档；换一个求助者不会把某个人的经历移植过去，因为是否适用由具体世界代码提供的条件决定。
- 输出仍是现有 `Choice` 和 `TurnPresentation`：`pending` 冻结正文/行动/目标，选择按冻结 ID 查询，效果只由现有 `applyChoice`/规则引擎结算。
- 没有适用扩展时只返回原基础选项（深拷贝等值）；没有任何可用选项时抛错而不是把空选项事件或占位动作交给玩家。
- 扩展来源的适用条件返回空数组、选项文本为空或 ID 重复时失败封闭，防止半组装状态进入界面。

## 3. 三个验收案例的实际结果

### 3.1 同道求助

- **正例**：存活且被绑定的 `npc_su`、目标仍归为修行、存在 `shared-inheritance` 且玩家当前灵力不少于 3 时，`companion-request` 的选项顺序为 `share-all`、`share-brief`、`decline`、`use-shared-inheritance`。正文追加“古修手书/旧注”来由，叙事标题仍为“同道求助 · 苏晚晴”。
- **代价与收益**：新选项效果为灵力 -3、悟性 +3、心性 +1、玩家记忆 +1、苏晚晴好感 +3、NPC 记忆 +1、`lastAction` 更新；不写 `inheritance-studied`、不写新 flag、不推进阶段。与 `share-all`（灵力 -2、悟性 +4、好感 +3）相比不是无条件更优选项，也不是免费叠加。
- **反例**：缺 `shared-inheritance` 时无新选项且原三选项的对象内容、顺序、效果与 RNG 下一状态不变；换成另一位修行目标同行者（`npc_zhao`）不触发；苏晚晴目标改为经营（动机不符）不触发；苏晚晴气血归零或已坐化时不进入候选/不解析；只带其它世界标记（`networked`）不触发；灵力 0/2 时不追加新选项且正文不提示古修手书。
- **绑定与重放**：同种子两次解析结果 deepEqual；候选生成连续两次 deepEqual 且状态/RNG 未变；同一事件选项 ID 唯一；从构造状态结算一次后玩家与 NPC 对应属性各变化一次、两条记忆各一条、时间线新增一条。
- **固定种子正常开局**：种子 `5` 可从新局手工路线到达（见 §4.2），最终遇到“同道求助 · 苏晚晴”并可选 `use-shared-inheritance`。
- **看海与 pending**：动态结果进入 `pending` 后，模拟手动和看海的选项列表都来自同一组合结果；看海抽取包含新选项；读档不重新组合。

### 3.2 都市调整

- 普通 `urban-restructure`：`accept-package`、`stay`；内推 `urban-restructure-referral`：`accept-package`、`stay`、`apply-transfer`。两种事件的 `weight` 均为 2、`once: true`，原条件与叙述保留。
- 两个事件分别调用 `restructureChoices(false/true)`（内部为同一个 `composeChoices`），选项对象和 `effect` 对象不共享引用；效果深比较与原实现一致。
- **反例/互斥**：带 `networked` 与 `restructure-done` 时两个调整事件都不可呈现；先完成调整再社交不会重新调整；只带修仙世界的 `shared-inheritance` 不会得到内推事件。`apply-transfer` 只写 `restructure-done`/`transfer-applied`，不等于 `transfer-closed`/`joined-product`，仍需 `urban-handover`；`laid-off` 后交接不可呈现；`林岚`仍只出现在叙述/记忆文本中，没有成为角色状态。
- **静态卡/API 兼容**：`urbanWorld` 导出数据与改动前 `/tmp/urban-world-baseline.json` 的 JSON 字符串完全一致；`importWorldJson(urbanWorld)` 通过；模拟 API 返回两版完整静态事件内容时可匹配原事件 ID 与选项 ID，模拟 API 伪造写入本地 `transfer-applied` 的响应被拒绝并回退本地。

### 3.3 青灯拆篇

- `inheritance-study` 仍为独立手写静态事件，继续读取 `shared-inheritance` 与 `canPresentEvent`（苏晚晴存活），没有把新选项写进该事件，也没有删除或替换它的选项。
- 选择 `use-shared-inheritance` 不写 `inheritance-studied`，之后 `isEventEligible(study)` 仍为真；随后走 `inheritance-study:cross-check` 可正常结算一次，时间线分别记录 `companion-request` 与 `inheritance-study`，且 `inheritance-study` 结算后因 `once` 不再呈现。
- 旧 `inheritance-study` pending 经 `saveGame`/`loadGameResult` 读取后仍按原选项结算；手动与看海强制只走该事件时都得到同一事件与选项列表；苏晚晴死亡时新呈现被门槛拦住。

## 4. 失败、修复与复现证据

### 4.1 先测后改的实际失败记录

1. 基线 `npm test`：230 项通过、0 失败、0 TODO（exit 0）。
2. 仅加入新增集成测试时：239 项、235 通过、**4 失败**。失败均为实现前预期：缺 `use-shared-inheritance`、`shared-inheritance` 下错误地找不到新选项导致后续 `applyChoice` 读取 undefined、都市两事件共享 choice 对象、青灯测试依赖新选项而失败。没有通过删除断言或降低标准处理。
3. 随后加入通用组合函数 4 项单元测试时：`tsc` 报 `TS2307: Cannot find module './core/event-composition.js'`（实现前预期的编译红灯）。
4. 第一版实现后：243 项、242 通过、**1 失败**。原因是我在青灯测试中复制了带 `eventPool: [study]` 的场景却忘记关闭 `buildDynamicEvents`，本地驱动抽到了仍可用的 `companion-request`，不是产品逻辑回归；将测试场景明确设为 `buildDynamicEvents: () => []` 后该测试通过，生产代码未改。
5. 加入固定种子可达性测试后：244 项、**1 失败**。该路径终点玩家悟性为 97，断言写成 103 未考虑引擎 100 上限；把期望改为 `Math.min(100, 97 + 3)` 后通过，生产代码未改。
6. 最终：**244 项通过、0 失败、0 取消、0 跳过、0 TODO（exit 0）**；`npm run build` 成功（36 modules）；`git diff --check` 通过。

### 4.2 复现种子与操作

- 新增测试文件内 `[LEGACY] fixed-seed normal route reaches the shared-inheritance companion option` 使用种子 `5` 从 `createGame` 正常新局出发。
- 自动突破条件和选项映射见该测试中的 `ROUTE_CHOICES`。完整 46 步路线为：

```text
breakthrough:1:success → wolf-trail:warn-village → old-friend:drink →
bottleneck:slow-down → sect-invite:join → sword-rust:sheath →
traveler-news:listen-close → mortal-labor:work → spirit-vein:share →
market-day:browse → sect-night-watch:check → ferry-crossing:wait-tide →
caravan-escort:escort → mountain-rain:sleep → sect-meal:join-talk →
wolf-trail:warn-village → rival-duel:yield → herb-valley:sneak →
breakthrough:2:success → sect-duty:inspect → night-sword:listen →
old-friend:drink → broken-umbrella:share-umbrella →
companion-request:decline → ancient-cave:seal → sect-elder-advice:own-way →
refugees:call → world-event:cultivate → old-friend-letter:reply →
traveler-news:listen-close → sect-elder-advice:own-way →
beggar-alms:teach-water → sect-library:copy-carefully →
dream-wander:meditate-dream → cave-return:share →
night-cold-pond:step-back → broken-umbrella:share-umbrella →
market-day:browse → mountain-rain:sleep → sect-duty:inspect →
beast-cub:release → inheritance-study:cross-check → world-event:cultivate →
sect-rival-taunt:laugh-off → sect-exam:watch →
companion-request:use-shared-inheritance
```

该路线说明新选项不是只能靠构造状态触发；第 24 步的早先求助尚缺共同传承，故只保留原选项。

### 4.3 看海自动选择分布检查（构造状态，非正常开局）

- 正常开局种子 `1–12` 的纯看海复算：12 局全部自然结束，共 971 步；这 12 个种子内没有出现“苏晚晴被绑定为修行求助者且已有 `shared-inheritance`”的合格事件，因此新旧实现路线一致（0 个种子分歧）。这不是“新选项不会影响看海”，只说明该小样本未命中条件。
- 为检查命中条件后的影响，构造“仅苏晚晴、`shared-inheritance`、玩家境界 2、`autoPlay`”状态并跑 12 个种子：当前实现出现 18 次合格求助，看海自动抽中 `use-shared-inheritance` 4 次，6/12 个种子首次路径与旧实现（剥离新选项）出现分歧。另按驱动实现，看海在呈现列表上均匀抽取：命中时旧选项各自概率从 1/3 变为 1/4，新选项占 1/4；这会在后续时间线中产生不同走向，属于设计预期内的分布变化，未作平衡“保路径”处理。
- 返修后以同一脚本复算，正常开局 12 种子仍为 971 步、0 次合格请求、0 个种子分歧；构造状态仍为 18 次合格请求、4 次抽中新选项、6/12 个种子路径分歧。

## 5. 兼容性、未验证项与风险

### 已确认的兼容边界

- `WorldState`/`WorldSnapshot`/世界卡 schema、存档格式、随机算法、`Choice`/`ChoiceRequirement` 字段与外部依赖均未修改；返修后 API 驱动只新增对可选 `canAcceptApiEffect` 守卫的调用，静态事件匹配、普通原创效果与回退消息语义保持；新增类型与钩子只在内存中传递。
- 动态事件的候选生成仍不消耗随机数、不写状态；新扩展不引入额外随机抽取，命中时 `nextRngState` 与未命中时（同一参与者绑定）相同。
- `use-shared-inheritance` 仅作为动态事件的本地运行时选项存在，不进入世界卡、快照或事件 ID 列表；旧 pending 没有该选项时不会因代码升级被删除或新增。
- 旧档/旧 pending 读取、`once`、NPC 存活门槛均由原有逻辑负责；本轮测试与既有 230 项回归共同覆盖。

### 未验证事项

- 未做真实浏览器/真实手机人工试玩（本轮没有 UI 改动；交互效果仅由自动化驱动验证）。
- 未调用真实游戏 API；API 相关证据全部来自本地 mock `fetchImpl`。
- 未做真实手机长局看海人工观察；§4.3 的分布数据是固定种子脚本与构造状态复算，不是玩家体验统计。
- 未做平衡试玩评价：新选项的灵力/悟性/心性取舍是否合适，需要制作人或后续试玩确认。
- `docs/content-authoring/`（尤其是 `CULTIVATION.md` 的 `companion-request` 条目）与 `docs/ARCHITECTURE.md` 未在本轮允许改动范围内同步；整合后应由负责人更新或明确接受设计文档为准。
- 当前客户端会话无可靠用量读数；订阅额度、按量消耗、重置时间和限流提示均记为**未知**，未用调用次数推算余额。

### 风险与遗留

- `buildCompanionRequest` 仍为满足既有事件池准入而保留内部占位选项；正常驱动会先实例化再呈现，测试明确断言占位 ID 不出现在玩家 `presentation.choices` 中。若未来直接暴露原型对象，应先清理该内部占位机制。
- 通用组合函数只解决选项来源汇合与校验，不建设通用调度器、事件实例协议、资源/契约系统或内容包格式；后续“边陲佣兵战利品”等案例仍需另立小样。
- 自动选择可能因选项数量变化改变时间线走向；本次没有改写自动选择的随机抽法，也没有为了保持旧路线而限制新选项。
- 追加选项位于 `decline` 之后（按“追加”实现）；若制作人更偏好“婉拒”始终位于末尾，可在不动结构和效果的前提下调整来源声明顺序或展示顺序。

## 6. 结论

- 设计中的三个验收案例均有实现和自动化证据：同道求助新选项按人物/动机/经历隔离并带代价；都市调整保持两版事件完整契约且世界卡 JSON 无变化；青灯拆篇保持独立、旧 pending/手动/看海均可结算。
- 返修后 `npm test` 247 项全部通过（基线 230；首轮新增 14 项、返修新增 3 项），`npm run build` 成功（36 modules），`git diff --check` 通过；首轮实现提交为 `e8283e853ffdb7072e497fd3ce786d6dd8fc34d3`，返修提交为 `993735c456b542eeee2f1383d1051f98e580e917`。
- 上述是开发模型的自测与自审，不替代棉麻独立复核、制作人试玩验收或真实 API/真机验证。

## 7. 首轮复核返修（2026-12-18）

棉麻首轮复核未通过，指出两项实际结算漏洞；返修提交 `993735c456b542eeee2f1383d1051f98e580e917` 修正并补充回归测试。

### 7.1 问题与复现

1. **灵力不足仍获收益**：种子 42 只留 `player`/`npc_su`、`flags = ['shared-inheritance']`、玩家灵力为 0 时，`resolveDynamicEvent` 仍生成 `use-shared-inheritance`；`applyChoice` 后灵力被夹在 0，但悟性 +3、心性 +1 仍到账。修复前新增测试在 `spirit=0 must not offer the option` 断言失败。
2. **模拟 API 绕过经历条件**：同状态下灵力 30 生成合法四选项 presentation，然后清空 flags，mock `ApiDriver` 原样返回该 presentation。旧测试只断言 API 结果的选项 ID 不含 `use-shared-inheritance`，漏掉了 API 把选项重编号为 `choice-1..4` 后仍能通过 `applyChoice` 真实写入“共抄古手书”玩家/NPC 记忆与属性。修复前手动 API 返回 `source='api'`（预期为回退本地），自动 API 直接接受伪造结果（预期为回退本地），两项测试失败。

### 7.2 修复

- **灵力门槛**：`cultivation.ts` 把玩家当前灵力放入短暂情境事实；`isSharedInheritanceRequest` 要求 `spirit >= 3`（与选项扣除的 3 点共用常量）。选项来源和正文来由使用同一判断，因此灵力 0/2 时既不出现新选项，也不提前给出古修手书线索；灵力 3 时可出现并扣除 3 点。没有在 `applyChoice` 增加阻断，旧 pending 仍按冻结选项读取、呈现和结算。
- **API 局部守卫**：`Scenario` 增加代码侧可选 `canAcceptApiEffect(state, effect)`（不进世界卡 JSON、快照或存档）。`ApiDriver` 仅在 API 原创内容未匹配静态事件时检查：手动检查每条选项的效果，自动检查结果效果；判定为本地专属后抛出 `AI 原创剧情包含本地专属行动`，按既有回退逻辑使用本地事件。修仙世界按专属玩家记忆、NPC 记忆与最近行动精确识别，不依赖 API 生成的选项 ID；静态事件匹配在守卫之前直接返回，普通原创效果放行。守卫不修改状态、不消耗随机数。

### 7.3 返修验证

- 新增 3 项回归测试。修复前 `npm test` 为 247 项中 244 通过、3 失败；修复后 **247/247 通过、0 失败、0 跳过、0 TODO**。
- 灵力边界：0、2 不出现选项且正文不提示古修手书；3 出现选项并扣至 0。旧 pending 在 flags 清空、灵力 2 时保存/读档后仍保持原呈现，仍可按原选项结算一次（显式验证 pending 冻结）。
- 手动模拟 API：清空 flags 后 mock 返回原 presentation，结果回退 `source='local'`，所有选项效果均无专属记忆/最后行动，且不再含 `use-shared-inheritance`；实际 `applyChoice` 后玩家/NPC 状态无专属标记，`nextRngState` 与纯本地驱动一致（不额外消耗随机）。
- 自动模拟 API：清空 flags 后 mock 返回对应 outcome/effect，结果回退本地且带“AI 服务暂不可用，AI 原创剧情包含本地专属行动。本月使用本地事件。”提示；实际 `applyAutoTurn` 后无专属标记，`nextRngState` 与纯本地看海一致。
- 普通 API 原创场景（非专属效果）仍以 `source='api'` 接受，`nextRngState` 不变；静态事件手动匹配 `herb-valley`、自动匹配 `herb-valley` 均保持本地事件 ID、选项、标签与效果，未消耗额外随机。
- `npm run build` 成功（36 modules）；`git diff --check` 通过；都市世界卡运行时 JSON 仍未变化。

### 7.4 返修后仍存在的限制

- 守卫按专属记忆/最近行动精确识别；普通 API 仍可发放相同数值但不含专属标记，这是保留普通 API 行为的边界。若 API 改写了专属文案/叙事但未携带专属记忆，它不会被识别为专属效果，但也不会写入专属记忆标记；要更强绑定需要引擎层可验证行动引用，而非文案匹配。
- 只有修仙世界实现了该守卫；未来含本地专属动态效果的世界需自行提供 `canAcceptApiEffect`。纯世界卡（无代码）无法声明该钩子，世界卡协议未改。
- 旧 pending 中的 `use-shared-inheritance` 在灵力不足时仍可按冻结效果结算，这是“保留旧 pending”的既定取舍；新组合不会再生成。
- 未调用真实游戏 API、未做真实浏览器/手机人工验收；`docs/content-authoring/` 与 `docs/ARCHITECTURE.md` 未在本轮允许范围内同步；当前额度读数未知；原报告 §4.1 的 244 项是首轮实现记录，最终数字以本节及 §6 为准。
