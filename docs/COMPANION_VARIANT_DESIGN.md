# 「同道求助」变体与高境界事件分层设计

2026-12-19 · 立夏（Kimi Code，K2.8 Preview）· 任务 `tea8lx` · 基线 `ba45cffdc82db1fd3c57d01f076af96a0b963d5a`

- **范围**：仅设计文档，不改 `src/`、不改存档协议、不改世界卡 JSON schema、不改 `NEXT.md`（由唯一整合人归整）。
- **依据**：`src/scenarios/cultivation.ts:373-557`（`requestVariant` 与 `resolveCompanionRequest`）、`src/core/local-driver.ts:17-71`（`isEventEligible` / `dynamicEventWeight` / `eventPool`）、`src/core/world-rules.ts:14-40`（`ChoiceRequirement` 已含 `maxRealm`）、`src/core/event-composition.ts`（`composeChoices` / `ChoiceSource` / `EventSituation`）。

## 1. 现状问题（可复现证据）

1. **标题静态化**：`resolveCompanionRequest` 固定返回 `` `同道求助 · ${npc.name}` ``（`cultivation.ts:550`）。初始非守山同行者只有少数固定人物，24 局 ×150 回合共触发 62 次只出现 **3 种标题**，时间线反复显示「同道求助 · 苏晚晴」。
2. **变体不读境界与历史**：`requestVariant(category)` 仅按 `classifyCompanionGoal(npc.goal)` 返回 **5 套固定文本与选项**（修炼/探索/寻亲/经营/闲话），不读取玩家境界、年份、flag 或 NPC 记忆（仅 `shared-inheritance` 例外）。
3. **高境界缺分层**：`isEventEligible` 只要求 `realmIndex >= event.minRealm`，而 `requirement.maxRealm` 引擎已支持但静态表未用，金丹/元婴仍反复抽到「帮工换米」「路旁孤坟」「遇乞者」等凡间琐事。

## 2. 标题与情境命名规则

- 标题统一为：**`同道求助 · ${npc.name} · ${situationLabel}`**，其中 `situationLabel` 由「NPC 目标类别 + 当前情境」生成，不再只含 NPC 名。
- `situationLabel` 由「动机类别 × 境界段 × 可选前置（flag / 记忆）」决定，例如：
  - `苏晚晴 · 行气关口`（修炼 · 炼气）
  - `苏晚晴 · 共校残篇`（修炼 · 已共享传承）
  - `莫老樵 · 旧路同行`（探索 · 凡人/炼气）
  - `莫老樵 · 山中隐者`（探索 · 金丹及以上）
- **防重仍用 `eventId = 'companion-request'` 与 `timeline.title` 近因排除**，不因标题多样化重复触发同一原型。

## 3. 变体矩阵（按境界段 × NPC 目标 × 前置事实）

统一入口：`requestVariant(category, realmIndex, facts)`，其中 `facts` 复用 `EventSituation.facts`（只读：`flags`、`year`、`playerSpirit`、`playerRealm`、`npcMemory`、`society`）。

| 目标类别 | 凡人 / 炼气（0–1） | 筑基（2） | 金丹及以上（≥3） | 选项与后果来源 |
|---|---|---|---|---|
| 修炼 `cultivation` | 「入门引气」「行气关口」：分享心得、请教行气关隘 | 「稳脉之法」：请教稳脉、温养经脉 | 「凝丹 / 养婴之惑」：交流凝丹、元婴温养、雷劫准备 | 沿用现有 `share-all` / `share-brief` / `decline`；灵力/悟性变化与 NPC 好感沿用现有数值语义，不新增字段 |
| 探索 `exploration` | 「近郊旧路」：结伴探查山外旧路 | 「遗迹机关」：结伴核对遗迹机关、辨识机关图样 | 「秘境探幽」：结伴探查秘境、渡劫地形与护法布置 | 沿用 `join-trip` / `scout-first` / `decline`；保留气血/悟性/好感真实结算 |
| 经营 `livelihood` | 「守铺帮工」：替 NPC 守一日药铺、学认常见草药 | 「药铺进货」：协助验货、辨识灵草与凡草差异 | 「灵材贸易」：协助评估灵材、灵药与丹药用途 | 沿用 `help-shop` / `decline`；不再只换标题，让 NPC 最近行动/目标影响选项 |
| 寻亲 `relationship` | 「渡口打听」：替 NPC 打听亲人下落 | 「故人回信」：带来打听到的消息或失散线索 | 「旧约重逢」：处理 NPC 与旧识的再会、心结或未竟之约 | 沿用 `help-inquire` / `decline`；只有 `npcMemory` 含玩家帮助记录时才追加回报变体 |
| 闲话 `guard` | 「门槛闲话」：听 NPC 讲当年山外见闻 | 「守山见闻」：交流山门秩序、坊市物价与流民 | 「局势对谈」：讨论 `society.stability` / `prosperity` 变化与天下传闻 | 沿用 `sit-listen` / `decline`；允许引用 `getSocialStanding` 的真实社会指标，不伪造未发生消息 |

**前置事实（`facts`）使用约束**：
- 只读取已有 `flags`、`timeline`、NPC `goal`/`memory`、玩家 `realmIndex`、`year`、`society`；**不得虚构**「某年某宗门大比」「秘境已开放」等未实现状态。
- 已有 `shared-inheritance`、`sect-member`、`ruin-loot` 等 flag 继续走 `experienceSource`，不重复结算青灯拆篇等独立事件。
- NPC 已故或坐化时仍由 `canPresentEvent` 统一拦截，不新增绕过入口。

## 4. 高境界凡间事件排除方案

`requirement.maxRealm` 已存在于 `ChoiceRequirement`（`world-rules.ts:21-22`），提供两条可选路线：

- **方案 A（改静态表，优先）**：给明显凡间限定的事件补 `requirement.maxRealm`：
  - `mortal-labor`（帮工换米）、`roadside-tomb`（路旁孤坟）、`beggar-alms`（遇乞者）：`maxRealm: 1`（炼气后不再出现）。
  - `broken-umbrella`（破伞共渡）、`market-day`（坊市晨雾）、`traveler-news`（行脚商消息）：保留为通用底层烟火，可用 `maxRealm: 2`（筑基后淡出），并给金丹+补充专属事件（如宗门值夜、藏经阁抄书、秘境护送）。
- **方案 B（代码侧排除，不改静态表）**：`cultivation.canPresentEvent(state, eventId)` 在 `realmIndex >= 2` 时过滤凡间 ID 列表；保留 `quiet-interlude` 兜底（`local-driver.ts:8-15, :70`），防止高境界空池。
- **反例约束**：高境界不能因排除导致事件池只剩 `quiet-interlude`；每档境界至少保留「修炼/宗门/人际/游历/局势」五类各一个候选，且仍有 `dynamicEventWeight` 的未经历优先。

## 5. 验收与回滚

- **确定性**：同种子、同 `flags`、同 `timeline` 时，标题、选项 ID、效果、随机状态完全一致；`pending` 冻结与读档不重抽。
- **兼容性**：旧 v1/v2 存档无新字段可安全加载；旧 pending 继续按冻结选项结算；静态 API 匹配与 `canAcceptApiEffect` 守卫不变。
- **量化对照**：24 种子 ×150 回合复测「同道求助」不同标题数（目标显著高于当前 3 种）、高境界凡间事件占比、空池与 `quiet-interlude` 次数。
- **回滚**：仅新增本设计文档，未合入前删除 `docs/companion-variant-design` 分支即可；后续实现若有问题，按独立实现提交 `git revert`，不影响存档。

## 6. 后续分工

- **DSH**：按本设计实现 `requestVariant` 境界/事实分层的标题与变体、`requirement.maxRealm` 静态表排除或 `canPresentEvent` 过滤，并补充固定种子与边界测试（凡人、炼气、筑基、金丹、已故 NPC、空池兜底、读档保真）。
- **立夏（K3.1 Pro，独立创作会话）**：在本设计的选项与 flag 契约确认后，负责变体正文、人物口吻、宗门试炼与雷劫/心魔等后续事件文本创作。
- **立夏（K2.8）**：按固定 SHA 对实现做独立复核与版本记录归整，不将自身设计稿作为唯一验收依据。
