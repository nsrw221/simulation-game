# Simulation Game 内容创作规范

- **基线 commit**：`0c1fb9d17b91cefa5236e1bd2d9ef03cc467f1cb`
- 本文是面向外部内容创作模型的**当前事实接口**。它不代表所有规划能力已经实现；凡是“当前不支持”的项目，不得为了凑剧情而写进正式世界卡。

## 1. 先判断：哪些能力能写，哪些只能提出需求

### 1.1 当前可以直接创作

- 本地 `ScenarioEvent`：标题、叙事、权重、触发条件、1–12 个选项、选项效果、一次性事件。
- 资源只有**四维属性 + 寿命 + flags**；不是独立资源系统。
- 记忆只有字符串数组；玩家 `addMemory`，NPC 通过 `npcEffects[].memory`。
- 人物关系只有 NPC 好感 `affinity`（0–100）和 cultivation 年度演化中的 `relationships` 数值；普通世界卡 NPC 不能自己演化。
- 隐藏分支和 immediate 隐藏结局。
- 世界规则中的禁止关键词/flag 与有限惩罚。
- 世界背景、世界书（用于 API 提示上下文）、静态 NPC、命名、阶段、社会层级、依赖声明。
- H1-lite 可选的 AI 叙事增强：只用于本地模式的叙事呈现；不是新的事件或状态系统。

### 1.2 当前不支持，禁止伪装为字段

- 新属性 key（只能重命名 `health/spirit/comprehension/mindset` 的标签）。
- 金币、物资、粮食、银两、企业、物品栏、独立物品归属等资源系统。
- 事件级冷却、延迟、优先级、互斥、链 ID、事件包调度。
- 选项级 `requirement`（事件触发条件不是每个选项的条件）。
- 加权 `outcomes`、随机结果分支、`endTone`、`requiresItem`。
- 清除 flags/记忆、删除 NPC、任意修改 NPC `relationships`、NPC 独立行动定义。
- 任意自定义结局触发、评分权重、称号池、时间规则、自由行动规则表。
- 运行时脚本、HTML、正则、外部 API、后端、数据库或插件。
- 独立记忆系统、通用事件实例、完整调度器和 HybridDriver。

如果策划确实需要以上能力，输出应写“需要引擎能力的依赖”，而不是发明字段。

## 2. ID、命名和引用规则

- 世界 ID、事件 ID、选项 ID、NPC ID、隐藏分支 ID、world rule ID、world lore ID 使用安全 ID：`[a-zA-Z0-9_-]{1,80}`，不能使用原型属性名（如 `prototype`）。
- 事件 ID 在所属世界的事件池内唯一；选项 ID 在所属事件内唯一；NPC ID 在世界 NPC 列表内唯一。
- 玩家保留 ID：`player`；世界卡 NPC 不能使用 `player`。
- 现有 ID 是**稳定接口**：不得重命名、复用或删除已有事件/人物/标记来“重新设计”。新增内容应使用不与现有 ID 冲突的新 ID。
- 既有 flag 都保留语义；不要因为两个故事相近就重定义。引擎把 flag 当作精确字符串匹配。
- 引擎生成的 `secret:<hiddenBranchId>` 属于隐藏分支内部状态，不应由作者手动设置；cultivation 的 `bond:`/`rift:` 也由年度演化生成。
- 实体 ID 引用必须先存在于对应世界/NPC/状态中；世界卡校验会检查属性、特质、NPC 引用和重复 ID。

## 3. 世界卡字段（当前 v2）

当前协议常量为 `format: "simulation-game/world"`、`schemaVersion: 2`。世界卡是纯 JSON，不允许执行脚本。

| 字段 | 必填/范围 | 说明 |
|---|---|---|
| `id` | 必填，安全 ID | 世界 ID；不得与内置世界冲突，具体以现有规则为准 |
| `name` | 1–100 字符 | 显示名称 |
| `description` | 0–500 字符 | 简介，人物/世界差异的第一层信息 |
| `author` | 0–100 字符 | 可选作者署名 |
| `background` | 1–8000 字符 | 公开世界背景；API 提示和 H1-lite 叙事上下文会使用 |
| `realms` | 2–12 个非空字符串，每项 ≤60 | 成长阶段顺序；索引从 0 开始 |
| `socialRanks` | 可选，2–12 项 | 社会地位展示名；缺省沿用 `realms` |
| `attributes` | 3–4 项，且 key 只能是固定四键 | 只能改标签/描述，不能新增属性机制；现有内置世界都使用四项 |
| `playerName` | 1–80 字符 | 玩家初始名称 |
| `initialAge` / `initialLifespan` | 整数；寿命必须大于年龄 | 初始年龄与寿命 |
| `initialStats` | 必填对象 | 已声明属性的初始值，0–100 |
| `traits` | 可选，最多 20 项 | 初始特质；事件可用 `requiredTraits` 检查 |
| `startingFlags` | 可选，最多 50 项 | 开局已有 flags |
| `npcs` | 可选，最多 20 项 | 静态 NPC 定义，见下 |
| `lorebook` | 可选，最多 1000 条 | API 提示使用的世界书条目，不是本地事件触发器 |
| `eventPool` | 最多 250 个事件 | 本地事件定义 |
| `hiddenBranches` | 最多 60 项 | 隐藏机缘/隐藏结局 |
| `worldRules` | 可选 | `taboo` 和 `constraints` |
| `allowBreakthrough` | 布尔 | 是否允许通用关闭突破流程；`false` 时不进入修仙式突破 |
| `lifespanLabel` | 1–20 字符 | 寿命显示标签，如“人生”“生命” |
| `rankStyle` | 可选 | `ancient` / `cultivation` / `fantasy` / `modern` |
| `dependencies` | 可选，最多 10 个世界 ID | 只检查世界依赖存在，不代表事件包组合/版本约束 |
| `contentVersion` | 1–1000000000 整数 | 内容修订；改编已有世界应递增并考虑快照 |
| `schemaVersion` | 必须为 2 | 协议版本 |

### 3.1 NPC 定义

世界卡 NPC 字段：`id`、`name`、`age`、`goal`（必填），可选 `affinity`（0–100）、`traits`（最多 20）、`lastAction`（≤300）。

限制：

- 世界卡 NPC 是**静态 NPC**：没有独立的可选行动定义，也不会因为世界卡被编译而自动获得年度 `evolveYear`。
- 当前只有《缥缈仙途》在代码中带有专属年度演化、涌现 NPC 和 `relationships` 变化；普通世界卡不应假设有同样能力。
- 世界卡 NPC 目前没有 `realmIndex` 的独立作者字段；编译后从初始状态继承基础设置。不要写未支持的 NPC 字段。
- 编译时普通世界卡 NPC 的基础属性沿用世界 `initialStats`，寿命取 `max(initialLifespan, NPC 年龄 + 1)`，初始阶段为 0，初始 memory 为空；因此不要写 `npc.stats`、`npc.realmIndex` 或初始 memory 字段。
- NPC 关系可以用事件 `npcEffects[].affinity` 做小幅变化；不能通过效果直接写 `relationships` 数值。

### 3.2 世界书

`lorebook` 条目支持：`id`、`comment`、`keys`（最多 64 个）、`content`（1–16000 字符）、`constant`、`enabled`、`order`、`probability`（0–100）、`group`。它主要用于 API 模式的提示上下文；本地事件门槛由 `eventPool`/`requirement` 决定，不使用世界书作为事件触发条件。H1-lite 增强默认发送世界标题、简介、背景和公开人物/历史，不遍历全部世界书。

## 4. 事件字段（`ScenarioEvent`）

| 字段 | 限制 | 行为 |
|---|---|---|
| `id` | 安全 ID，世界事件池内唯一 | 事件身份；`once` 和 timeline 记录依赖它 |
| `title` | 1–120 字符 | 呈现标题 |
| `narration` | 1–8000 字符 | 本地原文；也是 H1-lite 增强事实输入 |
| `weight` | 0.01–10000（缺省导入为 1） | 本地加权抽取；0 或非法值不会进入候选池 |
| `minRealm` | 阶段整数，0–`realms.length-1` | 事件触发的最低阶段 |
| `requiredFlag` | 1–40 字符 | 单一必需 flag；也可用 `requirement.requiredFlags` |
| `excludedFlag` | 1–40 字符 | 单一排除 flag；也可用 `requirement.excludedFlags` |
| `once` | 布尔 | 该事件 ID 在 timeline 中出现过则不再进入候选 |
| `requirement` | `ChoiceRequirement` 对象 | 追加事件触发条件，见下 |
| `choices` | 1–12 项 | 选项数组，见下 |

### 4.1 触发条件 `ChoiceRequirement`

当前真实施行的字段：

| 字段 | 行为与范围 |
|---|---|
| `minRealm` / `maxRealm` | 当前玩家阶段索引的上下限；0–阶段数-1 |
| `minAge` / `maxAge` | 年龄上下限；整数 |
| `dead` | 仅当玩家 `health <= 0` 时满足 |
| `stats` | 每个属性是**最低值**；0–100；没有上限条件 |
| `society` | `stability` / `prosperity` 的最低值；0–100；没有上限条件 |
| `requiredFlags` | 最多 20 个；全部必须存在 |
| `excludedFlags` | 最多 20 个；任一存在则不满足 |
| `requiredTraits` | 最多 20 个；全部必须存在；世界卡会检查 trait 已声明 |

注意：

- 没有逻辑 `OR`、没有 `not has trait`、没有随机触发条件、没有时间/轮次条件、没有 `maxStats`/`maxSociety`。
- 想要“不同选择分支”，通常要写多个事件并用 flags + requirement 切换，而不是在一个事件里写条件选项。
- 本地事件池还会自动避开最近 3 条 timeline 中同 ID/同标题的事件；这不是事件卡上的冷却字段，也不保证“下一回合必然出现”。
- 代码侧 `Scenario.canPresentEvent?(state, eventId)` 可为内置代码世界追加运行时参与条件（修仙已对 `old-friend`、`rival-duel`、`cave-return`、`sect-exam`、`inheritance-study` 检查参与 NPC 存活且未坐化）；**它不属于世界卡 JSON 或快照字段**，外部作者不能在世界卡中声明 NPC 存活/好感条件。
- 组合式人物生成（`src/core/character-gen.ts`）目前也是代码侧能力：按权重与兼容条件组合原型、出身、性格、目标，固定 5 次抽样；外部世界卡作者仍只能编写 `WorldNpcDef` 固定 NPC。

### 4.2 选项 `Choice`

| 字段 | 限制 | 说明 |
|---|---|---|
| `id` | 安全 ID，事件内唯一 | 选项 ID；不得与后续历史事件复用语义冲突 |
| `label` | 1–300 字符 | 玩家可见行动 |
| `outcomeText` | 1–2000 字符 | 选择后的本地结果文本；必须描述选择后果 |
| `effect` | `ChoiceEffect`（可缺省） | 选项生效的规则变化；没有变化时给 `{}`，不要随意省略真实后果 |

每个选项都应是有意义的选择：至少改变属性、寿命、flag、NPC 状态、阶段、社会指标或后续机会之一；避免只有文案不同但无后果的伪选择。

### 4.3 效果 `ChoiceEffect`

| 字段 | 限制/行为 |
|---|---|
| `stats` | 只允许四维 key；每项为数值变化；世界卡范围 -20 至 20，内置修仙历史内容可见 -25；运行时总属性裁剪为 0–100 |
| `lifespan` | -10 至 20；运行时寿命至少为 1 |
| `addMemory` | 最多 120 字符；追加到玩家 memory；空字符串会被运行时忽略 |
| `setFlag` | 1–40 字符；写入一个全局 flag；不可清除 |
| `setFlags` | 最多 8 项；当前校验允许每项 ≤200 字符（既有内容短且稳定）；写入多个 flag；不可清除 |
| `society` | `stability`/`prosperity` 基础变化，-20 至 20；实际变化按玩家当前社会地位倍率缩放，并裁剪 0–100 |
| `npcEffects` | 最多 6 项；每项 `npcId`、可选 `affinity`（-20–20）、`memory`（≤120）、`lastAction`（≤120）；NPC 必须存在且不能是玩家 |
| `setStage` | 阶段索引整数；只能设置到当前世界 `realms` 的有效下标 |

NPC 好感会被夹在 0–100；NPC 记忆是追加字符串；`lastAction` 覆盖当前动作并记录年份。当前没有“删除记忆”“清除 flag”“修改 NPC 关系矩阵”的效果。

### 4.4 隐藏分支 `HiddenBranch`

- 字段：`id`、`title`（≤120）、`narration`（≤800，注意比普通事件短很多）、`requirement`、可选 `reward`、`rankBonus`（0–500）、`secretTitle`（≤120）、`ending`（只能是 `'immediate'`）。
- 条件匹配只在满足 requirement 且未解锁时触发；匹配顺序按数组顺序，结算后以及结局检查时都会检查。
- 隐藏分支可以给属性、flag、记忆、寿命、NPC 效果、阶段等奖励；`society` 也会按社会层级结算。
- 没有 `ending: 'immediate'` 的隐藏分支是隐藏机缘/奖励，不是结局。
- `ending: 'immediate'` 隐藏结局优先于普通死亡/寿终/最高阶段结局，并可能给予 `rankBonus` / `secretTitle`。
- 隐藏分支写入 `secret:<id>`，之后的二次检查会跳过；不要自行设置该前缀。

### 4.5 世界规则 `WorldRules`

```json
{
  "taboo": ["世界禁忌的文字说明"],
  "constraints": [
    {
      "id": "constraint-id",
      "description": "规则简介",
      "message": "触犯时显示的解释",
      "forbiddenFlags": ["forbidden-flag"],
      "forbiddenKeywords": ["禁止行为关键词"],
      "unless": { "minRealm": 2 },
      "penalty": { "stats": { "health": -15 }, "addMemory": "触犯规则的记忆" }
    }
  ]
}
```

真实限制与执行细节：

- `taboo` 是文字约束，会进入 AI 提示；**不是**自动规则谓词。
- `constraints` 用于事件选项和自由行动；检查事件选项的 `label + " " + outcomeText` 以及该选项要设置的 flags，或自由行动文本。
- `forbiddenKeywords` 是字符串包含匹配，不是正则；`forbiddenFlags` 检查待写入 flags。
- `unless` 是 `ChoiceRequirement`；满足例外条件时不判违规。
- 违规时正向效果被惩罚效果替换；当前运行时只结算惩罚中的 `stats`、`lifespan`、`society`、`addMemory`。不要依赖惩罚中的 `setFlag`/`setStage`/`npcEffects` 生效。
- 约束不一定对隐藏分支奖励单独执行；作者不要把隐藏分支当作绕过惩罚的可靠机制。

## 5. 实际代码中的事件示例

以下字段均来自当前基线源码；示例用于对照 schema，不是建议机械复制。

### 5.1 修仙洞府链：`ancient-cave` 与 `cave-return`

`ancient-cave` 在 `minRealm: 2` 时才进入候选；`seal` 写入 `cave-secret`，`explore` 不写入。`cave-return` 通过 `requiredFlag: "cave-secret"`、`once: true` 接续，并让 `open` / `share` 写入不同 flag。真实摘录：

```json
{
  "id": "cave-return",
  "title": "重返洞府",
  "weight": 3,
  "minRealm": 2,
  "requiredFlag": "cave-secret",
  "once": true,
  "choices": [
    {
      "id": "open",
      "label": "推开内室的门，独自接下这份机缘",
      "outcomeText": "门轴发出一声干涩的呻吟。……",
      "effect": {
        "stats": { "comprehension": 15, "spirit": 15 },
        "setFlag": "inheritance",
        "addMemory": "获得古修传承"
      }
    },
    {
      "id": "share",
      "label": "下山请苏晚晴同来，一起打开内室",
      "outcomeText": "苏晚晴踩着湿滑的石阶赶来……",
      "effect": {
        "stats": { "comprehension": 8 },
        "setFlag": "shared-inheritance"
      }
    }
  ]
}
```

**作者要学到的结构**：先有可错过的入口事件，再有 `once` 后续；后续用事件结果 flag 识别分支。不要另造 `chain` 字段，也不要在没有来源的情况下要求 `requiredFlag`。

### 5.2 都市 NPC 效果：`urban-overtime`

```json
{
  "id": "urban-overtime",
  "title": "加班夜",
  "weight": 4,
  "choices": [
    {
      "id": "stay",
      "label": "留下把方案做完",
      "outcomeText": "你逐页改完方案，窗外已经泛白。",
      "effect": {
        "stats": { "health": -4, "comprehension": 5, "mindset": -1 },
        "setFlags": ["proven-skill"],
        "npcEffects": [
          {
            "npcId": "npc-mentor",
            "affinity": 3,
            "memory": "见过你在加班夜赶完方案",
            "lastAction": "注意到你留到最后。"
          }
        ]
      }
    }
  ]
}
```

真实事件还有 `leave` 和 `ask` 两个选项；这里只展示字段结构。`proven-skill` 后续被 `urban-review` 的 `requirement` 读取；`npc-mentor` 是真实世界卡 NPC ID。

### 5.3 西幻前置与 stage 成长：`fantasy-ruins` / `fantasy-trial`

```json
{
  "id": "fantasy-ruins",
  "title": "遗迹入口",
  "weight": 3,
  "once": true,
  "requirement": { "requiredFlags": ["scouted"] },
  "choices": [
    {
      "id": "enter",
      "label": "举着火把进入",
      "outcomeText": "你避开石廊里的机关，带回一件旧时代的遗物。",
      "effect": { "stats": { "comprehension": 3, "health": -5 }, "setFlags": ["ruin-loot"] }
    }
  ]
}
```

`ruin-loot` 目前没有消费者，这是 backlog 中的待补后续，不是已存在的物品系统。`fantasy-trial` 的 `pass` 选项需要 `requirement.requiredFlags: ["scouted"]`、`stats.comprehension: 45`，并写入 `ranked`、`setStage: 1`；不要把“考核”写成没有条件检查的固定事件。

### 5.4 隐藏分支的真实写法：`sword-heart`

```json
{
  "id": "sword-heart",
  "title": "剑心通明",
  "narration": "演武场上经年磨砺，你终于在一招一式间窥见剑心本质。……",
  "requirement": {
    "requiredFlags": ["sect-member"],
    "stats": { "mindset": 65, "comprehension": 55 },
    "minRealm": 1
  },
  "reward": {
    "stats": { "comprehension": 8, "mindset": 5 },
    "setFlag": "sword-heart",
    "addMemory": "悟出剑心通明"
  },
  "rankBonus": 45,
  "secretTitle": "剑心通明的问道者"
}
```

这是**非 immediate** 隐藏机缘；它不会直接结束游戏，因此 `ending` 字段省略。若写成 `ending: "immediate"` 就会改变结局语义。

## 6. NPC、关系、记忆与因果链的当前写法

### 6.1 NPC 关系

- `npcEffects[].affinity` 是玩家对 NPC 的好感变化，范围 -20 到 20，结算后裁剪 0–100。
- `npcEffects[].memory` 追加 NPC 记忆；`lastAction` 覆盖本年最近行动。
- `npcEffects` 只能引用存在且不是玩家的 NPC；普通世界卡 NPC 没有 `relationships` 作者字段，事件效果也不能直接写入 `relationships`。
- cultivation 的年度演化会修改 NPC 关系、好感、记忆和行为；这是专属引擎逻辑，不是世界卡通用字段。
- 内容中若要表达“两人关系变化”，优先用 NPC `lastAction`、`memory` 和玩家可见事件后果；不要把不存在的 `relationship` 字段塞进世界卡。

### 6.2 记忆

- 玩家 `addMemory` 是字符串追加；NPC `memory` 只通过 `npcEffects` 追加。
- 记忆不能作为事件条件的直接查询字段，不能用 `requiredMemory`；要用记忆影响后续，需同时写入可检查的 flag、属性或阶段。
- H1-lite 增强上下文只向模型发送玩家最近记忆、与玩家有名字关联的 NPC 记忆片段以及过去 3 条时间线摘要；不是通用记忆库。

### 6.3 因果链的当前表达方式

当前没有事件链引擎。可靠写法是：

```text
事件 A 的选项 → 写入 flag / 阶段 / 属性 → 事件 B 的 requiredFlag / excludedFlag / requirement → 事件 B 的选项 → 后续事件
```

要求：

- 每个被读取的 flag 都应有明确来源；没有来源的 `requiredFlag` 会造成不可达。
- 每个被写入的 flag 应说明它是“后续消费者”还是“结局/记录标记”；无消费者且无记录意义的 flag 应先作为 backlog 缺口。
- 一个事件若使用 `once: true`，应确认玩家仍有机会看到其后续；不要用 `once` 掩盖互斥分支。
- 没有“错过期限”“冷却”“事件优先级”“事件互斥 ID”字段；需要这些能力时，先写内容需求，不直接新增字段。
- 现有都市“团建→内推→交接”是可参考的合法链：`networked` → `transfer-applied` → `transfer-closed`；但这只是当前实现小样，不代表通用链引擎存在。

## 7. 内容质量与叙事规范

### 7.1 默认叙事方向

- 呈现一个正在运行的世界，而不是写一篇必须精彩的小说。
- 根据人物身份、利益、目标和已知信息写合理行为与对话，以事实和因果推进。
- 允许平淡、直接、琐碎和不完整的表达；普通事件不需要高潮，普通对话不需要深意，普通物品不需要象征意义。
- 避免修辞堆砌、刻意象征、机械制造悬念、每个事件都追求高潮、模板化对白和无实际价值的环境描写。
- 不替玩家决定感受、价值判断或尚未选择的行为；不虚构已经确定的事实和规则结果。

### 7.2 事实与状态一致性

- 事件 ID、选项 ID、文本、条件和效果必须一一对应；不要让选项台词承诺属性/flag 未兑现的后果。
- NPC 的 `goal`、`lastAction`、好感、记忆要符合当前世界状态；不要凭空让 NPC 知道未揭示的秘密。
- 事件叙事只能引用玩家已见或该事件事实中合理可知的信息；隐藏分支、未来事件、事件池和未揭示的未来条件不要塞进正文。
- 文本可以润色，但不得改变权威效果、事件身份或随机数结果；AI 增强只输出叙事正文，不输出新选项/效果。

### 7.3 H1-lite 叙事增强使用的事实边界

当前本地事件/看海最近一回合的 AI 叙事增强会按需传递：事件标题、本地原文、选项文本、已确定的结果；公开世界标题/简介/背景；当前时间；玩家姓名、年龄、阶段、特质和最近记忆；与事件文本提及人物相关的公开目标、好感、最近行动、已知关系/记忆；最近 3 条历史摘要。它不会主动发送 `hiddenBranches`、未来 `eventPool` 条目、未揭示秘密，也不接收新选项或权威效果。内容作者不要把“让 AI 补完隐藏剧情”写成事件设计；如果隐藏信息必须在未来揭示，应通过后续事件和 flag 正式呈现。

## 8. 提交外部模型草案时的建议格式

```text
世界：cultivation / urban-life / fantasy-adventure
来源：作者固定 / 组合情境 / 人物行为 / 历史后续 / 世界变化 / AI 候选
拟新增事件 ID：
关联人物 ID：
触发条件：...
读取 flags：
写入 flags：
分支/后续：
每个选项：ID、label、outcome、effect、失败/退出路线
需要的新引擎能力（如有）：...
事实与因果依据：...
已知限制与未验证项：...
```

外部模型不应直接给出“删除旧事件”“改已有 flag 语义”“新增未知字段”的提案；应先标为需要人工/架构确认。

## 9. 提交前检查清单

- [ ] 世界 ID、事件 ID、选项 ID、NPC ID、flag 命名不与现有内容冲突。
- [ ] 事件触发条件使用的属性、阶段、年龄、flag、trait、NPC 均存在且可达。
- [ ] 每个 effect 字段都在当前 schema 中；没有 `outcomes`、`requiresItem`、`minTurn`、`priority` 或自造字段。
- [ ] 每个 flag 有来源和用途；临时的纯记录 flag 明确标注“记录/预留”。
- [ ] 选项不是伪选择；有失败路线或退出状态。
- [ ] 不影响已有主线；不把 `once` 当通用链路；不重复用同一个 ID。
- [ ] 文本不替玩家决定情绪/行为，不透露隐藏未来，不把 NPC 写成只服务玩家的工具。
- [ ] 隐藏分支为 immediate 时确认其结局优先级和 `rankBonus` 语义。
- [ ] 世界规则不是只写在 `taboo` 中却声称会自动惩罚；真正需要执行的限制必须写 `constraints`。
- [ ] 对外部模型生成的草案保留人工审查记录；不直接发布。

## 10. 当前引擎执行顺序（作者必须知道的边界）

1. 本地或 API 驱动给出手动回合的 `TurnPresentation` 或看海/自动结果。
2. `applyChoice`/`applyAutoTurn` 结算：属性、寿命、阶段、flags、记忆、NPC 效果、社会指标。
3. 时间推进、跨年年龄增长、年度演化（cultivation 有，普通世界卡没有）。
4. 自动突破（cultivation `autoBreakthrough` 且满足条件）。
5. 隐藏分支检查：immediate 隐藏结局在结局检查中优先；普通隐藏分支按数组顺序匹配。不要依赖同一次结算连续触发多个非预期隐藏分支。
6. 结局检查（immediate 隐藏结局优先，然后气血≤0、寿终、最高阶段/飞升等）。
7. 写入 timeline/log。

内容作者不能跳过这套顺序，也不能通过更改叙事文本阻止规则结算。插件、脚本、自定义行动或独立资源系统都不在当前基线中。
