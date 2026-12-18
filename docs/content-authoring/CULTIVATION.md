# 《缥缈仙途》内容资料

- **世界 ID**：`cultivation`
- **基线 commit**：`1be2e2e2a93f94d7a1394a31167a5e8e31e28f79`
- **当前实现**：内置代码世界，不是世界卡编译产物；当前没有独立 `worldCard`，也没有 `worldRules` 之外的世界书。
- **源码位置**：`src/scenarios/cultivation.ts`、`src/scenarios/cultivation-events.ts`
- **当前普通事件**：40（手写）+ 1 个组合式事件原型「同道求助」；**选项**：103；**隐藏分支**：3（其中 1 个 immediate 隐藏结局）
- **事件调度**：本地驱动按时间线动态加权——未经历事件 ×1.6，同一事件按出现次数递减（1/(1+0.6n)），最近 3/6/10 回合分别 ×0.1/0.35/0.7；`sect-invite` 加入宗门后（`sect-member`）不再重复出现。

> 新增内容提案应尊重当前事件 ID、人物 ID、flag 和既有路线。此文件记录当前真实内容，不代表所有 `CONTENT_PLAN.md` 的理想机制已经实现。

## 1. 世界设定

**标题**：缥缈仙途

**简介**：从凡人散修起步，在宗门倾轧、雷劫心魔间求一线长生。

**已知场景与社会结构**：

- 青云宗：山门、外门演武场、演武峰、内门、药圃、执事与弟子体系；是修仙主要组织入口。
- 山脚坊市与青石镇：符纸、灵草、药材、灵石、流民和日常消息的交换地点。
- 后山/山道/古修洞府：灵药谷、旧石门、未开启的内室和古修传承。
- 心魔、雷劫、飞升：成长期的个人考验；自动突破与隐藏结局会影响最终人生。
- 世界没有独立世界书条目；世界观由简介、事件、人物和规则表达。不要假设存在未写出的门派列表、地图或货币系统。

## 2. 玩家与初始状态

| 字段 | 值 |
|---|---|
| ID | `player` |
| 名称 | 无名散修 |
| 初始年龄 / 寿命 | 16 / 80 |
| 初始阶段 | `凡人`（`realmIndex: 0`） |
| 四维 | 气血 80、灵力 30、悟性 50、心性 50 |
| 特质 | 勤恳、谨慎 |
| 初始记忆 | “离开山村，踏上求仙之路。” |

默认属性标签：`health`=气血、`spirit`=灵力、`comprehension`=悟性、`mindset`=心性（修仙没有覆盖属性标签，使用引擎默认值）。属性归零/阶段/寿元等仍遵循引擎固定规则。

## 3. 成长路线与规则

### 3.1 阶段

`凡人 → 炼气 → 筑基 → 金丹 → 元婴 → 化神`（`realmIndex` 0–5）。

- `autoBreakthrough: true`：看海/自动推进在跨年且满足条件时可能自动尝试突破。
- 手动突破由玩家命令触发；消耗 30 灵力，成功/失败及寿元变化由 `attemptBreakthrough`/`resolveBreakthrough` 处理。
- 当前修仙事件没有 `setStage` 选项；阶段主要来自突破系统，而不是普通事件的阶段跳跃。
- 到达最高阶段且没有隐藏结局替代时，常规结局为“飞升”文字；隐藏结局优先于常规结局。

### 3.2 当前世界规则

```text
taboo（提示性禁忌，不等于自动规则）：
- 凡人无灵根，不可御空飞行或凭空呼风唤雨。
- 未得古修传承或前辈指点，不可凭空知晓上古禁制解法。
- 气血垂危时不可强行突破大境界。
```

实际执行的 `constraints`：

| ID | 检查 | 例外 | 违规惩罚 |
|---|---|---|---|
| `mortal-flight` | 关键词：凡人御空、御剑飞行、凭空飞行、踏空而行 | `minRealm: 2` | 气血 -15；记忆“强御虚空，摔落受伤”；消息“灵气未足便强御虚空，反被罡风摔落，气血大损。” |
| `forbidden-tribulation` | 禁止 flags：`thunder-tempered`、`inheritance`；关键词：强行渡劫、硬抗天雷 | `stats.health: 25` | 气血 -25、心性 -8；记忆“重伤强渡雷劫，经脉寸断” |

注意：世界规则的 `taboo` 是文字提示；真正会拦截选项/自由行动的是 `constraints`。约束在当前实现中主要覆盖选项文本/自由行动文本，不要依赖隐藏分支自动绕过或受到完全相同检查。

### 3.3 评级风格

`rankStyle: cultivation`，结局评级使用道教仙神封号体系；隐藏分支可带 `rankBonus` 和 `secretTitle`。评级分数、阈值和称号池是引擎固定逻辑，不能仅靠内容声明改变。

## 4. 人物与关系

### 4.1 初始同行者

| ID | 姓名 | 年龄 | 目标 | 特质 | 初始好感 | 初始最近行动 |
|---|---|---:|---|---|---:|---|
| `npc_su` | 苏晚晴 | 17 | 成为青云宗内门弟子 | 好胜、重情 | 50 | 与你初识于山道。 |
| `npc_mo` | 莫老樵 | 61 | 守着山门看尽人来人往 | 豁达、健谈 | 50 | 与你初识于山道。 |

初始关系：

- 苏晚晴 → 莫老樵 `55`
- 莫老樵 → 苏晚晴 `55`

两人的初始基础属性与玩家同制式：寿命 130、阶段 `炼气`（index 1），基础属性 80/40/55/50。`苏晚晴` 出现在 `sect-invite`、`inner-demon`、`cave-return`、`rival-duel`、`sect-exam` 等文本中；当前没有事件为苏晚晴/莫老樵写 `npcEffects`，人物关系主要由年度演化推进。不要把文本中的人物关系误认为已写入的数值关系。

### 4.2 涌现 NPC 模板

每年结算后，如果当前角色数（含玩家）小于 7，有概率生成一个尚未出现的模板（当前实现概率为 20%）；最多加入以下 4 位：

| ID | 姓名 | 年龄 | 目标 | 特质 | 初始最近行动 |
|---|---|---:|---|---|---|
| `npc_liu` | 柳青禾 | 19 | 在坊市开一间自己的药铺 | 细心、倔强 | 初来乍到，在坊市打听药材行情。 |
| `npc_zhao` | 赵铁山 | 28 | 拜入青云宗外门 | 直率、好武 | 在山门外等了半日，仍未见到执事。 |
| `npc_bai` | 白芷 | 22 | 寻找失散多年的兄长 | 沉静、机敏 | 一路打听消息，在茶棚歇脚。 |
| `npc_shen` | 沈砚 | 31 | 写一部记载山川灵物的游记 | 博学、懒散 | 在旧书摊前翻看了一下午。 |

涌现人物会与其他存活 NPC 建立初始关系值 50；当前没有独立可对话/可行动 NPC 系统。

### 4.3 年度演化与组合生成（当前真实行为）

`evolveYear` 只在跨年时运行（看海自动推进/跨年手动推进；普通世界卡没有这个专属函数）：

- 已故 NPC（气血归零、`age >= lifespan` 或坐化）不再增长年龄或参与年度行动；自然寿终会将气血置 0 并写“坐化”，普通行为文本不会将其覆盖复活。玩家心性 -4（按消息提示）。
- 存活 NPC 的年度行动由 `proposeCompanionYearlyAction()` 按**目标类别 + 特质 + 好感 + 修为**计算效用权重后掷骰选择：
  - 社交：高好感赠礼（修炼/守山目标送灵丹：玩家气血 +8；经营药铺送药草：气血 +5、心性 +2；探索送灵草：灵力 +6、悟性 +2；寻亲送宽慰：气血 +3、心性 +4），低好感散播流言（玩家心性 -6）；
  - 成长：灵力 ≥40 且未到最高阶段时破境（阶段 +1、寿元 +30、重置灵力），否则吐纳（灵力 +12）；`cultivation` 目标及“勤恳/好胜”特质权重更高；
  - 践行：`livelihood` 目标经营药铺（悟性 +3、心性 +1）、`exploration` 目标进山记录（悟性 +3、灵力 +2）、`relationship` 目标打听亲人（心性 +3、悟性 +1），其余下山见闻；
  - 静养：打坐恢复少量心性；
  - 最后根据玩家与 NPC 阶段关系，好感每年缓慢漂移 1 点。
- 存活 NPC 之间的 `relationships` 会随机慢速变化（±1）；跨过 75 或 25 阈值时写入 `bond:<a>:<b>` / `rift:<a>:<b>` 并产生年度动态。当前这两个 flag 主要由演化生成，没有普通事件消费者。
- 4 位固定涌现 NPC 全部出现后，有小概率生成 1 名组合式游历散修（`npc_gen_wanderer`，由 `WANDERER_ARCHETYPE` 组合出身/性格/目标，代码侧内容，非世界卡 JSON）。

### 4.4 人物存活参与门槛（代码侧）

`cultivationScenario.canPresentEvent` 要求以下事件的参与 NPC 存活且未坐化，否则本地手动/看海与模拟 API 均不触发：

| 事件 ID | 必须存活的 NPC |
|---|---|
| `old-friend` / `old-friend-letter` | `npc_mo`（莫老樵） |
| `rival-duel` / `cave-return` / `sect-exam` / `inheritance-study` / `su-sparring-note` | `npc_su`（苏晚晴） |

注意：`inner-demon` 是回忆片段；`sect-invite` 使用 `excludedFlag: sect-member`（加入宗门后不再出现，拒绝后可再遇到），避免身份转换被重复触发；已呈现给玩家的 `pending` 回合仍可正常结算。世界卡 JSON **不支持**该门槛字段。

**创作限制**：要写“苏晚晴后来提供线索”，不能直接写 `requiredRelationship`/`requiresNpcFlag` 等不存在的字段；当前可用的是 `shared-inheritance`、`sect-member` 等 flag、阶段、属性或 NPC 好感/记忆经年度演化的间接结果。若需要直接读取 `relationships`/NPC 阶段，应记录为引擎需求而不是伪字段。

## 5. 全部已有事件

说明：`场景` 和 `outcome` 为当前源码原文摘录；`once` 事件一旦进入 timeline 就不会再被候选池选中。未标 `once` 的事件可以重复，但本地驱动会优先避开最近 3 条同 ID/同标题事件，池不足时会放宽。

### `herb-valley` — 灵药谷奇遇

- 触发：`weight: 3`；无阶段/标记/once 条件。
- 场景：后山雾后，岩缝里的紫灵芝旁有一头黑鳞妖兽。
- `sneak`（屏住呼吸，摸到岩缝边采下灵芝）— 灵力 +15、气血 -5；记忆“灵药谷采得紫灵芝”。结果：滚进草窠，掌心被碎石划开。
- `fight`（握紧短剑，正面斩下这头妖兽）— 灵力 +10、气血 -20、心性 +8。结果：肩头受伤，逼退妖兽。
- `leave`（记下位置，悄悄退回山道）— 心性 +2。结果：风里药香淡去，难以判断是庆幸还是遗憾。

### `sect-invite` — 宗门招新

- 触发：`weight: 2`；无阶段/标记/once 条件。
- 场景：青云宗山门外，执事递来符诏，注意到苏晚晴。
- `join`（接过符诏，在玉册上留下名字）— 灵力 +12、心性 +5、寿元 +5、写入 `sect-member`、社会 `stability +2`。结果：进入宗门，次日卯时外门演武场。
- `refuse`（把符诏还回去，拱手道谢）— 悟性 +6。结果：没有宗门庇护，独自走下山。

### `inner-demon` — 心魔滋生

- 触发：`weight: 2`；`minRealm: 1`；无 once。
- 场景：闭关时杂念翻涌，想起山村和苏晚晴。
- `meditate`（立刻收功，默诵清心咒镇住灵台）— 心性 +12、悟性 +5、灵力 -5。结果：杂念沉下，看见自己急功近利。
- `force`（咬牙把那点杂念压进丹田，继续冲关）— 气血 -25、灵力 +10、心性 -8。结果：经脉刺痛，杂念躲到更深处。（这是源码中合法的 -25 反噬效果。）

### `ancient-cave` — 古修洞府

- 触发：`weight: 1`；`minRealm: 2`；无 once。
- 场景：山雨后露出老石门，石后有极慢的呼吸。
- `explore`（以灵力探入纹路，试着解开禁制）— 灵力 +20、悟性 +10、气血 -5；记忆“古修洞府觅得丹方”。结果：洞府开启，石壁有丹方；**不写入入口 flag**。
- `seal`（搬来石块把洞口重新封好，记住位置）— 写入 `cave-secret`、心性 +5。结果：在歪脖子树上刻记号，等待未来重访。

### `cave-return` — 重返洞府

- 触发：`weight: 3`；`minRealm: 2`；`requiredFlag: cave-secret`；`once: true`。
- 场景：按暗记找回洞府，内室门虚掩，有微光。
- `open`（推开内室的门，独自接下这份机缘）— 悟性 +15、灵力 +15、写入 `inheritance`；记忆“获得古修传承”。结果：见到遗蜕与手书，独自承下法诀。
- `share`（下山请苏晚晴同来，一起打开内室）— 悟性 +8、写入 `shared-inheritance`。结果：苏晚晴感叹机缘该归你，并肩站在遗蜕前。`shared-inheritance` 当前没有后续消费者，见 backlog。

### `inheritance-study` — 青灯拆篇

- 触发：`weight: 3`；`minRealm: 2`；`requiredFlag: shared-inheritance`；`once: true`；**代码侧运行时门槛 `canPresentEvent`：`npc_su` 必须存活且未坐化**。
- 场景：两人各抄回一份手书，在灯下对行气路数；苏晚晴提到内门考核在即，想真正弄懂这篇古修传承。
- `cross-check`（逐句互校，把残卷拆成可各自验证的注疏）— 悟性 +8、灵力 +6、心性 +3、写入 `inheritance-studied`、记忆；苏晚晴好感 +4，写入 NPC 记忆“与你在青灯下互校古修残篇，约定各自验证后再对答案。”、最近行动“在灯下校读古修注疏。”
- `split-work`（按各自所长分篇研读，定期交换心得）— 悟性 +5、灵力 +10、写入 `inheritance-studied`、记忆；苏晚晴好感 +2，写入 NPC 记忆“与你约定古修残篇分篇研读、按期交换心得。”、最近行动“整理分篇研读的目录。”
- `keep-core`（把最晦涩的总纲留在自己手里，只给她看浅层注文）— 灵力 +12、心性 -2、记忆；**不写入** `inheritance-studied`；苏晚晴好感 -3，写入 NPC 记忆“你把古修总纲留给自己，只给她看了浅层注文。”、最近行动“独自揣摩残篇注文。”

### `world-event` — 天地异象

- 触发：`weight: 1`；无阶段/标记/once 条件。
- 场景：夜里东边天穹泛紫，远处钟声，家禽虫鸣俱静。
- `listen`（收拾行装，循着紫气的方向往东去）— 悟性 +12、灵力 +8、社会 `prosperity +3`。结果：在路边听清道理，坐到天亮。
- `cultivate`（关好门窗，借着这股异象静坐悟道）— 灵力 +14、心性 +3。结果：灵气更活。
- `fly`（祭起飞剑，踏空向东方追去）— 灵力 +12、气血 +2；记忆“初次御剑飞行”。结果：脚下发轻，被风压得后仰；注意文本/规则可能触发 `mortal-flight` 世界约束，当前结果并不等同于“无要求飞行”。

### `old-friend` — 故人来访

- 触发：`weight: 2`；无阶段/标记/once 条件。
- 场景：莫老樵提旧酒壶坐在门槛上，说山下桃花开得早。
- `drink`（接过酒壶，挨着他坐下听他讲古）— 心性 +6、悟性 +4；记忆“听莫老樵讲古”。结果：听他讲剑修与雷劈老松，心里绷紧的东西松开。
- `decline`（推说还要练功，起身回屋）— 灵力 +6、心性 -3。结果：莫老樵收回酒壶，提醒“弦绷得太紧，迟早会断”。

### `rival-duel` — 同门论剑

- 触发：`weight: 2`；`minRealm: 1`；`requiredFlag: sect-member`；无 once。
- 场景：演武场，苏晚晴在十步外持剑相邀。
- `accept`（拔剑上前，全力应下这一战）— 气血 -8、心性 +6、悟性 +4。结果：两人打到剑锋停在对肩前半寸，她笑意明显。
- `yield`（接下三招后，收剑含笑认输）— 心性 +4。结果：周围议论，苏晚晴嘴角翘起。

### `tribulation` — 雷劫将至

- 触发：`weight: 3`；`minRealm: 3`；`requiredFlag: inheritance`；`once: true`。
- 场景：劫云压山，灵力冲撞经脉，第一道紫电将落。
- `face`（咬紧牙关，引天雷入体淬炼道基）— 气血 -15、灵力 +20、心性 +8、写入 `thunder-tempered`、社会 `stability +3`。结果：雷火淬体，仍站立。
- `array`（抛出阵旗布下避雷阵，将雷火分流）— 气血 -5、灵力 -8、心性 +3。结果：阵旗焦黑、灵石碎裂，雷云散尽。
- `thunder-tempered` 之后会被 `forbidden-tribulation` 世界规则读取；当前没有普通事件要求它作为后续入口。

### `market-day` — 坊市晨雾

- 触发：`weight: 3`；无阶段/标记/once 条件。
- 场景：山脚坊市，符纸、药草、铁锈、蒸笼白气，腰间的空储物袋被老人看到。
- `buy`（花几块灵石买一张火符防身）— 灵力 +3、心性 +2；记忆“坊市购得一张火符”。结果：老者把一张火符递给你（**这是文本叙事，不是物品栏/道具效果**）。
- `browse`（不急着买，沿着摊位慢慢看）— 悟性 +4。结果：听来远山消息。
- `leave`（闻不惯这股味道，转身离开）— 心性 +1。

### `mountain-rain` — 山雨夜话

- 触发：`weight: 2`；无阶段/标记/once 条件。
- 场景：雨夜屋顶漏水，油灯下翻半卷残破功法。
- `read`（借着灯火，把残卷上的字再读一遍）— 悟性 +5、灵力 +2。结果：拗口法诀忽然通了。
- `sleep`（吹灭油灯，听雨睡去）— 气血 +5、心性 +2。
- `repair`（找些茅草，冒雨补一补漏雨的屋顶）— 气血 +2、心性 +3；记忆“雨夜修补屋顶”。

### `sect-duty` — 外门当值

- 触发：`weight: 2`；`minRealm: 1`；`requiredFlag: sect-member`；无 once。
- 场景：外门执事交付药圃名册，一个面生弟子正把东西往袖子里缩。
- `report`（照规矩记下他的名字，报给执事）— 心性 +3、写入 `sect-strict`。结果：弟子被罚挑水一个月。
- `let-go`（装作没看见，只清点剩下的药苗）— 心性 +2、悟性 +1、写入 `sect-kind`。结果：弟子在拐角处点头跑远。
- `inspect`（先问他为什么偷药苗）— 悟性 +3、写入 `heard-poor-disciple`。结果：弟子说母亲病重，想拿药回去熬。
- 三个标记当前都没有已接续的后续事件（与 C0 审计一致；可作为人物因果链 backlog）。

### `sect-exam` — 宗门大比

- 触发：`weight: 1`；`minRealm: 2`；`requiredFlag: sect-member`；`once: true`。
- 场景：青云宗三年一次大比，十二座擂台，苏晚晴在看台。
- `fight`（登台应战，一场一场打上去）— 气血 -10、悟性 +5、心性 +5、写入 `sect-tournament`。结果：打了一整日，台下开始记住你的名字。
- `watch`（只在一旁观战，记下各人的路数）— 悟性 +6。结果：夜里重演招式，明白自己缺什么。
- `sect-tournament` 当前没有后续消费者。

### `refugees` — 流民入城

- 触发：`weight: 2`；无阶段/标记/once 条件。
- 场景：青石镇多出生面孔，粮铺排队，镇民关门议论。
- `help`（取出自己的存粮，在镇口支一口粥棚）— 气血 -3、心性 +3、社会 `prosperity +3, stability +2`；记忆“镇口施粥”。
- `call`（去请镇上的里正出面安置流民）— 悟性 +2、社会 `stability +3, prosperity +1`。
- `leave`（不愿卷进麻烦，绕路离开青石镇）— 心性 -1。

### `night-sword` — 夜半剑鸣

- 触发：`weight: 1`；`minRealm: 1`；无 once。
- 场景：半夜剑鸣，屋内无风，油灯不晃，像有东西在黑暗里看着你。
- `listen`（什么也不做，闭上眼去听那声剑鸣）— 悟性 +4、心性 +2。
- `draw`（伸手握住剑柄，起身查看）— 气血 +2、悟性 +2、心性 +1；记忆“夜半闻剑鸣”。

## 5.1 后续扩充事件（本轮新增 24 个）

以下事件按内容方向分组，全部使用现有字段（`weight`/`minRealm`/`requiredFlag`/`requirement`/`once`），未伪造货币、物品、地图或组织系统。

### 凡人与初入

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `mortal-labor` | 帮工换米 | w3 | `work` 气血-4 心性+4 记忆；`ask-else` 悟性+3 |
| `roadside-tomb` | 路旁孤坟 | w1 | `offer` 心性+4 记忆；`pass` 心性+1 |
| `beggar-alms` | 遇乞者 | w2 | `share` 气血-2 心性+5 记忆；`teach-water` 心性+3 悟性+1；`ignore` 心性-1 |
| `broken-umbrella` | 破伞共渡 | w2 | `share-umbrella` 心性+3 悟性+1 记忆；`wait-alone` 心性+2 |

### 修炼与悟道

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `bottleneck` | 瓶颈困顿 | w3，minRealm1 | `push` 气血-8 灵力+4 心性-2；`slow-down` 心性+5 悟性+3；`ask-friend` 心性+3 悟性+2 记忆 |
| `night-cold-pond` | 寒潭洗髓 | w1，minRealm1，once | `dive` 气血-12 灵力+18 心性+6 记忆；`step-back` 心性+3 |
| `dream-wander` | 梦入旧山 | w1，minRealm1 | `write-home` 心性+5 记忆；`meditate-dream` 心性+3 悟性+3 |
| `sword-rust` | 磨洗旧剑 | w1 | `polish` 悟性+3 心性+2 记忆；`sheath` 心性+3 |

### 散修、游历与坊市

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `caravan-escort` | 护送商队 | w2 | `escort` 气血-5 灵力+6 心性+2 记忆；`decline-escort` 心性+1 |
| `wolf-trail` | 山狼踪迹 | w2 | `track-wolf` 气血-8 灵力+6 心性+3 记忆；`warn-village` 心性+2 悟性+2、社会 秩序+1；`detour` 心性+1 |
| `ferry-crossing` | 渡口风波 | w2 | `row-her` 气血-4 心性+5 记忆；`wait-tide` 心性+2 |
| `traveler-news` | 行脚商消息 | w2 | `listen-close` 悟性+4、社会 秩序-1；`buy-tea` 悟性+3 心性+1 记忆 |

### 宗门日常（均需 `sect-member`）

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `sect-meal` | 伙房闲话 | w2，minRealm1 | `join-talk` 心性+3 悟性+2 记忆；`quiet-meal` 悟性+3 |
| `sect-night-watch` | 值夜巡逻 | w2，minRealm1 | `check` 气血-2 心性+3 悟性+2 记忆；`drowse` 心性-1 悟性+1 |
| `sect-library` | 藏经阁抄书 | w2，minRealm2 | `copy-carefully` 悟性+5 心性+2 记忆；`peek-forbidden` 心性-2 悟性+3 |
| `sect-rival-taunt` | 同门挑衅 | w1，minRealm1 | `fight-back` 气血-6 心性+4 悟性+2 记忆；`laugh-off` 心性+2 悟性+1 |
| `sect-elder-advice` | 执事点拨 | w1，minRealm1 | `ask-humbly` 悟性+5 心性+2 记忆；`own-way` 灵力+3 心性-1 |

### 人际往来（代码侧存活门槛）

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `old-friend-letter` | 故人书信 | w1，minRealm1，莫老樵存活 | `reply` 心性+3；莫老樵好感+3/记忆/最近行动；`keep-quiet` 心性+2 灵力+2 |
| `su-sparring-note` | 晚晴约战帖 | w1，minRealm2 + `sect-member` + `sect-tournament`，苏晚晴存活 | `accept-spar` 气血-5 悟性+5 心性+2；苏晚晴好感+4/记忆/最近行动；`decline-spar` 心性+1；苏晚晴好感-2/记忆 |

### 探索机缘

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `beast-cub` | 受伤幼兽 | w1，minRealm1 | `release` 心性+5 记忆；`bandage` 灵力-3 心性+4 悟性+1 记忆；`hunt` 灵力+5 悟性+2 心性-3 记忆 |
| `spirit-vein` | 灵脉泉眼 | w1，minRealm1，once | `draw` 灵力+20 悟性+5 气血-4 记忆；`share` 灵力+6 心性+4 记忆 |
| `hermit-hut` | 山中隐者 | w1，minRealm2，once | `ask-dao` 悟性+8 心性+6 记忆；`ask-sword` 气血-6 悟性+6 心性+3 记忆 |

### 局势与岁月

| ID | 标题 | 触发 | 选项与主要效果 |
|---|---|---|---|
| `bandit-raid` | 劫修掠道 | w1，minRealm1 | `intervene` 气血-8 心性+5 灵力+3、社会 秩序+2 记忆；`report-fast` 气血-3 心性+3 悟性+2、社会 秩序+1；`bypass` 心性-2 |
| `aging-mortal` | 岁月感怀 | w1，`requirement: minAge 40` | `accept-age` 心性+6 悟性+2 记忆；`fight-age` 灵力+8 气血-6 心性+2 |

### 组合式事件原型（代码侧，不属于世界卡 JSON）

| 原型 ID | 标题 | 触发 | 说明 |
|---|---|---|---|
| `companion-request` | 同道求助 · {参与者名} | w2.5；存在存活且有目标的同行者（含守山类）时进入事件池；参与者已故或不可参与时不出现 | 按好感加权确定性抽取参与者，按目标类别生成动机/选项/后果：修炼→讨教心得（倾囊/点到为止/婉拒）；探索→结伴探路（同行/先行/婉拒）；寻亲→打听消息（应下/婉拒）；经营→守铺一日（帮忙/婉拒）；守山→门槛闲话（坐下/推辞）。苏晚晴存活且被选中、动机为修炼、已有 `shared-inheritance`、灵力至少 3 时，追加 `use-shared-inheritance`，灵力 −3、悟性 +3、心性 +1、好感 +3，记录双方记忆，不消耗青灯拆篇机会。由代码组合，纯世界卡不能声明此钩子。婉拒写入 NPC 记忆与好感变化，但不阻止其年度目标行动。`timeline[].eventId` 记录原型 ID，`title` 记录具体情境；实例化结果进 `pending`，读档不重抽 |

## 6. 隐藏分支与隐藏结局

| ID | 标题 | 条件 | 奖励/性质 |
|---|---|---|---|
| `sword-heart` | 剑心通明 | `requiredFlags: [sect-member]`；`minRealm: 1`；`stats: {mindset: 65, comprehension: 55}` | 悟性 +8、心性 +5、写入 `sword-heart`、记忆“悟出剑心通明”；`rankBonus: 45`；`secretTitle: 剑心通明的问道者`；不是 immediate |
| `reincarnate` | 轮回逆命 | `dead: true`；`stats: {mindset: 55}` | 心性 +10、写入 `reincarnated`、记忆“轮回未饮孟婆汤”；`ending: immediate`；`rankBonus: 80`；`secretTitle: 逆命轮回者` |
| `ascend` | 白日飞升 | `minRealm: 5`；`stats: {spirit: 60, mindset: 60}` | 写入 `ascended`；`rankBonus: 60`；`secretTitle: 白日飞升的谪仙人`；不是 immediate；最高阶段常规结局也会触发飞升文字 |

特别说明：

- `sword-heart` 是隐藏机缘，不是立即结局。
- `reincarnate` 是 immediate 隐藏结局，死亡条件可优先于普通陨落。
- `ascend` 依赖最高阶段与属性；它是隐藏分支奖励并影响评分，不是普通选项。
- 隐藏分支写入的 `secret:<id>` 由引擎内部管理，内容作者不要手动复用。

## 7. 剧情关联与当前缺口

### 7.1 已建立的路线

1. **宗门线**：`sect-invite:join` → `sect-member` → `rival-duel` / `sect-duty` / `sect-exam`；满足条件时触发 `sword-heart`。
2. **洞府线**：`ancient-cave:seal` → `cave-secret` → `cave-return`（once）→ `open`/`share`。
   - `open` → `inheritance` → `tribulation`（once）→ `face`/`array`。
   - `share` → `shared-inheritance` → `inheritance-study`（once；需苏晚晴存活）→ `cross-check`/`split-work`（写入 `inheritance-studied`）或 `keep-core`（降低好感、写入 NPC 记忆）。
3. **重复日常/独立事件**：`herb-valley`、`inner-demon`、`world-event`、`old-friend`、`market-day`、`mountain-rain`、`sect-duty`、`refugees`、`night-sword`；其中只有部分有阶段/宗门条件。
4. **结局线**：死亡/寿终/最高阶段等引擎结局；`reincarnate`、`ascend` 隐藏分支影响结局/评分；`sword-heart` 是隐藏机缘。

### 7.2 flag 来源与消费者（当前源码）

| flag | 来源 | 当前消费者/备注 |
|---|---|---|
| `sect-member` | `sect-invite:join` | `rival-duel`、`sect-duty`、`sect-exam`、`sword-heart` 条件 |
| `cave-secret` | `ancient-cave:seal` | `cave-return` 条件 |
| `inheritance` | `cave-return:open` | `tribulation` 条件；`forbidden-tribulation` 禁止标记 |
| `shared-inheritance` | `cave-return:share` | `inheritance-study` 条件 |
| `inheritance-studied` | `inheritance-study:cross-check` / `split-work` | **当前无消费者**（供“外门风声/分道或同契”等 C2 后续草案读取的链记录） |
| `thunder-tempered` | `tribulation:face` | `forbidden-tribulation` 禁止标记；无正向后续 |
| `sect-strict` | `sect-duty:report` | **当前无消费者** |
| `sect-kind` | `sect-duty:let-go` | **当前无消费者** |
| `heard-poor-disciple` | `sect-duty:inspect` | **当前无消费者** |
| `sect-tournament` | `sect-exam:fight` | `su-sparring-note` 的 `requirement` |
| `sword-heart` | 隐藏分支 `sword-heart` | 记录/隐藏分支标记，当前无事件消费者 |
| `reincarnated` | 隐藏分支 `reincarnate` | 结局记录标记 |
| `ascended` | 隐藏分支 `ascend` | 结局/飞升记录标记 |

年度演化还会生成 `bond:<a>:<b>`、`rift:<a>:<b>`（NPC 关系阈值事件），当前不是事件卡字段；不要把它们当作作者自由写入的通用剧情变量。

### 7.3 当前内容缺口（详见 CONTENT_BACKLOG）

- `shared-inheritance` 已有后续 `inheritance-study`（青灯拆篇）；外部草案中的“外门风声”需先定义真实信息传播来源，“分道或同契”需评估关系/契约模型，尚未实现。
- `sect-strict`、`sect-kind`、`heard-poor-disciple` 只有即时记录，没有后续分支（`sect-tournament` 已被 `su-sparring-note` 消费）。
- 洞府/雷劫线对选择敏感：`ancient-cave:explore` 与 `seal` 是不同入口，`cave-return` 的 `once` 以及 `tribulation` 的 `once` 使关键路线容易错过；内容提示/替代表达需要设计。
- 16 个事件中大量是独立重复事件；`inheritance-study` 已加入事件级 NPC 互动，其余人物关系仍主要靠年度演化。
- 代码侧 `Scenario.canPresentEvent` 可检查指定 NPC 存活（如 `npc_su`），但**世界卡 JSON 不支持该字段**；外部作者不能在世界卡里声明 NPC 存活/好感条件。
- 当前没有物品栏/独立资源；文本中提到的符纸、灵石、丹药、储物袋不能假设有资源字段。例如 `market-day:buy` 只写属性和记忆；作者不能添加“物品获得”而不通过新引擎能力批准。
- 当前没有显式宗门身份/职位等独立实体；`sect-member` 是 flag，不是结构化身份。
