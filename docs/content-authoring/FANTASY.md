# 《边陲佣兵》内容资料

- **世界 ID**：`fantasy-adventure`
- **基线 commit**：`2fd0a7c`
- **当前实现**：世界卡编译世界，`schemaVersion: 2`，`contentVersion: 2`。
- **源码位置**：`src/scenarios/fantasy.ts`
- **当前普通事件**：9；**选项**：21；**隐藏分支**：2（均为 immediate 隐藏结局）

> 新增内容提案必须保留现有事件 ID、人物 ID、flag 与路线。当前是“佣兵团/边境遗迹”的窄题材小样，不是完整物品、地图、商会或军事模拟。

## 1. 世界设定

- **标题**：边陲佣兵
- **简介**：在边境废墟与佣兵团之间求生的冒险故事。
- **背景**：王国边境的旧路早被荒草覆盖，遗迹与流民都不少见。你背着旧剑，来到灰石镇佣兵营地，决定在这里闯出自己的名字。
- **成长阶段**：流浪佣兵 → 注册佣兵 → 资深佣兵 → 佣兵团长。
- **社会展示层级**：无名佣兵 → 边境佣兵 → 资深佣兵 → 佣兵团长。
- **评级风格**：fantasy（西幻传奇称号）。
- **世界书条目**：
  - `fantasy-camp`：灰石镇佣兵营地接受边境巡逻、护商与遗迹探索委托，按任务记录职级。关键词：营地、佣兵团、灰石镇；非常驻；order 100。
  - `fantasy-ruins`：边境遗迹多有机关与旧时代的守卫，也可能藏着值钱的遗物。关键词：遗迹、石廊、古墙；常驻；order 90。

## 2. 玩家与初始状态

| 字段 | 值 |
|---|---|
| 玩家 ID / 名称 | `player` / 艾德 |
| 初始年龄 / 寿命标签 | 19 / 生命；初始寿命 60 |
| 初始阶段 | 流浪佣兵（index 0） |
| 属性标签 | `health`=生命、`spirit`=战技、`comprehension`=洞察、`mindset`=意志 |
| 初始属性 | 生命 75、战技 45、洞察 40、意志 50 |
| 初始特质 | 警觉、实干 |
| 初始记忆 | “来到边陲佣兵，命运就此展开。” |
| 突破流程 | `allowBreakthrough: false`；不进入修仙式突破，阶段由事件 `setStage` 推进 |

## 3. 人物

### `npc-captain` — 格里姆

| 字段 | 值 |
|---|---|
| ID / 名称 | `npc-captain` / 格里姆 |
| 年龄 | 41 |
| 目标 | 带佣兵团在边陲活下去 |
| 初始好感 | 50 |
| 特质 | 寡言、可靠 |
| 初始最近行动 | 在营帐里修补旧甲。 |

格里姆是当前唯一世界卡 NPC。`fantasy-patrol:track` 与 `fantasy-oath-break:refuse` 会改变他的好感/最近行动；`fantasy-oath-break` 中没有写出 `take-coin` 对格里姆的直接负向效果（只有 `oath-broken`）。世界卡 NPC 没有年度自主演化或独立行动定义。

当前文本中的“商队同伴”“陌生人”“营地成员”等不是已定义的 NPC 实体；不要用未声明的 `npcId` 写效果。

## 4. 世界规则

`taboo`（提示性禁忌；不是自动规则）：

- 背弃誓约
- 出卖同伴

实际执行的约束：

```text
id: fantasy-oath
description: 背弃佣兵誓约
message: 边陲的誓约不是摆设。
forbiddenKeywords: 背弃誓约、出卖同伴
penalty:
  stats: { mindset: -5 }
  addMemory: 做了背弃誓约的事。
```

当前没有 `forbiddenFlags` 或 `unless` 例外。约束检查覆盖选项文本/自由行动文本；违规时正向效果被惩罚替换。不要把“誓约”只写在 `taboo` 中，或认为“收下金币”文本一定自动触发关键词；当前 `take-coin` 自身不是关键词“背弃誓约”，其直接效果是 `oath-broken` 与属性/心性变化。

## 5. 全部已有事件

### `fantasy-patrol` — 边境巡逻

- 触发：`weight: 4`；无阶段/标记/once 条件；可重复。
- 场景：清晨泥路有足迹，远处鸟群惊起。
- `track`（沿着足迹追查）— 洞察 +4、生命 -3；写入 `scouted`；`npc-captain` 好感 +2、记忆“听你汇报了巡逻发现”、最近行动“听你汇报巡逻发现。”结果：在溪边发现废弃营地痕迹。
- `report`（先回营地报告）— 意志 +2、战技 +1。结果：格里姆让你补记路线。
- `rest`（在哨位休整）— 生命 +4。结果：靠着木桩恢复体力。

### `fantasy-ruins` — 遗迹入口

- 触发：`weight: 3`；`once: true`；`requirement: { requiredFlags: ["scouted"] }`。
- 场景：巡逻尽头，藤蔓后露出半扇石门；门缝有带尘土味的风。
- `enter`（举着火把进入）— 洞察 +3、生命 -5；写入 `ruin-loot`。结果：避开石廊机关，带回旧时代遗物。
- `mark`（做好标记就返回）— 洞察 +1、意志 +2。结果：记下位置，不深入。
- `ruin-loot` 解锁处置，不能单独证明仍持有。

### `fantasy-trial` — 佣兵考核

- 触发：`weight: 2`；`once: true`；`requirement: { minRealm: 0, stats: { comprehension: 45 }, requiredFlags: ["scouted"] }`。
- 场景：营地开始正式佣兵考核，格里姆把木剑抛给你。
- `pass`（通过考核）— 生命 -2、战技 +2；写入 `ranked`；`setStage: 1`。结果：名字写进营地名册。
- `defer`（再练一段时间）— 意志 +1。结果：收起木剑，准备下一次。
- 该事件是可错过的 `once` 机会；若没通过或错过，后续 `fantasy-captain` 需要 `ranked`。

### `fantasy-captain` — 副团长考验

- 触发：`weight: 2`；`once: true`；`requirement: { minRealm: 1, requiredFlags: ["ranked"] }`。
- 场景：商队请求护送，格里姆让你独当一面。
- `accept`（接下护送任务）— 战技 +3、生命 -3；写入 `trusted`；`setStage: 2`。结果：带同伴穿过风沙，把商队安全送到。
- `decline`（留在营地值守）— 生命 +2、洞察 +1。结果：把机会留给别人，自己磨炼。

### `fantasy-legend` — 团长之位

- 触发：`weight: 2`；`once: true`；`requirement: { minRealm: 2, stats: { comprehension: 50, mindset: 55 }, requiredFlags: ["trusted"] }`。
- 场景：格里姆把旧旗放桌上，营地人围成一圈。
- `lead`（接过旧旗）— 意志 +4；写入 `captain`；`setStage: 3`。结果：把旧旗系到长杆上，决定带队走下去。
- `step-back`（把旗交给更合适的人）— 生命 +2。结果：退到人群里，觉得这样也不错。

### `fantasy-oath-break` — 旧路来客

- 触发：`weight: 2`；`once: true`；`requirement: { minRealm: 1 }`。
- 场景：蒙斗篷的陌生人用一袋金币打听营地巡逻路线。
- `take-coin`（收下金币，保持沉默）— 战技 +1、意志 -4；写入 `oath-broken`。结果：把知道的事咽回去，金币压在行囊最底下；后续 `fantasy-oath-ending` immediate。
- `refuse`（拒绝并报告格里姆）— 意志 +2；`npc-captain` 好感 +2、最近行动“听你报告了陌生人的来意。”结果：把金币推回去，走向营帐。

### 遗物处置与营地核对

新增 `fantasy-loot-disposition`（石廊余物，权重 3）、`fantasy-loot-held`（纹盘对证，权重 2）与 `fantasy-loot-gone`（空手说廊，权重 2）。三者均一次性。完整选项、互斥条件和效果见[遗物契约](FANTASY_LOOT.md)。

## 6. 隐藏分支与结局

| ID | 标题 | 条件 | 性质 |
|---|---|---|---|
| `fantasy-captain-ending` | 佣兵团的旗帜 | `minRealm: 3`；`requiredFlags: ["captain"]` | immediate 隐藏结局；奖励记忆“成为佣兵团长。” |
| `fantasy-oath-ending` | 背誓者 | `requiredFlags: ["oath-broken"]` | immediate 隐藏结局；奖励记忆“背弃了佣兵誓约。” |

两者均为 immediate 隐藏结局，没有非 immediate 的隐藏机缘。

## 7. 成长路线与当前因果关联

### 7.1 正常佣兵成长线

```text
fantasy-patrol:track
→ scouted
→ fantasy-trial:pass
→ ranked + setStage 1
→ fantasy-captain:accept
→ trusted + setStage 2
→ fantasy-legend:lead
→ captain + setStage 3
→ fantasy-captain-ending（immediate）
```

条件补充：`fantasy-trial` 还要求洞察 ≥45；`fantasy-legend` 还要求洞察 ≥50、意志 ≥55。成长阶段推进全部由事件 `setStage` 完成。

### 7.2 遗迹分支

```text
fantasy-patrol:track → scouted → fantasy-ruins:enter → ruin-loot
```

保留铜盘可出示（洞察 +2），上交或换药后不能出示。两版均可口述（洞察 +1）或退出。核对后共同关闭。

### 7.3 背誓分支

```text
fantasy-oath-break:take-coin → oath-broken → fantasy-oath-ending（immediate）
```

`fantasy-oath-break` 是 `once` 且 `minRealm:1`；`refuse` 写入 NPC 好感/最近行动但不产生正向隐藏分支。当前没有后续 NPC 关系链或佣兵团内部政治链。

### 7.4 flag 来源与消费者

| flag | 来源 | 当前消费者/备注 |
|---|---|---|
| `scouted` | `fantasy-patrol:track` | `fantasy-ruins`、`fantasy-trial` 的 requiredFlags |
| `ruin-loot` | `fantasy-ruins:enter` | 遗物处置、持有与无物核对 |
| `ranked` | `fantasy-trial:pass` | `fantasy-captain` 的 requiredFlags |
| `trusted` | `fantasy-captain:accept` | `fantasy-legend` 的 requiredFlags |
| `captain` | `fantasy-legend:lead` | `fantasy-captain-ending` 的 requiredFlags |
| `oath-broken` | `fantasy-oath-break:take-coin` | `fantasy-oath-ending` 的 requiredFlags |

## 8. 当前缺口与不能假设的能力

- 共 9 个普通事件，其中 8 个是 `once`，只有 `fantasy-patrol` 可重复；事件数量与路线数量少，主要成长路线依赖单次 `once` 事件。
- 缺少宏观世界事件和真正的“机缘事件”数量；`fantasy-ruins` 只产生 `ruin-loot`，后续只用事实标记，不支持通用物品系统。
- 缺少可用的独立资源、背包、装备、金币、地图、佣兵团成员实体、组织内部政治；这些都需要引擎能力或世界卡扩展，当前不能写字段。
- 只有格里姆一个 NPC 实体；没有年度自主演化，关系只通过少数 `npcEffects` 改变好感/最近行动。
- `oath-broken` 立即结局，没有与后续佣兵团/营地内容衔接。
- 事件选择受 `inventory`/`items` 之类能力不存在；不要把“带回遗物”写成真实物品或交易系统。
