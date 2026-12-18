# 「同道求助」内容组合处理设计

2026-12-19 · 清明（DeepSeek Harness）· 任务 `tr8cfa` · 基线 main `508d0062bcc0a3c4f49c49c6135b19de63919bea`

> **接入状态（2026-12-19-r2）**　15 组情境已在整合分支接入，尚未发布。下文的源码行号、旧标题和 §8.2 的触发统计描述 v0.7.1 基线。实际展示由 [companion-scenes.ts](../src/scenarios/companion-scenes.ts) 的 `applyCompanionSceneDisplay` 处理。运行 `npm test` 后执行 `node scripts/companion-replay.mjs --scenes` 可核对 15 组标题与规则轨迹，验收结果见 [NEXT.md](../NEXT.md)。

- **范围**：只设计「同道求助」的 5 类动机 × 3 个玩家境界段内容如何接到现有组合链路；不改运行时、测试、存档协议、世界卡 schema、`NEXT.md` 或版本标签。
- **输入依据**：基线的 [cultivation.ts](../src/scenarios/cultivation.ts)、[event-composition.ts](../src/core/event-composition.ts)、[local-driver.ts](../src/core/local-driver.ts)、[types.ts](../src/core/types.ts)、[api-driver.ts](../src/core/api-driver.ts)；已验收的 [同道变体与高境界事件分层设计](COMPANION_VARIANT_DESIGN.md) 和 [事件与选项组合设计](EVENT_COMPOSITION.md)。
- **一句话**：15 个新场景只负责标题后缀、叙事和已有选项的文案；选择 ID、顺序、效果以及历史扩展仍由代码规则拥有。第一版不增加任何选择来源、RNG 抽取或存档字段。

## 1. 现有接入点

1. `buildDynamicEvents` 的 `buildCompanionRequest`（`cultivation.ts:301-315`）只生成一个不带具体人物和场景的「同道求助」原型，不读内容、不消耗随机数。无存活候选时不进入事件池。
2. 本地驱动先把原型加入事件池并计算动态权重；`LocalDriver.presentTurn` 先处理 `pending`（`local-driver.ts:76-92`），否则消耗一次随机决定事件。`presentAutoTurn` 复用同一个 `presentTurn` 再按统一随机下标选选项，所以手动和看海共用同一套组合结果。
3. `resolveCompanionRequest`（`cultivation.ts:492-557`）在事件选定后，用**一次**随机抽取参与者；随后按 `classifyCompanionGoal`（`cultivation.ts:142-149`）得到 5 类 `GoalCategory`，构造 `EventSituation`，再调用 `composeChoices`。
4. 当前 `base` 来源是 `requestVariant(category).choices(npc, player)`，`experience` 来源是苏晚晴共享传承（`cultivation.ts:334-371, 530-542`）。`composeChoices`（`event-composition.ts:38-81`）按声明顺序合并、拒绝空/重复 ID，并克隆每个选项及效果。
5. v0.7.1 的标题固定为 `同道求助 · ${npc.name}`（`cultivation.ts:550`），没有情境后缀。

因此，新内容必须在第 3 步选完参与者后做一次**纯展示查表**，不能改变第 2 步的随机数消耗，也不能改变第 4 步的选项来源顺序。

## 2. 15 个共用键

键由「NPC 目标类别 × **玩家**境界段」组成，**不是** NPC 自身境界：

| 玩家境界段 | `scenario.realms[player.realmIndex]` | 值 |
|---|---|---|
| `early` | 凡人、炼气（下标 0–1） | 0 或 1 |
| `foundation` | 筑基（下标 2） | 2 |
| `advanced` | 金丹、元婴、化神（下标 ≥3） | 3、4、5 |

```text
cultivation/early      cultivation/foundation      cultivation/advanced
exploration/early      exploration/foundation      exploration/advanced
livelihood/early       livelihood/foundation       livelihood/advanced
relationship/early     relationship/foundation     relationship/advanced
guard/early            guard/foundation            guard/advanced
```

- `motive` 直接使用 `GoalCategory`：`cultivation`、`exploration`、`livelihood`、`relationship`、`guard`。
- 目标分类继续用现有 `classifyCompanionGoal`，不另增关键字规则或内容侧分类。
- 边界建议：`3` 及以上归 `advanced`，`2` 归 `foundation`，有效值 `0–1` 归 `early`。键只用于本次解析，**不写入** `WorldState`、`TurnPresentation` 或存档。
- 15 个键是内容映射的完整集合；本设计不为 15 键再增加按人物的键；人物专属只作为可选的同键覆盖（见 §8.1）。

## 3. 内容模块合同

建议的内容模块是纯数据，存在代码侧，不进入世界卡 JSON：

```ts
type CompanionRealmBand = 'early' | 'foundation' | 'advanced';
type CompanionSceneKey = `${GoalCategory}/${CompanionRealmBand}`;

type CompanionBaseChoiceId =
  | 'share-all' | 'share-brief' | 'join-trip' | 'scout-first'
  | 'help-inquire' | 'help-shop' | 'sit-listen' | 'decline';

interface CompanionChoiceText {
  label?: string;
  outcomeText?: string;
}

interface CompanionExperienceText {
  /** 当前唯一的历史追加选项；只覆盖显示文案，效果与门槛仍由代码拥有。 */
  'use-shared-inheritance'?: CompanionChoiceText;
}

interface CompanionSceneContent {
  /** 标题后缀，如「稳脉之法」；不写「同道求助」前缀，不写 NPC 名字。 */
  label: string;
  /** 场景正文；只使用下方映射约定的【姓名】占位符。 */
  narration: string;
  /** 可选：覆盖已有 base 选项的显示文案；不允许新增 ID 或效果。 */
  choiceText?: Partial<Record<CompanionBaseChoiceId, CompanionChoiceText>>;
}
```

同批 `tsenmw` 内容稿的字段与运行时位置对齐如下：

| 内容稿字段 | 运行时位置 | 说明 |
|---|---|---|
| 短标题 | `scene.label` | 仅作标题后缀；标题统一由代码加前缀和 NPC 名 |
| 情境正文 | `scene.narration` | 只读展示；共享传承尾句不写在这里 |
| 选项 `label` / `outcomeText` | `scene.choiceText[baseId]` | 仅覆盖同 ID 的显示文案；`id` 顺序和 `effect` 由代码提供 |
| 共享传承选项文案 | `experienceText['use-shared-inheritance']` | 只覆盖该已有选项的显示文案；不定义、不新增选项 |
| `【姓名】` | `npc.name` | 运行时替换 |
| `【玩家】` | 现有代码生成的选项记忆 | 只用于效果里的记忆字符串，不进入本场景显示字段 |
| 效果与记忆结构 | 现有 `requestVariant` / `sharedInheritanceChoice` | 内容稿不得提供；代码原样保留 |

同批 15 组内容稿已给出短标题、情境正文和每个 `base` 选项的 `label`/`outcomeText`，并另给共享传承选项文案；接入时完整使用这些文案，`choiceText`/`experienceText` 的缺省回退只是合同兜底。

- 首批交付要求 15/15 个键都有 `label` 与 `narration`；运行时可用 `Partial<Record<...>>` 查表，缺失走缺项兜底。
- `label`：非空、去除首尾空白后 2–12 个显示字符，不得含「同道求助」、人物名、换行或作为分隔符的 `·`。15 个键的 `label` 标准化后必须互不重复；以防不同键生成相同标题。标题本身包含 NPC 名，故不把 NPC 名写进 `label`。
- `narration`：不能包含共享传承专属线索（如「古修手书」或解开行气关口的答案）；这些线索只在 `experience` 来源适用时由现有代码尾句追加，避免未满足条件就提前提示。
- `choiceText`：键只能是该动机当前 `base` 的选项 ID；未给的字段继续用现有代码文案。`experienceText` 只允许当前历史来源已有的 ID，不能凭内容新增选项。效果、ID、顺序永远不来自内容模块。若内容提供额外选项，它属于新的 `ChoiceSource` 议题，不属于这 15 个场景。
- 显示字段只使用内容稿的 `【姓名】` 占位符，替换为当前参与者姓名；不引入表达式、条件或任意代码求值。`【玩家】` 只允许出现在代码生成的效果记忆里，显示字段使用第二人称「你」。未知占位符在内容校验阶段拒绝。
- 内容存储、版本号和入口文件名由后续实现确定；本设计只规定映射与不变量。

示例（仅示意字段，不作为最终文案）：

```ts
// cultivation/foundation
{
  label: '稳脉之法',
  narration: '【姓名】带着一身尚未理顺的灵力来找你，问的正是筑基后的稳脉关窍。',
  choiceText: {
    'share-all': { label: '摊开手札，把自己的稳脉心得尽数相授' },
    'share-brief': { label: '只指出最容易走岔的两处' },
  },
}
```

## 4. 只读事实与渲染输入

本批 15 组内容不要求在 `EventSituation.facts` 中新增字段；现有事实、参与者快照、选键所需的玩家境界段和姓名替换已足够。

| 可用输入 | 现状 | 本批用途 |
|---|---|---|
| `participants` | `EventSituation` 已有 `id/name/goal/traits/memory/alive` | `【姓名】` 替换、选人后的键与回退；特质/记忆可供后续人物适配参考 |
| `motive` | `EventSituation` 已有 | 选键 |
| `facts.flags`、`facts.year`、`facts.playerSpirit` | `EventSituation` 已有 | 共享传承门控；后续历史来源的结构化条件 |
| `state.characters[playerId].realmIndex` | 当前解析器可读；仅用于本次选键 | 计算 `early/foundation/advanced`，不写入存档、不暴露为内容占位符 |
| 玩家姓名 | 现有 `Character.name` | 只由代码写入既有选项效果的记忆字符串，即内容稿的 `【玩家】` |

- 全部输入是只读快照；解析、候选生成、查表、姓名替换和文案渲染都不能改状态、不能消耗额外随机数、不能读时间/区域设置。
- 不传整个 `WorldState`、`Scenario`、隐藏分支、未来事件池、API 对话、密钥或私人存档。`facts` 仍只允许扁平原始值（字符串/数字/布尔/只读字符串数组）。
- `participants.traits`、`participants.memory` 只作只读参考；**不得解析记忆文本作为选项门槛、发奖依据或效果校验**。历史门槛只认 `flags`、稳定身份、事件 ID/计数等结构化事实。
- 本批不把 NPC 境界、天下指标数值或玩家其他属性暴露给内容稿；内容稿也不应断言 NPC 境界或未实现系统。若后续确有内容需要这些只读值，再单独扩展并测试事实白名单，不在本任务顺带扩大接口。
- 显示字段只做 `【姓名】` 替换；`【玩家】` 只存在于代码生成的效果记忆里，不能出现在 `label`/`narration`/`choiceText`/`experienceText` 中。

## 5. 选项来源与展示覆盖的优先级

本批 15 个场景**不是新的选项来源**，只是展示覆盖。规则层有两个既有来源，保持现在的声明顺序：

| 顺序 | 来源 | 选项 | 规则 |
|---|---|---|---|
| 1 | `base` | 当前 `requestVariant(category)` 返回的基础选项 | ID、顺序、`effect` 不变；场景只能覆盖显示文案，且不得改变效果的语义 |
| 2 | `experience` | 当前只有在既存门槛满足时追加的 `use-shared-inheritance` | 追加在 `base` 之后；不写 flag，不替代青灯拆篇；只允许覆盖显示文案 |

各类动机的基础 ID 合同（实现后测试必须快照锁定）：

| 动机 | `base` 选项 ID（顺序） |
|---|---|
| `cultivation` | `share-all`、`share-brief`、`decline` |
| `exploration` | `join-trip`、`scout-first`、`decline` |
| `relationship` | `help-inquire`、`decline` |
| `livelihood` | `help-shop`、`decline` |
| `guard` | `sit-listen`、`decline` |

优先级从高到低：

1. **规则字段**：选项 ID、顺序、`effect`、门槛、flag、效果记忆和来源资格永远以代码为准；内容、标题后缀、显示文案都不能改。当前 `experience` 门槛精确保持为：`motive === 'cultivation'`、存活参与者含 `npc_su`、`flags` 含 `shared-inheritance`、`playerSpirit >= 3`。**不增加玩家境界或人物境界门槛**，也不把 `sect-member` 等标记当成解锁条件。
2. **来源组合**：`composeChoices` 仍以 `[base, experience, ...未来追加来源]` 声明顺序生成规则选项；`experience` 保留自己的 `applies`、选项 ID、追加位置和效果。内容层不能新增来源、删除来源或把任何选项插到 `base` 之前。
3. **展示覆盖（在 `composeChoices` 之后按 ID 应用）**：场景的 `choiceText` 只覆盖通过的 `base` 选项文案；共享传承选项可由 `experienceText['use-shared-inheritance']` 覆盖 `label`/`outcomeText`。未提供的字段回退现有代码文案；未知 ID、额外 ID 或效果在内容校验中拒绝。展示覆盖不改变选项是否存在、数量、顺序、效果、记忆、flag 或门槛。
4. **标题与正文覆盖**：场景 `label`/`narration` 只改写展示；`narration` 的共享传承尾句仍只在源适用时由代码追加，不能由 `choiceText`/`experienceText` 提供或删除。
5. **未来来源**：若以后新增历史/人物专属选择，必须新建唯一 ID 的 `ChoiceSource`，并**追加在现有来源之后**；不得重排现有来源、抢占现有 ID 或覆盖当前 `use-shared-inheritance` 的门槛。未来来源还必须另行评估看海选中概率与 API 守卫。

这样，重构后的 `experience` 选项文案可以更新（如避免固定代词），但“不满足门槛时不给选项”、追加位置、效果与旧存档冻结都继续成立。

## 6. 缺项兜底

| 缺失/无效 | 处理 |
|---|---|
| 没有存活且符合条件的同行者 | 不生成 `companion-request` 原型（保持 `buildCompanionRequest`）；不伪造人物或场景 |
| 15 键中缺某键 | 退回当前 `requestVariant(category)` 的正文与基础选项；标题退回旧的 `同道求助 · ${npc.name}` |
| 模块存在但缺 `label` | 标题按旧格式；正文/选项仍可用各自回退 |
| 缺 `narration` | 用当前代码变体的 `narration(npc, player)` |
| 缺 `choiceText`、`experienceText` 或其中某字段 | 对该 ID/字段沿用现有代码文案；未知/额外 ID 或额外效果视为内容校验失败，不运行静默合并 |
| `experience` 不适用 | 只返回 `base`；不追加占位选项 |
| 整个事件池无可用事件 | 沿用 `LocalDriver` 的 `quiet-interlude` 兜底；这不是「同道求助」内容兜底 |
| 内容模块损坏/选项集合不合约 | 由内容单元测试在合入前拒绝；核心组合仍会由 `composeChoices` 拒绝空来源、空选项、重复 ID，不用伪造「听听再说」给玩家 |

无论缺哪一层，都不能生成空选项事件；原型里的 `listen` 只存在于事件池占位，不能被当成实际展示结果返回。手动与看海都经过同一解析路径，因此缺项兜底一致。

## 7. 标题防重

- 有场景时标题固定为：`同道求助 · ${npc.name} · ${scene.label}`。无场景或 `label` 缺失时保持旧标题，不补随机后缀。
- `eventId` 永远是 `companion-request`，15 个场景不拆成新事件 ID。现有 `dynamicEventWeight`（按 `eventId` 计数）和按最近 3、2、1 条历史逐步放宽排除（比较原型 ID 或原型标题，均无候选则插入间奏）的规则不改；标题多样**不能成为绕过冷却的新事件身份**。
- 15 个 `label` 必须在标准化后唯一，避免不同键产生同一完整标题；此外标题不得与静态 `scenario.eventPool` 的任何标题相同（当前固定前缀已基本保证，用测试兜底）。
- 同一个人物同一情景在冷却结束后再次出现时标题可重复；本次不要求引入通用标题去重表或永久唯一标题。动态权重、最近近因排除和后续更多内容才是长局重复控制手段。
- `timeline.title` 只是展示字段，不承担新规则判定。当前 `p3-event-composition.test.ts` 有一条旧标题精确断言；未来接入场景后，新事件的断言应改为新格式，**旧 pending 的精确标题断言不得改**。

## 8. 可达性、人物适配与不可达动机

### 8.1 当前承载人物

`classifyCompanionGoal` 对当前人物的分类是稳定的；局内没有改变人物 `goal` 的路径：

| 人物 | 当前目标类别 | 备注 |
|---|---|---|
| 苏晚晴 `npc_su` | `cultivation` | 只有修炼求助；共享传承仅她可触发 |
| 莫老樵 `npc_mo` | `guard` | 当前唯一的守山动机承载者 |
| 柳青禾 `npc_liu` | `livelihood` | 第一个固定涌现人物 |
| 赵铁山 `npc_zhao` | `cultivation` | 固定涌现 |
| 白芷 `npc_bai` | `relationship` | 固定涌现，晚于赵铁山 |
| 沈砚 `npc_shen` | `exploration` | 固定涌现，晚于白芷 |
| `npc_gen_wanderer` | `cultivation` / `livelihood` / `exploration` / `relationship` 之一 | 组合生成；**不会生成 `guard`** |

- **可生成**不等于**在正常局内常见**。所有初始/固定涌现人物在炼气（下标 1）开始，玩家从凡人开始；`early` 包含玩家 0 和 1、`advanced` 包含 3–5，所以同一段文案不能假定玩家已经具体到某个大境界或已具备修炼经验。人物自身境界与玩家段可能不同，不能把两者混用。
- 苏晚晴的共享传承只按第 5 节的既有门槛追加；`cultivation` 基础场景不得暗示所有修士都能使用、也不得新增条件。
- 15 个通用键不按人物拆分。**多承载者键**的正文不得硬编码苏晚晴、莫老樵等名字、固定性别、年龄感、固定关系值或特定记忆；涉及人物一律用 `【姓名】` / 「对方」等，性格细节不得写成所有同动机人物共有的断言。只有单一承载者的键（当前 `guard` 只有莫老樵）可以采用该人物可接受的具体特征，但必须在验收中标注该承载者限制；新增守山承载者时应改为中性或另加人物覆盖。
- 同批内容稿还给出了按人物特质区分的口吻约定，但 15 组通用文案本身没有逐人物/逐特质的可机读分支。本设计不为这 15 组增加 trait 条件；若验收要求逐人物口吻，须另加同键人物覆盖（见上）或修订内容，不能假称当前矩阵已按特质逐人分派。
- 内容稿中若出现未结构化的身份/前因前设（例如玩家是否在宗门内、此前是否帮过某次忙），组合层没有对应门槛；应改写为不依赖该前设的通用表述，或另立结构化历史来源。不得为此临时解析 `memory` 文案或新增隐式 flag。
- 如果后续确实需要人物专属口吻，建议在**相同共享键**上增加可选的 `characterIds` 覆盖，优先级为“人物专属 > 通用 > 代码兜底”，且目标人物的当前分类必须等于模块动机；这种覆盖不属于本批 15 组，不得为不可能的组合造内容。

### 8.2 不可达与低可达动机（实测边界）

在基线 `508d006` 的本地看海（默认月推进）、种子 1–24、每局最多 150 回合样本中，实际只触发：

- `cultivation`（苏晚晴）、`guard`（莫老樵）、`livelihood`（柳青禾）三个动机，合计 **62** 次，3 种旧标题；
- 已观察的 9 个键是上述三个动机 × `early/foundation/advanced`；`relationship` 与 `exploration` 在该样本中为 0 次。
- 扩大到 300 个自动看海种子后 `exploration` 仍未见，`relationship` 只出现极少的 advanced 请求。自动年度突破会让玩家较早到化神并结束；固定涌现人物按 柳青禾→赵铁山→白芷→沈砚 顺序进入，人物未入场自然不会有其动机事件。这是内容可达性问题，不是这 15 个场景键本身的文案问题；除非另改入队/自动突破规则，不应在自动长局验收里强求全 15 键自然出现。
- 手动年推进已在三个境界段分别观察到探索与寻亲，见下表。当时验证的是求助与选键条件，基线尚未接入[修订文案](content-authoring/COMPANION_SCENES.md)。

统计口径：在该基线上用 `LocalDriver` + `applyAutoTurn` 做本地看海，种子从 1 起、每局最多 150 回合并采用开局默认月推进；从每回合结果的 `effect.npcEffects` 取参与者 ID，再用当时的 `classifyCompanionGoal` 与 `player.realmIndex` 归类。上述为本次只读统计，未改运行代码。

#### 手动复测路线

在 508d006 的 GameSession 使用本地手动模式，开局只指定 seed、相同的 rngState 和 year 时间单位。每次选择待选列表第一项。选择结算并生成下一条待选后，若游戏仍在进行、灵力至少 30 且低于目标境界，调用一次突破。失败也等下次选择后再试。以下回合从 1 开始计数，按生成待选时的境界归类，突破不重抽已生成的待选。

| 目标境界 | 种子 | 沈砚探路 join-trip | 白芷寻亲 help-inquire |
|---|---|---|---|
| 凡人（不突破） | 3 | 第 33 回合 | 第 56 回合 |
| 筑基 | 2 | 第 71 回合 | 第 55 回合 |
| 金丹 | 1 | — | 第 24 回合 |
| 金丹 | 3 | 第 59 回合 | — |

表中列出一组可复现样例，空格不代表不可达。两次复跑均观察到玩家记忆分别记录结伴探路和应下打听亲人的托付。没有注入人物、修改属性或指定事件。年推进手动与月推进看海的时间单位和策略不同，不能据此比较触发率。

因此：

- **技术覆盖**：15 键都要有内容、单元构造状态都能解析、展示合法。
- **自动自然覆盖**：按现有看海基线，只需保证已出现的 9 个键（合计 62 次事件）切到新标题且不回归；新增的 `exploration`/`relationship` 六个键接入后按上表复验实际展示，自动未出现不判为内容缺陷。
- **不可达边界**：按现有内置模板，莫老樵死亡后该局没有新的守山模板。分类函数将空白或未识别目标也归为 `guard`，因此通用正文不可假定固定外貌或身份；组合散修永远不会 `guard`。若内容计划把 `guard` 做成可由多个人物承担的通用大类，那需要先改人物生成，而不是在 15 个键里假装可达。

## 9. 旧 pending、旧卡与 API 边界

### 9.1 旧 pending 冻结（最高优先级兼容）

- `LocalDriver.presentTurn` 在 `state.pending` 存在时原样返回（`local-driver.ts:77`）；`pending` 已保存标题、正文和选项。读档、刷新、看海恢复都不能重新查内容模块或重新组合。
- 标题、正文、选项文案、选中 ID 和效果都按存档里的冻结值结算；当前规则变化不能让旧待选添加/删除选项。旧 3 选项请求即使当前满足共享传承门槛，也不能新增 `use-shared-inheritance`；反过来，旧待选已含该选项但当前灵力不足，也必须能按 ID 结算。已故参与者的旧待选应单独构造回归，区分冻结选择与已故人物的效果处理。
- 本设计不要求给 `TurnPresentation` 加 `sceneKey` 等必填字段；旧档没有这些字段仍要可读。若未来确需内部元数据，只能作为可选、非展示、非结算依据的字段，不能改变冻结语义。
- 世界状态版本、存档协议不变；角色、事件标题、选择 ID 的不变量保证旧档按原 ID 查询。
- 现有固定种子/旧组合 pending 回归（`src/pending-composition-regression.test.ts` 及 `src/p3-event-composition.test.ts` 的旧 pending 部分）必须继续保持通过。

### 9.2 旧世界卡与旧开局快照

- `buildDynamicEvents` / `resolveDynamicEvent` 是代码侧钩子，**不进入世界卡 JSON、开局快照或存档**（`types.ts:294-308`）。不改 `WorldModule`/世界卡 schema 或 `schemaVersion`，自定义世界卡不会突然获得 15 个同道场景。
- 自定义世界卡仍按其静态事件池和自身代码上下文运行；`canPresentEvent`、`canAcceptApiEffect` 不新增内容模块字段。
- 对内置世界的旧开局：`restoreBuiltinScenario` 会用快照覆盖 `eventPool` 等静态内容，但保留当前场景代码的 `buildDynamicEvents`/`resolveDynamicEvent` 钩子（`world-module.ts:514-534`）。所以旧局**没有 pending 的未来回合**可能使用新版代码侧场景文案；旧 pending 和已写历史不变。这是当前架构既有行为，不在本设计偷偷扩大为“整局内容冻结”。如果产品要求连未来回合内容也冻结，必须另设内容版本/存档设计并做迁移评审，不能在本任务夹带。

### 9.3 API 模式

- 正常 API 成功路径在 `ApiDriver.presentTurn`/`presentAutoTurn` 使用 API 原创或匹配静态 `scenario.eventPool` 的事件，**不调用动态 `buildDynamicEvents`/`resolveDynamicEvent`**。15 个新场景不会凭空出现在正常 API 内容里。
- API 失败回退到 `LocalDriver` 时，本地组合照常生效；因此同一局 API/回退可能交替看到 API 文本和本地新场景，这是现有降级语义。
- 不把 15 个场景注入 API 提示词、不把动态事件注册成静态事件、不新增 API 可返回的选项/效果。当前 `companion-request` 是动态原型，不是 API 静态匹配事件。
- 现有 `canAcceptApiEffect` 守卫必须保持；本批 15 个场景不引入新选项、flag 或效果，所以不新增守卫条目。未来若历史来源新增本地专属 ID/效果，必须同步扩展守卫并补 API 手动/看海测试；不能让 API 原创内容借用新本地效果。
- 新标题/正文进入 `timeline` 后，会按既有规则出现在后续 API 提示词的历史摘要、世界书关键词扫描等路径中；这是本地事件作为历史的既有行为，不是把场景模块暴露给 API。世界书命中不得被误当作规则依据。

## 10. 手动、看海与确定性

- 手动 `presentTurn` 和看海 `presentAutoTurn` 先在同一个 `resolveDynamicEvent` 里生成同一份 `TurnPresentation`；看海随后才按 `choices` 长度取统一随机下标。展示场景、标题后缀、选项文案必须对两者一致。
- **本批不加选项、不删选项、不重排，也不改变 `effect`**；因此看海的选择下标、结算、随机数消耗和后续事件选择与基线 `508d006` 一致（只有标题和展示文案不同）。现有共享传承 `experience` 的门槛/顺序也不变。
- 组合不得额外调用 `nextRandom`，不得用时间、随机数、对象枚举顺序或区域设置挑内容。取参与者已有的一次随机仍由现行代码负责；场景查表、回退、占位符渲染全部是纯函数。
- 同一规则版本、内容版本、完整状态、随机状态和输入下，重复调用必须得到同一 `title`、`narration`、选项（含文案与 `effect`）和 `nextRngState`。两次调用之间不能写状态；错误内容应被内容测试拦截。
- 若未来新增历史/人物来源，它可能改变看海的选项数/概率；那属于新的规则变更，必须单独验收，不能假装是这批场景的“显示层”变化。

## 11. 最小接线示例

以下是接线示意（**本任务不实施**；沿用现有 `composeChoices`，不新增随机数，场景表是由内容侧提供的静态数据）：

```ts
function companionBand(realmIndex: number): CompanionRealmBand {
  if (realmIndex >= 3) return 'advanced';
  if (realmIndex === 2) return 'foundation';
  return 'early';
}

// resolveCompanionRequest 中：选完 npc 之后
const band = companionBand(player.realmIndex);
const scene = COMPANION_SCENES[`${category}/${band}`]; // Partial 查表
const variant = requestVariant(category);
const experienceText = COMPANION_EXPERIENCE_TEXT['use-shared-inheritance'];

// 显示字段只替换内容稿的【姓名】；【玩家】留在既有代码生成的效果记忆里
const render = (template: string) => template.replaceAll('【姓名】', () => npc.name);

const situation: EventSituation = {
  archetypeId: event.id,
  participants: [/* 沿用当前参与者快照 */],
  motive: category,
  facts: {
    flags: [...state.flags],
    year: state.year,
    playerSpirit: player.stats.spirit,
  },
};

const baseSource: ChoiceSource = {
  id: 'base',
  applies: () => true,
  choices: () => variant.choices(npc, player),
};
// experienceSource 与 isSharedInheritanceRequest 完全沿用现有实现

// 先决定规则选项（含 experience 追加），再按 ID 覆盖显示文案
const baseTexts: Readonly<Record<string, CompanionChoiceText | undefined>> = scene?.choiceText ?? {};
const choices = composeChoices(situation, [baseSource, experienceSource]).map((choice) => {
  const text = choice.id === 'use-shared-inheritance'
    ? experienceText
    : baseTexts[choice.id];
  return {
    ...choice,
    label: text?.label ? render(text.label) : choice.label,
    outcomeText: text?.outcomeText ? render(text.outcomeText) : choice.outcomeText,
    eventId: event.id,
  };
});

const baseNarration = scene?.narration?.trim()
  ? render(scene.narration)
  : variant.narration(npc, player);
const shared = isSharedInheritanceRequest(situation);
// 现有共享传承尾句原样保留；只在 shared 为真时追加
const SHARED_INHERITANCE_LEAD =
  '你忽然想起，洞府里那卷古修手书你们各抄了一份；眼前卡住的关口，正合手书里的旧注。';
const narration = shared ? `${baseNarration}${SHARED_INHERITANCE_LEAD}` : baseNarration;

const title = scene?.label?.trim()
  ? `同道求助 · ${npc.name} · ${scene.label}`
  : `同道求助 · ${npc.name}`;
```

要点是：`scene`/`experienceText` 只参与标题、正文和显示文案；`composeChoices` 的调用、来源顺序、共享传承条件和 `nextRngState` 都不变；规则选项的 ID、顺序、效果、记忆和 flag 从未经过内容层。`render` 只做 `【姓名】` 替换，不读取其他状态、不消耗随机数。

## 12. 验收计划

### 12.1 内容与规则合同（本地单元测试）

- 15 个键全部存在；`label` 标准化后唯一、无人物名/前缀；显示字段只出现 `【姓名】` 占位，`【玩家】` 不出现在显示字段，其他占位符一律拒绝。
- 对每个动机 × 每个玩家境界段，`base` 的 ID 与顺序严格等于第 5 节表；每个选项的 `effect` 与基线一致；`decline` 仍在基础选项中。
- 15 个键的 `label`/`narration`/`choiceText` 均来自精确键；相同输入两次解析完全一致，不修改输入状态，不额外消耗随机数。
- 共享传承门槛的边界：灵力 0/2/3、缺 flag、苏晚晴已故、错误动机、其他人物、`sect-member` 不替代 `shared-inheritance`；选项始终只追加、只在满足时出现，不写 flag。门控不变；其显示文案可由 `experienceText` 覆盖，但 ID、顺序、效果、记忆和 flag 不得变，缺覆盖时用现行文案。
- 组选项时只调用一次 `composeChoices`，来源声明顺序仍是 `base` → `experience`；展示覆盖在该调用之后按 ID 进行，不改变来源、选项集合或效果。
- 缺键、缺字段、`choiceText`/`experienceText` 缺项回退；未知/额外 ID 被内容校验拒绝；始终不会用占位「听听再说」返回展示。

### 12.2 手动与看海

- **手动**：用例构造与固定种子路线结合。构造状态覆盖 15 键；实际路线至少覆盖一个 `foundation` 和一个 `advanced` 的新场景，确认手动选择后标题、正文、选项和效果冻结，刷新后不重抽。
- 按 §8.2 手动路线复验寻亲和探索的六组文案，核对标题、结算、记忆和随机状态。
- **看海**：使用现有 `scripts/playtest-stats.mjs` 的本地自动路线（默认月推进），24 个固定种子 × 最多 150 回合。基线 `508d006` 为 62 次同道求助、每局平均 2.58 次、3 个旧标题；本轮内容接入不加选项，要求 `companion-request` 次数、事件 ID、选中的参与者/选项 ID、属性/记忆/随机状态不因内容层改变。
- 同一 24 局样本的合并标题数从 3 提高；按现有 24 局样本的 9 个已见键（修炼/守山/经营 × 三境界）和唯一 `label`，**新标题至少应出现 9 种**。若无新选项，`companionRequests` 仍为 62；未出现的 6 个关系/探索键不能用自动样本伪造覆盖。
- 将 `playtest-stats.mjs` 后续扩展为报告每键次数、场景回退次数、每局标题集合；统计结果和种子范围必须随交付保存，便于复核。

### 12.3 确定性、兼容与 API

- 对比基线 `508d006` 同种子/同手动选择序列：`rngState`、事件 ID、NPC 选择、选项 ID/顺序、属性和记忆结果一致；唯一允许的变化是标题和展示文案（不新增字段）。同状态重复解析 `deepEqual`。
- 旧 pending 回归：原生旧 3 选项待选、含共享传承的旧待选、旧标题、读取/选择/重复结算均不重抽、不加选项、不结算两次。
- 旧世界卡：`schemaVersion`/`contentVersion` 不变；自定义卡不会获得动态内容；旧内置快照未来回合按第 9.2 节说明单独记录。
- API：有效 API 回复仍走 API 原创或静态匹配，不获得动态场景；模拟故障回退本地时出现新场景；手动与看海各一组，现有 `canAcceptApiEffect` 行为不变。没有真实 API、真机或真实浏览器验证要求时，明确标注未验证。

## 13. 风险与待定

- **内容与人物区分**：15 个通用键覆盖多个承载者，文案若写特定性格/性别/年龄/旧事就会错配。建议第一批只用通用占位与中性措辞；人物专属正文需另开覆盖协议，不挤进这 15 个键。
- **自然可达性**：手动路线已验证六种选键条件，但默认月看海 24 个种子未观察到寻亲、探索。是否调整入队节奏需独立评估。
- **历史来源**：本批不新增历史选择。后续若要把 NPC 记忆或更多历史转成选项，必须先有稳定结构化事实和独立审查；不得在展示层解析记忆文本发奖。
- **字段取舍**：本批不新增 `EventSituation.facts`；现有 `flags`、`year`、`playerSpirit`、参与者快照和选键所需的玩家境界段已经足够。若后续内容确需 NPC 境界、天下指标或其他派生值，应另行扩充只读白名单并测试；本任务不为未使用字段扩大接口，也都不写入存档。
- **旧内置局的内容变化**：旧开局快照的未来回合会使用当前代码侧场景文案，旧 pending 保持冻结；若制作人要求旧局未来内容也冻结，需要另立内容版本设计。
- **不实施**：本设计不改变修炼数值、境界、人物生成、入队顺序、静态事件池、`NEXT.md`、产品版本、世界卡或 API 提示词。回退只需在实现前删除本设计文档分支；实现后回退以独立代码提交 revert，不涉及存档迁移。
