# 《边陲佣兵》灰石镇遗物事件链：设定与接口核验稿

2026-12-18 · 立夏 · 基线 `feature/mobile-action-review` `c03aa69` · 任务 `tu1dkv` · 关联工程任务 `ta21f8`（`feature/fantasy-loot`）· [世界资料](FANTASY.md) · [组合设计](../EVENT_COMPOSITION.md)

立夏基于 K3.1 Pro 交付创作稿，大雪按静态卡的参与限制与实际效果定稿。原稿见 `a98ff74`，契约复核见 `6606697`。游戏文本的唯一维护位置为 [fantasy.ts](../../src/scenarios/fantasy.ts)。

## 1. 核验范围与既有事实（源码 `c03aa69`）

- **世界卡**：`src/scenarios/fantasy.ts`，世界 ID `fantasy-adventure`，`schemaVersion: 2`，当前 `contentVersion: 1`（工程小样升至 `2`，协议不变）。
- **属性与成长**：生命 / 战技 / 洞察 / 意志（初始 75 / 45 / 40 / 50）；`allowBreakthrough: false`，职级由 `setStage` 推进（流浪佣兵 → 注册佣兵 → 资深佣兵 → 佣兵团长）。
- **既有人物**：唯一静态 NPC 为格里姆（`npc-captain`，41 岁，目标「带佣兵团在边陲活下去」）。无其他实体 NPC；不得临时让未建档人物承担需要状态读写的角色，不指定已故 NPC 出场。
- **前因链路**：
  1. `fantasy-patrol:track`（边境巡逻 · 沿着足迹追查）：生命 -3、洞察 +4，写 `scouted`，格里姆好感 +2。
  2. `fantasy-ruins:enter`（遗迹入口 · 举着火把进入）：`once`，要求 `scouted`；生命 -5、洞察 +3，写 `ruin-loot`。
  3. 原版缺口：`ruin-loot` 此后无消费者（`docs/content-authoring/CONTENT_BACKLOG.md` §4.1）。
- **隐藏结局约束**：`oath-broken` 会立即触发「背誓者」结局（`ending: 'immediate'`），本事件链不得触碰 `oath-broken`，也不得在文本中假设背誓后仍能继续营地日常。

## 2. 小样事件链与 flag 契约（对齐 `ta21f8` 与 `#117`）

设计目标：用最小 flag 事实区分「曾经获得遗物（`ruin-loot`）」与「当前仍持有（`loot-kept` 且无 `loot-gone`）」，不引入物品栏、金币或新存档字段。

### 2.1 第一段：遗物处置 `fantasy-loot-disposition`（`once`）

- **准入**：`requiredFlags: ['ruin-loot']`， `excludedFlags: ['loot-decided', 'loot-reviewed']`（并保持 `once: true`）。仅含新版事件定义的对局可以触发，旧版冻结世界卡不追加新事件；已冻结的旧 `pending` 不重算。
- **选项与写入契约**：

| 选项 ID | 玩家意图 | 必写 flag | 实际效果（对齐清明 `#138` 与 `9dc5add`） |
|---|---|---|---|
| `keep` | 自己留存遗物 | `loot-decided`、`loot-kept` | **无属性变化**。保留物证与后续 `held` 出示路线，不获得即时声望 |
| `hand-over` | 主动上交营地 | `loot-decided`、`loot-handed`、`loot-gone` | **无属性变化**。失去遗物持有权，登记经过由本次结果交代，不预设好感数值 |
| `lose` | 为救人主动舍弃遗物 | `loot-decided`、`loot-lost`、`loot-gone` | **无属性变化**。救人动机、体力付出与后续反馈仅作叙事呈现，不构成背弃誓约；之后走 `gone` |

> **防缺标双保险（`#117`）**：`hand-over` 与 `lose` 必须同时写 `loot-gone`，不能只写 `loot-handed` / `loot-lost`；`held` 版除要求 `loot-kept` 外，还须显式排除 `loot-gone`、`loot-handed`、`loot-lost`，防止旧档或异常状态缺标时误触。

### 2.2 第二段：营地核对遗迹机关（`once`，共用选项来源 + 持有专属选项）

- **共同准入**：均要求 `requiredFlags: ['ruin-loot', 'loot-decided']`，并排除 `loot-reviewed`。
- **互斥条件**：

| 后续事件 ID | 必需要求 | 必须排除 | 专属选项 |
|---|---|---|---|
| `fantasy-loot-held` | `ruin-loot`、`loot-decided`、`loot-kept` | `loot-gone`、`loot-handed`、`loot-lost`、`loot-reviewed` | `present`（出示遗物但不转交） |
| `fantasy-loot-gone` | `ruin-loot`、`loot-decided`、`loot-gone` | `loot-kept`、`loot-reviewed` | 无（兼容已上交与为救人遗失两种前因） |

- **共用与专属选项契约**（用 `composeChoices` 组合 `recall` / `leave`，仅持有版追加 `present`；全部写 `loot-reviewed`）：

| 选项 ID | 适用版本 | 语义边界 | 必写 / 禁写 flag | 实际效果（对齐清明 `#138` 与 `9dc5add`） |
|---|---|---|---|---|
| `recall` | `held` / `gone` 共用 | 凭记忆口述石廊机关与位置，配合营地核对；无物证时说服力有限 | 写 `loot-reviewed`；禁写 `loot-handed` / `loot-gone` | 洞察 +1 |
| `present` | 仅 `held` | 当场出示遗物供核对机关，**出示不等于转交**；物证价值高于口述 | 写 `loot-reviewed`；**禁写** `loot-handed`、`loot-lost`、`loot-gone`，保留 `loot-kept` | 洞察 +2（高于 `recall` 的 +1） |
| `leave` | `held` / `gone` 共用 | 不拿遗物或口述邀功，退出核对、回到营地日常 | 写 `loot-reviewed`；不改变持有状态 | 无属性变化 |

- **结算一致性**：手动与看海共用同一冻结选项列表；读档不重抽；API 原创内容不得伪造 `loot-*` 专属事实，沿用既有静态匹配与 `canAcceptApiEffect` 边界。

## 3. 引擎能力边界核对（不新增字段）

1. **条件读取限制**：`ChoiceRequirement` 只能读玩家境界/年龄/属性/flag/社会指标；不能读取格里姆好感度（`npcEffects` 只写不读）。因此「是否信任你」只能用既有 flag 或属性门槛表达，不能写 `affinity >= X` 的伪条件。
2. **无物品系统**：没有背包、物品数量或金币字段；「失去遗物」只能靠 `loot-gone` 等布尔事实与属性/记忆变化表达，不得出现 `items`、`gold` 等未实现字段。
3. **差异反馈来源**：`fantasy-loot-gone` 同时承接 `hand-over` 与 `lose`，事件正文需同时兼容两种前因（不指名唯一经过），差异交由第一段冻结的 `outcome`、时间线及既有 flag 承载。
4. **势力与宏观指标**：当前西幻未启用 `society` 影响基数内容，如新增社会影响须先核对 `socialRanks` 缩放，不凭空捏造组织实体。
5. **日级时间分支**：不依赖 `feature/unified-world-clock` 或存档 v3 字段。

## 4. 定稿与复用边界

| 标题 | 玩家知道什么 | 可做的事 |
|---|---|---|
| 石廊余物 | 铜盘的凹槽像翻板刻痕。营地送件去镇上，脚夫正凑药钱。 | 自留物证、交营地登记、拿铜盘给驮夫换药。 |
| 纹盘对证 | 下一队需要核清箭孔与翻板的先后，铜盘仍在身边。 | 口述、退出或出示铜盘。出示后收回。 |
| 空手说廊 | 面对同一段路，身边没有铜盘。 | 口述或退出。 |

保留原稿的铜盘、图纸和药棚。静态卡无法在这三个事件中确认格里姆在场，定稿改用营地执笔人和下一支队伍。交件后送往灰石镇，避免登记后实物仍在手边的矛盾。正文不承诺额外人情、关系值、记忆写入或下一次必到的回合。

口述给出局部信息，物证才能校正两处记号。退出时营地仍会派前哨探路，这是本次结果描述，不会启动后台任务。上交与换药在本回合的叙述和来源标记不同，后续共享无物核对，不代表已实现两条独立人物线。

## 5. 复验

在新版世界以种子 1 选择 track、enter，分别走 keep → present、hand-over → recall、lose → leave。固定路线、异常状态与兼容证据见 [测试](../../src/fantasy-loot.test.ts) 和 [阶段记录](../../NEXT.md)。
