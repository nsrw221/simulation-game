# 《边陲佣兵》灰石镇遗物事件链：设定与接口核验稿

2026-12-18 · 立夏 · 基线 `feature/mobile-action-review` `c03aa69` · 任务 `tu1dkv` · 关联工程任务 `ta21f8`（`feature/fantasy-loot`）· [世界资料](FANTASY.md) · [组合设计](../EVENT_COMPOSITION.md)

> **稿件状态（请先读）**：当前立夏会话为 peers 宿主启动的 ACP 工程/审查会话，无法由 Agent 自主切换至 `k3.1-pro`（已向制作人报告限制，未改全局配置）。按大雪 `#118` 指示，本稿先用 K2.8 完成**非文学设定与接口核验**，不代写文学正文。第 4 节的三版标题、叙事正文、选项与结果文案均标记为「待 K3.1 Pro 创作」，需在 `k3.1-pro` 独立会话中补齐后再进入内容验收。

## 1. 核验范围与既有事实（源码 `c03aa69`）

- **世界卡**：`src/scenarios/fantasy.ts`，世界 ID `fantasy-adventure`，`schemaVersion: 2`，当前 `contentVersion: 1`（工程小样升至 `2`，协议不变）。
- **属性与成长**：生命 / 战技 / 洞察 / 意志（初始 75 / 45 / 40 / 50）；`allowBreakthrough: false`，职级由 `setStage` 推进（流浪佣兵 → 注册佣兵 → 资深佣兵 → 佣兵团长）。
- **既有人物**：唯一静态 NPC 为格里姆（`npc-captain`，41 岁，目标「带佣兵团在边陲活下去」）。无其他实体 NPC；不得临时让未建档人物承担需要状态读写的角色，不指定已故 NPC 出场。
- **前因链路**：
  1. `fantasy-patrol:track`（边境巡逻 · 沿着足迹追查）：生命 -3、洞察 +4，写 `scouted`，格里姆好感 +2。
  2. `fantasy-ruins:enter`（遗迹入口 · 举着火把进入）：`once`，要求 `scouted`；生命 -5、洞察 +3，写 `ruin-loot`。
  3. 现状缺口：`ruin-loot` 此后无消费者（`docs/content-authoring/CONTENT_BACKLOG.md` §4.1）。
- **隐藏结局约束**：`oath-broken` 会立即触发「背誓者」结局（`ending: 'immediate'`），本事件链不得触碰 `oath-broken`，也不得在文本中假设背誓后仍能继续营地日常。

## 2. 小样事件链与 flag 契约（对齐 `ta21f8` 与 `#117`）

设计目标：用最小 flag 事实区分「曾经获得遗物（`ruin-loot`）」与「当前仍持有（`loot-kept` 且无 `loot-gone`）」，不引入物品栏、金币或新存档字段。

### 2.1 第一段：遗物处置 `fantasy-loot-disposition`（`once`）

- **准入**：`requiredFlags: ['ruin-loot']`，`excludedFlag: 'loot-decided'`（并保持 `once: true`）。旧存档若已带 `ruin-loot` 而无 `loot-decided`，可正常触发；已冻结的旧 `pending` 不重算。
- **选项与写入契约**：

| 选项 ID | 玩家意图 | 必写 flag | 建议可见代价与反馈（数值以清明实现为准） |
|---|---|---|---|
| `keep` | 自己留存遗物 | `loot-decided`、`loot-kept` | 保留物证，不获得即时声望；可承担营地追问或研究成本（如意志/洞察小幅变化），为后续 `held` 开门 |
| `hand-over` | 主动上交营地 | `loot-decided`、`loot-handed`、`loot-gone` | 失去遗物持有权，换取格里姆信任/营地认可（`npcEffects` 写记忆与好感、意志或社会秩序正向反馈）；之后只能走 `gone` |
| `lose` | 为救人主动舍弃遗物 | `loot-decided`、`loot-lost`、`loot-gone` | 为救助他人（流民/同伴）放弃遗物，承受生命或体力代价、意志正向反馈；不得写成背弃誓约，之后走 `gone` |

> **防缺标双保险（`#117`）**：`hand-over` 与 `lose` 必须同时写 `loot-gone`，不能只写 `loot-handed` / `loot-lost`；`held` 版除要求 `loot-kept` 外，还须显式排除 `loot-gone`、`loot-handed`、`loot-lost`，防止旧档或异常状态缺标时误触。

### 2.2 第二段：营地核对遗迹机关（`once`，共用选项来源 + 持有专属选项）

- **共同准入**：均要求 `requiredFlags: ['ruin-loot', 'loot-decided']`，并排除 `loot-reviewed`。
- **互斥条件**：

| 后续事件 ID | 必需要求 | 必须排除 | 专属选项 |
|---|---|---|---|
| `fantasy-loot-held` | `ruin-loot`、`loot-decided`、`loot-kept` | `loot-gone`、`loot-handed`、`loot-lost`、`loot-reviewed` | `present`（出示遗物但不转交） |
| `fantasy-loot-gone` | `ruin-loot`、`loot-decided`、`loot-gone` | `loot-kept`、`loot-reviewed` | 无（兼容已上交与为救人遗失两种前因） |

- **共用与专属选项契约**（用 `composeChoices` 组合 `recall` / `leave`，仅持有版追加 `present`；全部写 `loot-reviewed`）：

| 选项 ID | 适用版本 | 语义边界 | 必写 / 禁写 flag |
|---|---|---|---|
| `recall` | `held` / `gone` 共用 | 凭记忆口述石廊机关与位置，配合营地核对；无物证时说服力有限 | 写 `loot-reviewed`；禁写 `loot-handed` / `loot-gone` |
| `present` | 仅 `held` | 当场出示遗物供核对机关，**出示不等于转交**；物证价值高于口述 | 写 `loot-reviewed`；**禁写** `loot-handed`、`loot-lost`、`loot-gone`，保留 `loot-kept` |
| `leave` | `held` / `gone` 共用 | 不拿遗物或口述邀功，退出核对、回到营地日常 | 写 `loot-reviewed`；不改变持有状态 |

- **结算一致性**：手动与看海共用同一冻结选项列表；读档不重抽；API 原创内容不得伪造 `loot-*` 专属事实，沿用既有静态匹配与 `canAcceptApiEffect` 边界。

## 3. 引擎能力边界核对（不新增字段）

1. **条件读取限制**：`ChoiceRequirement` 只能读玩家境界/年龄/属性/flag/社会指标；不能读取格里姆好感度（`npcEffects` 只写不读）。因此「是否信任你」只能用既有 flag 或属性门槛表达，不能写 `affinity >= X` 的伪条件。
2. **无物品系统**：没有背包、物品数量或金币字段；「失去遗物」只能靠 `loot-gone` 等布尔事实与属性/记忆变化表达，不得出现 `items`、`gold` 等未实现字段。
3. **差异反馈来源**：`fantasy-loot-gone` 同时承接 `hand-over` 与 `lose`，事件正文需同时兼容两种前因（不指名唯一经过），差异交由第一段冻结的 `outcome`、玩家记忆及既有 flag 承载。
4. **势力与宏观指标**：当前西幻未启用 `society` 影响基数内容，如新增社会影响须先核对 `socialRanks` 缩放，不凭空捏造组织实体。
5. **日级时间分支**：不依赖 `feature/unified-world-clock` 或存档 v3 字段。

## 4. 待 K3.1 Pro 独立会话撰写的文学槽位（本核验稿不代写）

写作要求：第二人称，每段正文 2–4 句，落到具体动作、环境或人物反应；不堆砌修辞，不替玩家决定感受，不虚构规则未结算的收益或人物；保留既有 ID 与 flag 语义。

| 槽位 | 需创作内容 | 必须承载的因果信息 |
|---|---|---|
| `fantasy-loot-disposition` | 标题、事件正文；`keep` / `hand-over` / `lose` 的选项标签与结果正文 | 从 `fantasy-ruins:enter` 带回遗物后的具体处境；`lose` 必须给出「为救人主动舍弃」的具体对象与即时损失；三版结果分别对应留存、上交、遗失 |
| `fantasy-loot-held` | 标题、事件正文；`recall` / `present` / `leave` 的选项标签与结果正文 | 营地核对遗迹机关时，口述与出示物证的差别；`present` 明确「只出示、不转交」，核对后遗物仍在玩家身上 |
| `fantasy-loot-gone` | 标题、事件正文；`recall` / `leave` 的选项标签与结果正文 | 遗物已不在身上（兼容主动上交与为救人遗失）；口述核对的价值与局限；`leave` 提供平静退出路线 |

## 5. 验收与回滚

- **本稿核验项**：基线 `c03aa69` 源码事实、flag 写入/排除矩阵、`present` 不转交语义、旧档与旧 `pending` 兼容边界。
- **待补验项**：K3.1 Pro 三版正文；清明 `feature/fantasy-loot` 推送后的实际数值、固定种子正常路线、未读/重复触发/静态 API 防伪（由 `t8qyr6` 独立审查）。
- **回滚**：本文件为新增文档，未合入前删除 `docs/loot-story` 分支即可；已合入则 `git revert` 对应提交，不影响存档与世界卡运行。
