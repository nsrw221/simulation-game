# 《都市浮沉》内容资料

- **世界 ID**：`urban-life`
- **基线 commit**：`7dfa1241cf0c67972d875bee6e0a7835c6d6606f`
- **当前实现**：世界卡编译世界，`schemaVersion: 2`，`contentVersion: 2`。
- **源码位置**：`src/scenarios/urban.ts`
- **当前普通事件**：8；**选项**：18；**隐藏分支**：2（均为 immediate 隐藏结局）

> 新增内容提案应保留现有事件 ID、人物 ID、flag 和路线语义。不能把“都市”想象成完整企业经营或资源模拟；当前只有一个 NPC 实体和一个四维固定属性系统。

## 1. 世界设定

- **标题**：都市浮沉
- **简介**：从职场新人到合伙人的城市生存模拟。
- **背景**：你在沿海大城市的一家公司入职。房租、业绩、人情与选择，都会影响你在这里能走多远。
- **默认玩家**：林舟，24 岁，寿命 65。
- **成长阶段**：职场新人 → 业务骨干 → 部门主管 → 合伙人。
- **社会展示层级**：普通职员 → 中产 → 管理层 → 行业精英。
- **评级风格**：modern（现代人生评级）。
- **世界书条目**：
  - `urban-company`：公司以项目制运转，季度评审决定资源与晋升机会。关键词：公司、部门、项目；非常驻；order 100。
  - `urban-city`：这座城市节奏很快，机会与压力一样多。关键词：城市、房租、通勤；常驻；order 90。

以上是当前全部正式世界书内容；世界书用于 API 提示上下文，不是本地事件触发器。当前本地事件不会因世界书关键词而触发。

## 2. 玩家与初始状态

| 字段 | 值 |
|---|---|
| 玩家 ID / 名称 | `player` / 林舟 |
| 初始年龄 / 寿命标签 | 24 / 人生；初始寿命 65 |
| 初始阶段 | 职场新人（index 0） |
| 属性标签 | `health`=精力、`spirit`=人脉、`comprehension`=专业能力、`mindset`=心态 |
| 初始属性 | 精力 70、人脉 35、专业能力 45、心态 55 |
| 初始特质 | 细心、要强 |
| 初始记忆 | “来到都市浮沉，命运就此展开。” |
| 突破流程 | `allowBreakthrough: false`；不会进入修仙式自动/手动突破，阶段由事件 `setStage` 推进 |

属性是固定四维的题材化标签，而不是独立的企业/财务/职位资源系统。世界卡没有现金流、负债、公司股权等字段。

## 3. 人物

### `npc-mentor` — 周主管

| 字段 | 值 |
|---|---|
| ID / 名称 | `npc-mentor` / 周主管 |
| 年龄 | 38 |
| 目标 | 带好新人，稳住部门业绩 |
| 初始好感 | 55 |
| 特质 | 务实、严格 |
| 初始最近行动 | 在会议室准备季度汇报。 |

周主管是当前唯一世界卡 NPC。`urban-overtime` 的效果会改变他的好感、记忆和最近行动；其他事件没有 `npcEffects`。世界卡 NPC 没有年度自主演化/独立行动定义。

### 林岚（文本人物，尚未成为 NPC 实体）

`urban-restructure-referral`、`urban-handover`、相关结果文本和玩家记忆中出现“林岚”，是“通过团建认识、产品组内推”的关键人物；当前 `npcs` 数组中没有她的实体 ID、好感或关系数据。不要把林岚任意写成 `npc-lan` 等未声明 ID；如果后续要给她实体关系，必须先作为内容/引擎数据变更另行审查。

## 4. 世界规则

`taboo`（提示性禁忌；不会自动执行）：

- 伪造履历
- 篡改报表

实际执行的约束：

```text
id: urban-fraud
description: 职场造假
message: 简历与业绩造假会让职业生涯蒙上污点。
forbiddenKeywords: 伪造学历、篡改报表
penalty:
  stats: { mindset: -5 }
  addMemory: 做了违背职业底线的事。
```

当前没有 `forbiddenFlags` 或 `unless` 例外。约束检查覆盖选项文本/关键词及自由行动文本；违规时正向效果被替换为惩罚。不要把“职场道德”仅写在 `taboo` 中就声称会机械惩罚。

## 5. 全部已有事件

### `urban-overtime` — 加班夜

- 触发：`weight: 4`；无阶段/标记/once 条件；可重复。
- 场景：方案明早交付，办公室只剩几盏灯，周主管路过你的工位。
- `stay`（留下把方案做完）— 精力 -4、专业能力 +5、心态 -1；写入 `proven-skill`；`npc-mentor` 好感 +3、记忆“见过你在加班夜赶完方案”、最近行动“注意到你留到最后。”结果：逐页改完方案，窗外泛白。
- `leave`（准点下班）— 精力 +3、心态 +2。结果：按时离开，睡了好觉。
- `ask`（请周主管把关）— 精力 -1、人脉 +2、专业能力 +2；`npc-mentor` 好感 +2、最近行动“被你请去把关方案。”结果：他指出两处关键问题。

### `urban-dinner` — 部门团建

- 触发：`weight: 3`；无阶段/标记/once 条件；可重复。
- 场景：部门晚饭，席间有人聊下季度项目，有人看手机。
- `join`（主动加入聊天）— 人脉 +5、精力 -2；写入 `networked`。结果：认识其他组同事，听到消息。
- `early`（吃完饭早些回去）— 心态 +2、精力 +2。结果：保存精力，夜里把书翻完。
- 关键关系：`networked` 读取后续都市“并组之后”路线；但当前没有林岚实体、好感或关系数值。

### `urban-review` — 晋升评审

- 触发：`weight: 2`；`requirement: { requiredFlags: ["proven-skill"], stats: { comprehension: 50 } }`；`once: true`。
- 场景：季度评审名单出现你的名字，周主管让你准备述职。
- `apply`（认真准备述职）— 专业能力 +3、精力 -2；写入 `promoted`；`setStage: 1`。结果：评审组给出新的职级。
- `wait`（主动把机会让给别人）— 心态 +1。结果：你说还需要积累。

### `urban-lead` — 带队机会

- 触发：`weight: 2`；`requirement: { minRealm: 1, requiredFlags: ["promoted"] }`；`once: true`。
- 场景：新项目组成立，负责人位置空着，有人提议你试试。
- `take`（接下项目负责人）— 人脉 +4、专业能力 +2、精力 -3；写入 `lead`；`setStage: 2`。结果：带人、排期、对客户，也被迫掌握项目。
- `decline`（继续专注本职工作）— 专业能力 +2、精力 +1。结果：婉拒，打磨手艺。

### `urban-partner` — 合伙邀请

- 触发：`weight: 2`；`requirement: { minRealm: 2, stats: { spirit: 45, comprehension: 60 }, requiredFlags: ["lead"] }`；`once: true`。
- 场景：合作方提出新团队，周主管把合伙协议推到你面前。
- `accept`（签下合伙协议）— 心态 +3；写入 `partner`；`setStage: 3`。结果：你不再只是执行者。
- `stay`（暂时留在原公司）— 精力 +2。结果：把协议收进抽屉观察。

### `urban-restructure` — 部门调整（无内推消息版）

- 触发：`weight: 2`；`requirement: { minRealm: 1, excludedFlags: ["networked", "restructure-done"] }`；`once: true`。
- 场景：部门合并，人事递来补偿协议和留任申请。
- `accept-package`（接受补偿离开）— 精力 +2、心态 +2；写入 `laid-off`、`restructure-done`。结果：签约，把工牌放进纸箱。
- `stay`（申请留下）— 人脉 +1、心态 -2；写入 `restructure-done`。结果：写下申请，继续留在原团队。
- 该事件被排除 `networked`；参加过团建并写入 `networked` 的玩家不会触发这一普通版本，而走 `urban-restructure-referral`。

### `urban-restructure-referral` — 并组之后（内推消息版）

- 触发：`weight: 2`；`requirement: { minRealm: 1, requiredFlags: ["networked"], excludedFlags: ["restructure-done"] }`；`once: true`。
- 场景：部门合并，人事给出两文件；手机亮起，林岚说产品组缺人，已经提了你的名字；她借你的充电宝还在抽屉里。
- `accept-package`（接受补偿离开）— 精力 +2、心态 +2；写入 `laid-off`、`restructure-done`。结果：离开公司。
- `stay`（申请留下）— 人脉 +1、心态 -2；写入 `restructure-done`。结果：继续留在原组。
- `apply-transfer`（请林岚内推，申请转组）— 写入 `restructure-done`、`transfer-applied`；记忆“通过团建认识的林岚申请转去产品组，等候答复。”结果：人事收下申请，等待产品组点头。
- 这条是当前都市因果链的小样：`urban-dinner:join` → `networked` → 并组之后 → `transfer-applied` → 后续交接。

### `urban-handover` — 一张交接单

- 触发：`weight: 3`；`requirement: { requiredFlags: ["transfer-applied"], excludedFlags: ["laid-off", "partner", "transfer-closed"] }`；`once: true`。
- 场景：转组申请有回音，林岚带来交接单；产品组要你接手积压客户反馈，原组也留了位子。
- `take`（签字，接下积压的工作）— 精力 -3、人脉 +2；写入 `transfer-closed`、`joined-product`；记忆“转到产品组，和林岚接手了积压的客户反馈。”结果：还充电宝，和林岚一起回拨客户电话。
- `withdraw`（撤回申请，留在原组）— 心态 +2；写入 `transfer-closed`；记忆“撤回转组申请，留在原组。”结果：还充电宝，林岚说下回团建记得带条线。

## 6. 隐藏分支与结局

| ID | 标题 | 条件 | 性质 |
|---|---|---|---|
| `urban-partner-ending` | 合伙人之路 | `minRealm: 3`；`requiredFlags: ["partner"]` | 立即隐藏结局；奖励记忆“成为团队合伙人。”；`ending: immediate` |
| `urban-exit-ending` | 离开写字楼 | `requiredFlags: ["laid-off"]` | 立即隐藏结局；奖励记忆“离开了写字楼。”；`ending: immediate` |

当前没有非 immediate 隐藏机缘。`partner` 与 `laid-off` 是两条主要结局线的标志；`transfer-applied` 与交接线是并行的小样分支，`joined-product` 当前没有后续消费者。

## 7. 成长路线与当前因果关联

### 7.1 事业晋升线

```text
urban-overtime:stay
→ proven-skill
→ urban-review:apply
→ promoted + setStage 1
→ urban-lead:take
→ lead + setStage 2
→ urban-partner:accept
→ partner + setStage 3
→ urban-partner-ending（immediate）
```

条件：`urban-review` 还要求专业能力 ≥50；`urban-partner` 还要求人脉 ≥45、专业能力 ≥60。没有自动企业/财务模拟。

### 7.2 团建与内推线

```text
urban-dinner:join
→ networked
→ urban-restructure-referral:apply-transfer
→ restructure-done + transfer-applied
→ urban-handover:take
→ transfer-closed + joined-product
```

如果 `urban-dinner` 选择早退，则没有 `networked`；部门调整只能走普通 `urban-restructure`。`urban-restructure` 和 `urban-restructure-referral` 都使用 `restructure-done` 防止重复调整。

`urban-handover:take` 目前没有后续事件读取 `joined-product`；`transfer-closed` 当前主要用于防止重复进入交接（`urban-handover` 的 excludedFlags）。这两项是否作为“记录/预留”或需要后续内容，见 backlog。

### 7.3 离职线

`urban-restructure:accept-package` 或 `urban-restructure-referral:accept-package` 写入 `laid-off`，下一次结算/结局检查触发 `urban-exit-ending`（immediate）。走离职路线后不再进入在职晋升/交接。

### 7.4 flag 来源与消费者

| flag | 来源 | 当前消费者/备注 |
|---|---|---|
| `proven-skill` | `urban-overtime:stay` | `urban-review` 的 requiredFlags |
| `networked` | `urban-dinner:join` | `urban-restructure` 的 excludedFlags；`urban-restructure-referral` 的 requiredFlags |
| `promoted` | `urban-review:apply` | `urban-lead` 的 requiredFlags |
| `lead` | `urban-lead:take` | `urban-partner` 的 requiredFlags |
| `partner` | `urban-partner:accept` | `urban-partner-ending` 的 requiredFlags；交接的 excludedFlags |
| `laid-off` | 两个部门调整的 `accept-package` | `urban-exit-ending`；交接的 excludedFlags |
| `restructure-done` | 部门调整/内推/交接申请中的选择 | 防止后续再次触发调整（`urban-restructure` 与 `urban-restructure-referral` 的 excludedFlags） |
| `transfer-applied` | `urban-restructure-referral:apply-transfer` | `urban-handover` 的 requiredFlags |
| `transfer-closed` | `urban-handover:take` / `withdraw` | 交接的 excludedFlags（防重复） |
| `joined-product` | `urban-handover:take` | **当前无消费者**（记录/预留） |

## 8. 当前缺口与不能假设的能力

- 事件池只有 8 个；`urban-overtime`、`urban-dinner` 可重复，其余 6 个 `once`。
- 林岚是关键叙事人物但不是 NPC 实体；若需要“与林岚关系/后续记忆”的真实状态，必须另行设计世界卡 NPC 或事件 flag 结构并考虑引擎能力，不能直接写未声明 ID。
- 没有机缘/宏观世界事件、企业/财务资源、独立职位实体、NPC 自主演化、物品栏；`充电宝`、`协议`、`客户反馈`等都是叙事文本，不是物品字段。
- `joined-product` 等标记没有后续消费者；可用于人物因果链 backlog。
- 当前没有通用事件调度；都市小样通过事件级 `requirement` 和 flags 表达，不保证“进入候选池后下一回合必然出现”，也不因错过时间而自动过期。
- 当前已实现 `restructure-done` 共享标记，避免先留任/先团建后重复调整；修改这条链时不要破坏这个互斥语义。
