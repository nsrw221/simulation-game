# P3.1-A 属性与成长规则依赖审计

- 日期：2026-12-17
- 仓库：`/root/workspace/模拟游戏`
- 审计基线：`e5a74e824268e78e38cc74fdd6452023a3858554`
范围：只读代码审计；未执行 P3.1-B 或后续阶段；未修改 `src/`、测试、依赖、构建配置、世界卡协议、存档结构、数值或奖励机制。唯一新增文件为本报告。

## A. 基线信息

### A.1 步骤一命令结果

```text
$ git status --short
（无输出，工作区干净）

$ git log -5 --oneline
e5a74e8 docs: add P1/P2 development changelog and release notes
0086d19 feat: complete P2 world cards and content registry
b4b88f3 feat: complete P1 cross-run reward and save safety
9fb9a4e docs: complete P0 baseline audit
1d0aa73 feat: selectable time units and emergent companion relationships

$ git rev-parse HEAD
e5a74e824268e78e38cc74fdd6452023a3858554
```

`npm test` 退出码 `0`：

```text
ℹ tests 122
ℹ suites 0
ℹ pass 122
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2035.556249
```

`npm run build` 退出码 `0`：

```text
> tsc && vite build

vite v8.4.4 building client environment for production...
transforming...
✓ 34 modules transformed.
rendering chunks...
computing gzip size...
dist-web/index.html                   0.43 kB │ gzip:  0.32 kB
dist-web/assets/index-CgKRBpvx.css   12.22 kB │ gzip:  3.31 kB
dist-web/assets/index-ltB3xphY.js   179.59 kB │ gzip:  64.58 kB
✓ built in 195ms
npm_build_exit=0
```

### A.2 文档基线

依次阅读了 `README.md`、`docs/ARCHITECTURE.md`、`docs/DEVELOPMENT_PLAN.md`、`docs/AUDIT_REPORT.md`、`docs/CHANGELOG.md`。本次审计明确的既有约束：

- P1：存档读取区分 `ok` / `empty` / `corrupted`；写入失败必须回报；`runId`、`pendingRewards[]`、`claimedRunIds[]`、先 meta 后单局存档顺序不能回退。
- P2：`WorldModule` 有 `schemaVersion`（当前 2）与 `contentVersion`；世界卡是纯 JSON；坏卡不能污染注册表；自定义世界使用版本信封存储；新局保存 `WorldSnapshot`；旧卡/旧档需要兼容。
- P2 仅引入了固定四维上的标签、`setStage`、`allowBreakthrough` 和静态 NPC；`WorldState` 仍使用 `Stats`、`realmIndex`。
- P3 计划要求：规则适配器、成长等级与社会权力拆分、NPC 演化、时间推进口径统一；本次只审计这些依赖，不实现迁移。

## B. 属性依赖表

### B.1 类型、协议与默认属性定义

| 字段/标识符 | 文件:行号 | 函数/类型 | 用途 | 耦合类型 | 修仙专属语义 | 协议/存档影响 | 已有测试 |
|---|---|---|---|---|---|---|---|
| `Stats`、`StatKey` | `src/core/types.ts:102-114` | `Stats`、`StatKey` 类型 | 角色四维的固定类型契约；注释直接写“气血/灵力/悟性/心性” | 类型定义，直接约束所有读写 | 是 | 单局存档、效果、条件、行动判定、世界卡 initialStats | `architecture.test.ts` 缺属性拒绝；`p2-world-card.test.ts` 校验固定键 |
| `ActionCheck.stat`、`ChoiceRequirement.stats`、`ChoiceEffect.stats`、`Character.stats` | `src/core/types.ts:36,66,129,144` | 类型定义 | 判定记录、条件、效果、角色状态都只能是四个固定键 | 类型定义 | 是 | 单局存档、局内效果、世界卡条件/效果、pending 选择 | `free-action.test.ts`、`world-rules.test.ts`、`p2-world-card.test.ts` |
| `Scenario.attributes`、`lifespanLabel`、`allowBreakthrough`、`worldCard` | `src/core/types.ts:272-299` | `Scenario` 类型 | `attributes` 只提供展示标签/描述；`worldCard` 是编译时保留的卡片；两个开关影响流程 | 配置桥接；标签与值分离 | 部分（缺省回退修仙标签） | 世界卡编译、UI、突破判断、快照 | `p2-worlds.test.ts`、`p2-world-card.test.ts`、`p2-ui.test.ts` |
| `WorldModule.attributes`、`initialStats`、`allowBreakthrough`、`lifespanLabel` | `src/core/types.ts:343-374` | `WorldModule` 类型 | 世界卡声明的属性定义、初始四维值、是否允许突破、寿命标签 | 协议定义 | 是（`initialStats` 类型固定四键） | 世界卡、自定义世界存储、编译后的 `Scenario`、快照 | `p2-world-card.test.ts`、`p2-world-store.test.ts`、`p2-snapshot.test.ts` |
| `WorldSnapshot` | `src/core/types.ts:376-382` | `WorldSnapshot` 类型 | 冻结世界来源、schema/content 版本、可选世界卡模块 | 协议定义 | 部分（builtin 无世界卡） | 单局存档、读档解析、内置/自定义世界区分 | `p2-snapshot.test.ts`、`p2-world-card.test.ts` |
| `STAT_KEYS`、`DEFAULT_ATTRIBUTES`、`attributeLabel()`、`defaultStatsMap()` | `src/core/attributes.ts:3-32` | 属性目录/标签工具 | 固定四键数组；气血/灵力/悟性/心性默认标签；缺省属性值 80/30/50/50 | 提供标签，不提供统一读写接口 | 是 | 世界卡未声明属性时使用修仙默认；UI/API 标签来源 | `p2-worlds.test.ts`、`p2-ui.test.ts`、`p2-world-card.test.ts` |
| 属性键白名单、`validateAttributes()`、`initialStats` 校验 | `src/core/world-schema.ts:5,31-32,288-304,404-418` | 世界卡严格校验 | 属性只能是 `health/spirit/comprehension/mindset` 之一；`initialStats` 必须覆盖声明键且范围 0–100 | 校验 | 是 | 世界卡；直接影响能否导入 | `p2-world-card.test.ts`、`p2-world-store.test.ts` |

### B.2 直接读写、计算、校验与展示调用点

| 模块与行号 | 函数/类型 | 读取/写入/计算/校验/展示用途 | 固定四维直接耦合 | 修仙语义 | 涉及存档/世界卡/局外协议 | 测试覆盖 |
|---|---|---|---|---|---|---|
| `src/core/engine.ts:33-64` | `statKeys`、`changes()`、`applyEffects()` | 遍历固定四键读取差值、写回效果、生成时间线 delta | 直接读写四个键；`changes` 同时产出 `阶段` delta | 是（`changes` 的 `stage`、默认属性标签） | 单局状态、存档；事件/世界卡效果 | `index.test.ts`、`architecture.test.ts`、`free-action.test.ts`、`p2-worlds.test.ts` |
| `src/core/engine.ts:167-235` | `settleYear()`、`checkEnding()` | 应用效果后检查死亡、寿命、最高阶段、隐藏结局；调用 `evaluateEnding` | `health` 判定死亡；`realmIndex >= realms.length - 1` 判定圆满/飞升；文本固定含“陨落/寿终/飞升/圆满” | 是 | 单局存档的结局、评级；所有世界共用 | `regression.test.ts`、`ranking.test.ts`、`world-rules.test.ts`、`p2-worlds.test.ts` |
| `src/core/engine.ts:176-179,237-268` | `settleYear()`、`resolveBreakthrough()`、`attemptBreakthrough()` | 自动/手动突破读取 `spirit`、`comprehension`、`mindset`、`health`，递增 `realmIndex`、加寿命、读写阶段 | 是；只有 `attemptBreakthrough` 检查 `allowBreakthrough === false` | 是（突破消耗、寿元增长、灵力反噬） | 单局状态、存档；世界卡仅有关闭开关 | `index.test.ts`、`regression.test.ts`、`p2-worlds.test.ts` |
| `src/core/rules.ts:13-61` | `sanitizeEffect()` | API/存档共用的效果白名单，只接受四维 stats、`setStage`、`lifespan` 等 | 直接按四键过滤；范围 -20..20 | 是（四维与阶段字段） | 存档 pending 选择、API 效果 | `architecture.test.ts`、`index.test.ts`、`free-action.test.ts` |
| `src/core/world-rules.ts:14-40` | `checkRequirement()` | 事件/隐藏分支/铁律条件：`minRealm`/`maxRealm`、四维阈值、`dead` 检查 `health`、社会指标等 | 是；`dead` 用 `stats.health`；属性阈值遍历四键 | 是（“境界不足”“陨落”） | 世界卡条件、事件、隐藏分支、存档状态 | `world-rules.test.ts`、`p2-world-card.test.ts`、`p2-worlds.test.ts` |
| `src/core/world-rules.ts:77-98,114-138` | `applyRulesToChoice()`、`applyHiddenBranch()` | 铁律惩罚默认写 `health/mindset`；隐藏分支奖励遍历 stats 对象、`setStage` 写 `realmIndex` | 直接写入四维与 `realmIndex` | 是（默认惩罚、阶段字段） | 世界卡效果、隐藏分支；单局状态 | `world-rules.test.ts`、`p2-worlds.test.ts` |
| `src/core/world-module.ts:106-186` | `compileWorldModule()` | 编译世界卡：读取 `mod.initialStats`、属性、初始 `realmIndex`、静态 NPC；生成 `worldCard`/`worldSnapshot` | 是（输入 `Stats`；初始玩家/ NPC 固定 `realmIndex:0`） | 部分（卡可改标签，但字段骨架仍是四维） | 世界卡 → 运行时 Scenario；快照 | `p2-world-card.test.ts`、`p2-worlds.test.ts`、`p2-snapshot.test.ts` |
| `src/core/world-module.ts:189-214,285-348` | `buildFallbackEvents()`、`importLegacyWorldJson()` | 旧卡/SillyTavern 卡迁移为 schema v2；缺省属性、初始 stats、默认阶段、fallback 事件全部使用修仙默认 | 直接使用 `DEFAULT_STATS`、`DEFAULT_REALMS`、`defaultAttributes()`；fallback 事件写 `spirit/health/mindset` | 是 | 旧世界卡兼容、世界卡存储 | `p2-world-card.test.ts`（legacy/SillyTavern）、`p2-world-store.test.ts` |
| `src/core/world-module.ts:499-575,633-667` | `importEffect()`、`importRequirement()`、`importEvents()` | 世界卡导入时只遍历固定四维和阶段；事件/条件/效果限制到固定字段 | 是（`DEFAULT_STATS` 循环、四维条件循环、`minRealm`） | 是（校验/导入默认值） | 世界卡输入、事件池 | `p2-world-card.test.ts`、`p2-world-store.test.ts` |
| `src/core/world-module.ts:421-467` | `snapshotForScenario()`、`decodeWorldSnapshot()` | 为卡世界保存完整模块；为 builtin 只保存 ID/版本；解析前重新校验卡字段 | 是（通过世界卡校验间接约束固定四键） | 部分（builtin 默认修仙语义） | 单局存档、读档解析 | `p2-snapshot.test.ts`、`p2-world-card.test.ts` |
| `src/core/world-schema.ts:79-93,120-147,197-204,331-418` | `validateWorldCardV2()` 及辅助函数 | 严格校验四维引用、范围、阶段条件、`setStage`；属性集合限制为固定四键 | 是；属于 P2 世界卡协议入口 | 是 | 世界卡 | `p2-world-card.test.ts`、`p2-world-store.test.ts` |
| `src/core/world-store.ts:24-119` | `loadCustomWorldList()`、`saveCustomWorldList()` | 不直接读写 stats；通过 `importWorldJson` 规范化、保存和隔离坏卡；依赖检查使用世界 ID | 间接（调用固定键校验） | 否（存储层本身不判断语义） | 世界卡存储、备份恢复、损坏状态 | `p2-world-store.test.ts`、`p2-ui.test.ts` |
| `src/core/free-action.ts:21-92,139-230` | `ACTION_RULES`、`adjudicateAction()` | 行动规则表固定 `checkStat` 和成败效果；判定读取 `player.stats[rule.checkStat]`，写回四维效果 | 是；`cultivate/explore/social/fight/travel/rest/other` 规则为修仙模板 | 是（`cultivate` 行动、气血/灵力效果） | 单局状态/时间线；不直接改世界卡 | `free-action.test.ts`、`p2-worlds.test.ts`、`p2-world-card.test.ts` |
| `src/core/free-action.ts:94-112,233-352` | `parseLocalAction()`、`localActionNarration()` | 本地意图用中文关键词分类；本地叙事模板包含修炼/灵气/丹田等修仙场景 | 行动类别固定；叙事与类别绑定 | 是 | 本地驱动自由行动 | `free-action.test.ts`、`content.test.ts` |
| `src/core/api-driver.ts:35-45,102-116` | `condition()`、`context()` | 条件摘要用四维阈值；`context` 把 `scenario.realms[realmIndex]` 和完整 stats 发给模型 | 是；默认标签在无 scenario 时回退修仙标签 | 是（气血/灵力/悟性/心性阈值） | API 上下文；不直接保存 | `index.test.ts`、`free-action.test.ts` |
| `src/core/api-driver.ts:65-83,159-218` | `parseTurnPayload()`、`parseAutoPayload()`、`request()`、`interpretAction()` | 解析 API 事件/自动效果时用 `sanitizeEffect` 四维白名单；事件提示要求 `setStage`，但没有本地事件池的 `minRealm`/flag 过滤 | 是（效果白名单/提示） | 是（效果描述与默认阶段） | API 事件、自由行动意图解析 | `index.test.ts`、`free-action.test.ts` |
| `src/core/local-driver.ts:17-37,42-80` | `eventPool()`、`LocalDriver` | 按 `realmIndex >= event.minRealm` 和 `checkRequirement` 筛选本地事件；fallback `interlude` 写固定四维 | 是 | 是（本地事件模板/阶段过滤） | 本地事件池；世界卡事件 | `index.test.ts`、`npc.test.ts`、`p2-worlds.test.ts` |
| `src/core/ranking.ts:42-49,91-155` | `highestStat()`、`rankTitle()`、`evaluateEnding()` | 固定四维求平均、取最高属性；`realmScore = realmIndex * 70`；根据中文结局关键字和隐藏分支算分；修仙称号前缀用四维 | 是；固定权重 | 是（修仙称号、飞升/寿终/陨落语义） | 单局结局评级；存档 `endingRank` | `ranking.test.ts`、`p2-worlds.test.ts` |
| `src/core/talents.ts:35-43,67-104` | `TalentDef`、`TALENT_DEFS`、`effectiveTalentStats()` | 天赋定义用 `Partial<Stats>`；按固定四键计算星级加成；`TalentScope` 仅用于池筛选 | 是 | 是（大量修仙/各世界描述） | 局外仓库、携带、存档（天赋实例） | `talents.test.ts`、`p1-meta.test.ts` |
| `src/core/equipment.ts:14-41,83-85` | `EquipmentDef`、`EQUIPMENT_POOL`、`effectiveEquipmentStats()` | 装备定义和效果同样固定四维；只复制 `baseStats` | 是 | 是（部分装备描述/寿命） | 局外仓库、掉落、携带 | `talents.test.ts`、`p1-meta.test.ts` |
| `src/core/meta.ts:362-391` | `applyLoadoutToState()` | 将天赋/装备的固定四维加成写入新局，重置 `clampStat` | 是；遍历固定四键 | 间接（数据来自修仙化天赋/装备池） | 局外 meta v2 → 单局状态；跨局携带 | `talents.test.ts`、`p1-meta.test.ts`、`p2-worlds.test.ts` |
| `src/core/save.ts:35-72,176-198,216-273` | `decodeStats()`、`decodeCharacter()`、`decodeActionRecord()`、`decodeWorldState()` | 存档严格解码：四个 stats 键必须齐全；`realmIndex` 数值范围；行动判定 `check.stat` 只接受四键；快照可选解码 | 是；存档是固定四维的强约束 | 是（缺省与 default 类型） | 单局存档、旧档迁移、快照 | `architecture.test.ts`、`free-action.test.ts`、`p2-snapshot.test.ts`、`p1-*` |
| `src/core/session.ts:54-66,224-269` | `GameSession` 构造器、`submitAction()`、`breakthrough()` | 读档时按快照解析世界，缺快照按当前注册表补齐；自由行动统一调用 `adjudicateAction`；突破调用 `attemptBreakthrough` | 间接；自身不遍历四维，但路径依赖四维规则与 `realmIndex` | 是（突破调用与阶段状态） | 存档读写、世界解析、命令事务 | `free-action.test.ts`、`p1-session.test.ts`、`p2-snapshot.test.ts`、`p2-worlds.test.ts` |
| `src/core/society.ts:9-31,42-79` | `getSocialRanks()`、`getSocialStanding()`、`applySocialImpact()` | 社会层级通常来自 `scenario.realms`；当前位置取 `player.realmIndex`；倍率由阶段下标平方计算 | 不直接读写 stats；直接读写 `realmIndex` | 是（地位=境界下标，默认阶段名来自修仙） | 单局社会指标、时间线；世界卡 socialRanks 仅换名 | `society.test.ts`、`p2-worlds.test.ts` |
| `src/scenarios/cultivation.ts:5,24-43,45-109,162-238,239-279` | `CULTIVATION_REALMS`、`makeNpc()`、`evolveYear()`、`cultivationScenario`、初始状态 | 默认阶段、NPC 初始 stats、NPC 年度修为/突破/寿元、初始玩家四维与隐藏分支 | 是 | 是 | 内置修仙世界；NPC 演化 | `npc.test.ts`、`regression.test.ts`、`index.test.ts`、`time.test.ts` |
| `src/scenarios/cultivation-events.ts:17-404`（含多处效果行） | 事件池数据 | 事件效果直接写 `health/spirit/comprehension/mindset`、寿命、阶段、隐藏分支 | 是 | 是 | 修仙内置事件池；内容测试 | `content.test.ts`、`index.test.ts` |
| `src/scenarios/urban.ts:14-29,46-114` | `urbanWorld` | 属性 key 仍为四键，只换标签；初始 stats 四键；事件通过 `setStage` 推进；`allowBreakthrough:false` | 是 | 部分（标签/文本去修仙，数值骨架仍是四维） | 世界卡、注册表、快照 | `p2-worlds.test.ts`、`p2-world-card.test.ts`、`p2-ui.test.ts` |
| `src/scenarios/fantasy.ts:14-29,46-115` | `fantasyWorld` | 同上；四键换标签，事件 `setStage`，`allowBreakthrough:false` | 是 | 部分（同上） | 世界卡、注册表、快照 | `p2-worlds.test.ts`、`p2-world-card.test.ts`、`p2-ui.test.ts` |
| `src/scenarios/registry.ts:18-29` | `BUILTIN_WORLDS`、`getBuiltinWorld()` | 注册 cultivation（无 `card`）与两个卡世界（有 `card`）；解析 builtin 的关键入口 | 间接 | 是（cultivation 无卡） | 快照解析、内置世界选择 | `p2-worlds.test.ts`、`p2-snapshot.test.ts` |
| `src/ui/app.ts:287-289,311-389` | 游戏信息栏、NPC 状态、突破按钮 | 属性栏使用 `scenarioAttributes` 标签读取 `p.stats[attr.key]`；仍用 `realmIndex` 显示阶段、判定 NPC 死亡、决定突破按钮并显示“灵力” | 是（读四维值与 `realmIndex`） | 部分（标签动态，突破文案/死亡/阶段仍修仙式） | UI；读取存档状态 | `ui.test.ts`、`p2-ui.test.ts` |
| `src/ui/meta-panel.ts:38-43,129,150` | `statText()`、天赋/装备卡片 | 局外面板用固定 `气血/灵力/悟性/心性` 标签展示天赋/装备属性，不接收当前世界属性定义 | 是 | 是 | 局外面板；不直接写存档 | `talents.test.ts` 仅逻辑；无跨世界面板测试 |
| `src/ui/world-editor.ts:25-45,54-77,175-189,347-348` | `resolveScenario()`、`blankWorld()`、编辑表单 | 快照解析失败回退；编辑器空白世界/表单仍要求固定四键；`allowBreakthrough` 可编辑 | 是（表单/默认值） | 部分（默认标签已改为通用，但 key 固定） | 世界卡编辑、导入、快照解析 | `p2-ui.test.ts` |
| `src/index.ts:1-14`、`src/main.ts:1-7` | CLI/前端入口 | CLI 仅调用引擎并打印整个 `stats`；前端入口只挂载 UI | 无直接 key 字面量，间接依赖引擎 | 间接 | 入口；不定义协议 | CLI 未单独测试；UI 测试经过 `main`/`mountApp` |

### B.3 审计问题直答

1. **哪些模块直接读写固定四维属性？**
   - 直接写入/读取：`src/core/engine.ts`（`applyEffects`、`changes`、`checkEnding`、`resolveBreakthrough`、`attemptBreakthrough`）、`src/core/rules.ts`（`sanitizeEffect`）；`src/core/world-rules.ts`（条件、隐藏分支、铁律惩罚）；`src/core/free-action.ts`（行动判定读写）；`src/core/talents.ts`、`src/core/equipment.ts`、`src/core/meta.ts`（效果计算与携带）；`src/core/save.ts`（存档解码）；`src/core/world-module.ts` 与 `src/core/world-schema.ts`（导入/校验）；`src/scenarios/*`（初始值与事件效果）；`src/ui/app.ts`、`src/ui/meta-panel.ts`（展示）；`src/ui/world-editor.ts`（编辑默认值）。
   - 间接使用：`src/core/session.ts`（编排）、`src/core/society.ts`（只读 `realmIndex`）、`src/core/ranking.ts`（读取 stats/realmIndex 计算评分）、`src/core/api-driver.ts`、`src/core/local-driver.ts`。
2. **哪些模块通过统一接口访问属性？**
   - 只有 `src/core/attributes.ts:12-20` 提供 `scenarioAttributes()` / `attributeLabel()` 作为**标签**接口，`src/core/rules.ts:3-6` 提供 `clampStat()` 作为**数值钳制**接口。
   - **没有统一的属性读写接口**（没有 `getStat` / `setStat` / 按世界属性 key 枚举状态的函数）。`engine.ts:33`、`rules.ts:18`、`world-rules.ts:28`、`save.ts:38`、`ranking.ts:45`、`talents.ts:99`、`equipment.ts:83-84`、`meta.ts:372,384`、`world-module.ts:504,557`、`world-schema.ts:5,407` 各自重复固定键列表；`Character.stats` 是裸对象，调用方直接下标访问。
3. **哪些计算默认属性具有修仙语义？**
   - `src/core/attributes.ts:5-10` 的 `DEFAULT_ATTRIBUTES` 标签/描述直接是气血、灵力、悟性、心性；`defaultStatsMap()` 在 `attributes.ts:30-32` 给出修仙默认值。
   - 旧卡迁移在 `src/core/world-module.ts:301-305,330` 使用 `DEFAULT_STATS` 与 `defaultAttributes()`；fallback 事件在 `world-module.ts:201-207` 写 `spirit/health/mindset`。
   - `src/core/free-action.ts:31-92` 的 `ACTION_RULES` 以 `cultivate` 等修仙行动分类和四维效果为中心；`parseLocalAction()` 在 `free-action.ts:98` 使用“修炼/打坐/闭关/吐纳/炼丹/炼器/参悟/练功/突破”关键词；本地叙事在 `free-action.ts:246-352` 大量使用灵气/丹田/经脉。
   - `src/core/api-driver.ts:36-44` 无 scenario 时默认回退气血/灵力/悟性/心性标签，并以这些阈值生成条件摘要；`src/core/ranking.ts:68-103` 有修仙称号池与四维前缀；`src/ui/meta-panel.ts:39` 固定显示修仙标签。
4. **哪些机制直接依赖 `realmIndex`？**
   - `Character.realmIndex` 类型：`types.ts:127-128`；`Scenario.realms[]`：`types.ts:276`；存档解码：`save.ts:52-56`。
   - 条件与事件：`world-rules.ts:18-19`（`minRealm/maxRealm`）、`world-schema.ts:80-81,204`（世界卡阶段范围）、`local-driver.ts:18-26`（本地事件池）、`world-module.ts:657`（导入事件 minRealm）。
   - 阶段推进/突破/结局：`engine.ts:62-64`（`setStage` 写 `realmIndex`）、`engine.ts:176-179`（自动突破触发）、`engine.ts:224-227`（最高阶段结局）、`engine.ts:237-268`（突破递增）；`world-rules.ts:136-137`（隐藏分支 `setStage`）。
   - 评分/社会：`ranking.ts:112`（`realmScore = realmIndex * 70`）、`society.ts:24-30`（社会层级索引来自 `realmIndex`）。
   - 展示/上下文：`api-driver.ts:106,212`、`ui/app.ts:318,340,368,379,388`、`world-module.ts:678`。
   - NPC 演化：`scenarios/cultivation.ts:89-108`（NPC 用 `realmIndex` 追赶/拉开）；P2 静态 NPC 在 `world-module.ts:142,154` 初始化为 0。
5. **天赋和装备是否依赖固定属性键？** 是。`TalentDef.baseStats` 为 `Partial<Stats>`（`talents.ts:35-43`），`effectiveTalentStats()` 在 `talents.ts:99-102` 固定遍历四键；`EquipmentDef.baseStats` 与 `effectiveEquipmentStats()` 在 `equipment.ts:14-23,83-85` 同样固定四键；`applyLoadoutToState()` 在 `meta.ts:372,384` 直接遍历四键。`TalentScope`（`talents.ts:33`、`90-92`）只负责按世界风格筛池，**不是**属性 key 映射。
6. **结局评级是否依赖固定属性权重？** 是。`ranking.ts:111-114` 直接求四维平均作为 `avgStat`，`realmIndex * 70`、`avgStat * 2.5`、年龄/寿命比与固定阈值共同算分；`highestStat()`（`ranking.ts:42-49`）固定扫描四键；标题选择也按四维最高属性做修仙前缀（`ranking.ts:91-103`）。
7. **社会身份是否直接由成长阶段决定？** 是。`getSocialRanks()` 在没有 `socialRanks` 时直接取 `scenario.realms`（`society.ts:9-12`）；`getSocialStanding()` 以 `player.realmIndex` 为索引并计算平方倍率（`society.ts:21-31`）；`socialRanks` 只替换名称，不提供独立的社会身份/权力状态。
8. **AI 与本地驱动是否共享同一判定规则？**
   - **自由行动判定共享**：`GameSession.submitAction()` 在取得驱动意图后统一调用 `adjudicateAction()`（`session.ts:232-236`）；本地 `parseLocalAction()`（`local-driver.ts:74-80`）与 API `parseActionIntentPayload()`（`api-driver.ts:86-100`）只负责把文本变成 `ActionIntent`，数值效果由 `free-action.ts:139-230` 决定。
   - **事件生成不共享**：本地由 `LocalDriver.eventPool()` 过滤 `event.minRealm`、required/excluded flag、`checkRequirement`（`local-driver.ts:17-27`）；API 由模型生成事件/选项（`api-driver.ts:159-181`），没有在 `applyChoice()` 中重新验证 eventPool 的 `minRealm`/事件要求（见已确认问题 P3.1-A-06）。两者的叙事和意图解析也不同。

## C. 成长规则依赖表

### C.1 机制依赖矩阵

| 成长机制 | 依赖的代码/数据 | 实际行为 | 直接耦合 | 测试覆盖 |
|---|---|---|---|---|
| 成长阶段 `realms` + `realmIndex` | `types.ts:127-128,276`；`engine.ts:48-49,62-64,224-227`；`world-module.ts:142,154`；`save.ts:52-56` | 阶段是字符串数组，位置同步保存为整数；`changes()` 产生阶段 delta；最高下标触发常规结局；NPC 初始下标 0 | **强**：阶段名称、位置、社会身份、结局、评级共用同一整数 | `ranking.test.ts`、`society.test.ts`、`world-rules.test.ts`、`p2-worlds.test.ts`、`p2-world-card.test.ts` |
| 事件条件 `minRealm/maxRealm` | `world-rules.ts:14-20`；`world-schema.ts:79-81,204`；`local-driver.ts:18-26`；`world-module.ts:550-551,657` | 本地事件池先过滤 `minRealm`；隐藏分支/选项/铁律统一用 `checkRequirement`；API 事件生成不经过本地事件池过滤 | **强**：把“成长阶段”作为事件门控 | `world-rules.test.ts`、`p2-world-card.test.ts`、`p2-worlds.test.ts` |
| 突破 `attemptBreakthrough` / `resolveBreakthrough` | `engine.ts:176-179,237-268`；`types.ts:296,367`；`world-module.ts:122,399-400`；`ui/app.ts:378-389`；`session.ts:255-269` | 读取 `spirit >= 30`；成功按 `comprehension/mindset` 计算概率，增加 `realmIndex`、寿命、health；失败扣 health/mindset；`allowBreakthrough === false` 时拒绝；自动模式用 `scenario.autoBreakthrough` | **强**：突破是修仙独占的成长规则，仅靠布尔开关隔离；核心仍固定 | `index.test.ts`、`regression.test.ts`、`p2-worlds.test.ts`、`p2-ui.test.ts`（仅按钮隐藏） |
| `setStage` 阶段推进 | `types.ts:154`；`rules.ts:34-36`；`world-schema.ts:146-147`；`engine.ts:62-64`；`world-rules.ts:136-137`；`world-module.ts:525-526`；`urban.ts:73,82,91`；`fantasy.ts:75,84,93` | 世界卡可用事件/隐藏分支直接设置阶段；设置后 `checkEnding` 可能立即触发圆满/飞升或隐藏结局。它是 P2 为卡世界引入的通用化补丁，但仍写 `realmIndex` | **强（类型层）**；语义上是事件驱动的“跳阶段” | `p2-world-card.test.ts`（运行时 setStage）、`p2-worlds.test.ts`（阶段/隐藏结局/完整链路） |
| 常规结局判定 | `engine.ts:211-235`；`world-rules.ts:100-112`；`types.ts:90-100`；`ranking.ts:109-161` | 隐藏结局优先；否则 health<=0 用“陨落/气血耗尽”，age>=lifespan 用“寿终/寿元耗尽”，`realmIndex >= realms.length-1` 用“飞升/圆满”；之后算评级 | **强**：死亡/寿命/最高阶段直接绑定四维与阶段；文本含修仙语义 | `regression.test.ts`、`ranking.test.ts`、`world-rules.test.ts`、`p2-worlds.test.ts`（条件结局） |
| 结局评级 | `ranking.ts:13-19,42-49,91-155` | 固定平均四维 ×2.5 + `realmIndex * 70` + 年龄/寿命分 + 隐藏分支 bonus；根据固定阈值给 S–D；称号风格只换文字池；修仙风格用四维最高值生成前缀 | **强**：权重、属性集合、阶段权重、结局关键字均硬编码 | `ranking.test.ts`、`p2-worlds.test.ts`（只断言结局存在/风格） |
| 社会身份/权力 | `society.ts:9-31`；`engine.ts:168`；`types.ts` `WorldState.society`；`world-module.ts`/`urban.ts`/`fantasy.ts` 的 `socialRanks` | 社会位置由 `player.realmIndex` 经 `socialRanks` 标签映射，倍率平方；`socialRanks` 不会提供独立的政治/资源/身份数值 | **强**：身份=阶段位置 | `society.test.ts`、`p2-worlds.test.ts`（只验证标签/属性差异） |
| 自由行动 | `free-action.ts:31-92,139-230`；`session.ts:224-256`；`api-driver.ts:86-100,197-218` | 意图由模式驱动解析，裁定表统一读取 `rule.checkStat`；行动类别和收益/风险固定为修仙式；API/本地共用裁定但意图解析/叙事不同 | **强**：`ACTION_RULES` 没有世界配置入口 | `free-action.test.ts`、`p2-worlds.test.ts`（只验证标签）、`p2-world-card.test.ts` |
| NPC 演化 | `scenarios/cultivation.ts:24-43,45-109`；`world-module.ts:148-162` | 只有 `cultivationScenario` 有 `evolveYear`；NPC 使用固定 stats/`realmIndex` 和修仙文本；P2 世界卡 NPC 只有静态目标/好感/记忆，后续不自主演化 | **强（修仙实现）**；世界卡 NPC 是静态数据 | `npc.test.ts`、`time.test.ts`、`p2-world-card.test.ts`（静态 NPC 初始值）、`p2-worlds.test.ts` |
| 存档/快照 | `save.ts:35-72,216-273`；`world-module.ts:106-186,421-467`；`session.ts:54-66`；`ui/world-editor.ts:25-45` | 存档四键解码、`realmIndex` 解码；快照为 builtin 标记或完整卡片；缺失/无效时回退 | **强** | `architecture.test.ts`、`p1-*`、`p2-snapshot.test.ts`、`p2-world-card.test.ts` |

### C.2 运行时依赖链

```text
WorldModule.initialStats / attributes / realms
        │ importWorldJson + validateWorldCardV2（固定四键、minRealm/maxRealm、setStage）
        ▼
compileWorldModule → Scenario（attributes 标签、realms、worldCard、事件）
        ▼
createGame → Character.stats（固定四键） + Character.realmIndex
        │
        ├─ LocalDriver.eventPool(): realmIndex + minRealm/requirement
        ├─ free-action: ACTION_RULES.checkStat → player.stats[key]
        ├─ applyChoice → rules.sanitizeEffect → engine.applyEffects（四维/setStage）
        ├─ attemptBreakthrough / autoBreakthrough → 四维 + realmIndex
        ├─ society.getSocialStanding → realmIndex
        ├─ checkEnding → health / age / realmIndex / hiddenBranches
        └─ ranking.evaluateEnding → 四维均值 + realmIndex + 年龄/寿命
        ▼
save.decodeWorldState / WorldSnapshot（固定四键 + 可选快照）
```

### C.3 三个已知风险核验

#### 风险 A：属性通用化

**结论：确认，但并非“只改显示名称”这么简单。**

- 都市/西幻世界卡确实把四个显示标签改成了“精力/人脉/专业能力/心态”和“生命/战技/洞察/意志”（`urban.ts:16-21`、`fantasy.ts:16-21`），并都显式设置 `allowBreakthrough:false`（`urban.ts:29`、`fantasy.ts:29`），事件通过 `setStage` 推进阶段。
- 但实际计算仍然使用同一个 `Stats` 四键：`engine.ts:33,42-44,55-57` 固定遍历；`free-action.ts:31-92,139-147` 的行动规则表与 `player.stats[rule.checkStat]` 仍使用四维；`checkEnding()` 在 `engine.ts:220-227` 仍以 `health`、`lifespan`、`realmIndex` 做死亡/寿终/圆满判断；`ranking.ts:111-114` 仍按四键平均和 `realmIndex` 打分；`society.ts:21-31` 仍从 `realmIndex` 取社会身份。
- 具体例子：都市的“人脉”只是 `spirit` 的显示标签，`ACTION_RULES.fight` 仍读取 `spirit`；都市“调查市场”经 `parseLocalAction()`（`free-action.ts:98-103`）归入 `explore`，仍按 `comprehension` 判定并写回 `spirit`/`health` 等固定键。西幻“战技”也只是 `spirit`。
- 因此 P2 的 `allowBreakthrough:false` 和 `setStage` 确实改变了部分行为，但**属性语义、行动规则、结局、评级、社会身份的计算并未世界化**。已有测试只覆盖标签/差异、自由行动标签、拒绝突破和条件结局，未覆盖世界专属行动规则。

#### 风险 B：内置世界快照

**结论：自定义卡世界有完整卡快照；内置修仙世界只有 `{source:'builtin', scenarioId}` 标记，且 `contentVersion` 固定为 1；无效快照会静默回退到当前世界/默认世界。**

- `snapshotForScenario()` 对带 `worldCard` 的世界返回 `module: structuredClone(scenario.worldCard)`（`world-module.ts:421-429`）；对没有卡的场景返回 `schemaVersion`、`contentVersion: 1`、`source:'builtin'`、`scenarioId`，没有模块内容（`world-module.ts:431-436`）。
- 注册表中 `cultivation` 条目没有 `card`，`urban-life`/`fantasy-adventure` 有 `card`（`scenarios/registry.ts:18-22`）。因此修仙旧局的快照只有 ID/版本；修改 `cultivationScenario` 或其事件/规则后，读档解析回退到当前 `getBuiltinWorld('cultivation')`（`world-editor.ts:30-32`）。
- `decodeWorldSnapshot()` 对非法 `source`、非法模块、校验失败等返回 `undefined`（`world-module.ts:440-467`）；`save.ts:241,267` 对无效快照直接丢弃；`GameSession` 在读档时用当前场景补齐（`session.ts:58-62`）；`resolveScenario()` 捕获快照编译错误后继续按 `worldId`/当前注册表解析，最终可回退到 `cultivation`（`world-editor.ts:25-45`）。
- 旧存档没有快照时，按当前世界定义解析并补齐内存快照（`p2-snapshot.test.ts:72-100` 验证了“不崩”，但没有证明原始规则可恢复）。修改内置世界内容后旧修仙存档是否仍能恢复原始规则：**不能**（只有 ID/版本，无原始定义）；卡世界版本在有效快照存在时可以保留（`p2-snapshot.test.ts:23-70`）。
- 测试没有覆盖“内置修仙内容变更后旧档”和“无效快照触发回退且给出提示”。

#### 风险 C：测试覆盖

**结论：`satisfyRequirement()` 是直接改状态的测试夹具，不能用来证明正常游戏路线可达结局。**

- `p2-worlds.test.ts:48-68` 的 `satisfyRequirement()` 直接写 `realmIndex`、年龄、四维、flags、traits，必要时把 `health` 置 0；它不通过事件、自由行动或突破达成条件。
- “conditional world endings are driven by each world card” 在 `p2-worlds.test.ts:125-136` 中先 `satisfyRequirement()` 再 `checkEnding()`，只证明隐藏分支和结局判断可被触发，不证明正常路线可达。
- 两个世界完整闭环测试在 `p2-worlds.test.ts:139-200` 中 `session.start()` 的 prepare 回调直接调用 `satisfyRequirement()`（`164-167`），随后只执行一次自由行动，结局由被直接满足的隐藏分支触发；这不是“从正常初始状态通过真实行动链达成结局”。
- 现有测试可证明的仅包括：两个卡世界已注册、属性标签进入判定摘要、非修仙世界拒绝突破、直接满足条件后隐藏结局可触发、结局后奖励/携带/下一局链路可运行。**正常事件链达到两个世界结局是否可达：待核实。**

## D. 存档与协议兼容性

### D.1 单局存档

- `save.decodeStats()` 要求 `health/spirit/comprehension/mindset` 全部存在且为有限数字（`save.ts:35-44`）；任一缺失或类型变化会令 `decodeCharacter()` 失败（`save.ts:46-54`），进而拒绝单局存档。未来新增/重命名属性必须提供旧档迁移或兼容读法。
- `decodeCharacter()` 解码 `realmIndex`（`save.ts:52-56`）；未来拆分成长阶段/社会身份需要决定旧 `realmIndex` 如何映射，不能直接改类型或清空旧档。
- `decodeWorldState()` 只接受 `version` 1 或 2（`save.ts:216-217`），并固定输出 `version: 2`；`decodeActionRecord()` 只接受四键 `check.stat`（`save.ts:182-183`）；`sanitizeEffect()` 在 pending 选择解码时固定过滤四键（`save.ts:75-86`、`rules.ts:18-24`）。
- 旧存档缺 `worldSnapshot` 时可以读，但按当前世界补齐（`save.ts:241,267`；`session.ts:54-62`）；`worldSnapshot` 为 invalid 时被静默丢弃（见 P3.1-A-05）。

### D.2 世界卡

- schema v2 的 `attributes`/`initialStats` 只能使用固定四键（`world-schema.ts:288-304,404-418`）；虽然世界卡有 `attributes` 定义，但改变的只是 label/description，不能声明新的属性 key。
- 旧版 `version:1`/SillyTavern 卡迁移时使用 `DEFAULT_STATS`、`DEFAULT_REALMS`、`defaultAttributes()`（`world-module.ts:301-330`）；旧卡默认获得修仙四维语义，除非后续改为兼容映射。
- `contentVersion` 是内容修订，不是状态迁移版本；`schemaVersion` 变化需走新的导入/迁移策略。世界卡已有 `dependencies` 与严格引用校验（`world-schema.ts:342-366` 等），但属性 key 的约束仍是强约束。
- `WorldSnapshot` 对卡世界保存模块，自定义世界编辑/删除后旧局可恢复（`p2-snapshot.test.ts:23-70`）；内置修仙世界例外（见风险 B）。

### D.3 天赋、装备与局外成长

- `TalentDef.baseStats`（`talents.ts:35-43`）和 `EquipmentDef.baseStats`（`equipment.ts:14-23`）都使用 `Partial<Stats>`；`effectiveTalentStats`/`effectiveEquipmentStats` 及 `applyLoadoutToState` 固定四键（`talents.ts:94-104`、`equipment.ts:83-85`、`meta.ts:372,384`）。
- meta 持久化的是天赋/装备实例（`defId`/`uid`/星级），静态定义中的 baseStats 变化会影响旧 meta 的“携带后效果”；目前没有世界属性映射或天赋效果版本字段。
- 局外 `TalentScope`（`talents.ts:33,90-92`）只决定候选池，不决定属性映射；旧 meta 的 `version: 1|2` 迁移（`meta.ts`）也不处理属性 key 迁移。
- 若未来允许世界专属属性/效果，至少需要同步调整：`types.ts` 的属性类型、`world-schema.ts`、`world-module.ts`、`engine/rules/world-rules`、`save.ts`、`ranking.ts`、`talents/equipment/meta.ts`、UI 展示；否则旧存档和旧局外仓库会出现“定义可读但计算忽略”或“解码失败”。

### D.4 需要保持的 P1/P2 不变量

- 存档 `ok`/`empty`/`corrupted` 三态与写入失败回报。
- `runId`、`pendingRewards[]`、`claimedRunIds[]`、`onBeforeEndingCommit` 先 meta 后单局存档的顺序。
- 世界卡 `schemaVersion`/`contentVersion`、纯 JSON、坏卡隔离、版本信封存储。
- `WorldState.version` 仍为 2；新增字段应优先可选以兼容旧档。

## E. 已确认问题

风险等级：高 = 直接阻碍通用规则目标或可能改变旧局核心行为；中 = 已有兼容/测试缺口，跨世界或升级时会暴露；低 = 局部语义不一致或可读性问题。以下均基于当前代码与测试；未确认的推测另列在 E.2。

### P3.1-A-01【高】固定四维类型和硬编码列表贯穿全部核心与协议，世界卡不能新增属性键

- **代码证据**：`types.ts:102-114`；`attributes.ts:3-10`；`rules.ts:18`；`save.ts:35-44`；`ranking.ts:45,111`；`talents.ts:99`；`equipment.ts:84`；`meta.ts:372,384`；`world-schema.ts:5,288-304,404-418`；`world-module.ts:214,301-305,359-363,504,557`；`ui/meta-panel.ts:39`。
- **触发条件**：导入含新属性 key 的世界卡；未来把 `Stamina/Luck/Reputation` 等世界属性纳入运行时；或加载缺少任一四维键的单局/旧局外数据。
- **实际影响**：世界卡校验直接拒绝新键；即使放宽类型，引擎/行动/评级/天赋/装备/存档解码也不会读取新属性；旧世界卡和旧存档需要额外迁移。默认/旧卡会继承修仙标签语义。
- **风险等级**：高。
- **测试覆盖**：`p2-world-card.test.ts:121-171` 测固定键引用/范围/重复；`architecture.test.ts:61-72` 测缺 stats 拒绝；没有“任意属性 key”或“自定义属性迁移”测试；`p2-worlds.test.ts` 只证明标签不同。

### P3.1-A-02【高】非修仙世界只替换了属性标签和部分事件开关，核心计算仍按修仙四维与规则表运行

- **代码证据**：`urban.ts:16-21,29,73,82,91`、`fantasy.ts:16-21,29,75,84,93`；`engine.ts:33,42-44,55-57,211-235,237-268`；`free-action.ts:31-92,139-147,246-352`；`ranking.ts:42-49,109-155`；`society.ts:21-31`。
- **触发条件**：游玩都市或西幻世界；使用自由行动；选择带 stats 效果的事件；依赖生命/阶段/评级/社会层级。
- **实际影响**：标签只是显示层。`人脉`仍按 `spirit` 计算、`战技`仍按 `spirit`、`生命/精力`仍按 `health` 计算；`fight`、`explore` 等行动收益/风险固定；死亡由 `health<=0` 判定；最高 `realmIndex` 触发“圆满”结局；评级仍按固定四维平均和 `realmIndex` 加权。世界卡不能定义自己的行动规则或评级权重。
- **风险等级**：高。
- **测试覆盖**：`p2-worlds.test.ts:70-122` 验证注册、标签、拒绝突破；`p2-worlds.test.ts:125-137` 用直接改状态触发条件结局；`p2-worlds.test.ts:139-200` 用 `satisfyRequirement` 后自由行动，未验证世界专属行动规则或正常事件链。`p2-world-card.test.ts:171-198` 只验证测试卡 `setStage` 运行时行为。

### P3.1-A-03【高】成长阶段 `realmIndex` 同时充当等级、事件门控、突破、结局、评级和社会权力索引

- **代码证据**：`types.ts:127-128,276`；`engine.ts:62-64,176-179,224-227,237-268`；`world-rules.ts:18-19,136-137`；`local-driver.ts:18-26`；`ranking.ts:112`；`society.ts:9-31`；`world-schema.ts:80-81,204`；`ui/app.ts:318,340,368,379,388`。
- **触发条件**：任何需要“高地位但低战斗/低成长”或“高成长但低政治权力”的角色；非修仙世界推进阶段；世界卡定义 `socialRanks`。
- **实际影响**：强者必然获得更高社会影响倍率（平方），最高阶段自动触发常规结局，阶段同时决定事件可用性、突破上限和评级；`socialRanks` 无法独立于 `realms` 定位，无法表达官员、企业家、团长等独立身份。
- **风险等级**：高。
- **测试覆盖**：`society.test.ts` 直接改 `realmIndex` 验证层级；`world-rules.test.ts` 验证 minRealm；`ranking.test.ts` 用最高 `realmIndex`；`p2-worlds.test.ts` 验证阶段和结局。没有独立社会身份/阶段-权力分离测试。

### P3.1-A-04【中】内置修仙世界的快照只有 ID/版本标记，`contentVersion` 固定为 1，无法冻结内置世界内容

- **代码证据**：`world-module.ts:421-436`（`source:'builtin'`，`contentVersion:1`，无 `module`）；`scenarios/registry.ts:18-22`（cultivation 无 `card`）；`ui/world-editor.ts:30-32`（builtin 返回当前场景）；`session.ts:58-62`（读档解析快照/补齐）；`p2-snapshot.test.ts:102-106` 只断言 builtin marker。
- **触发条件**：未来修改 `cultivationScenario`、其事件池、默认 NPC 演化或隐藏分支后，读取旧修仙单局存档。
- **实际影响**：旧局不能恢复原始内置规则，可能使用新的属性默认值、事件、数值或结局逻辑；`contentVersion` 1 不代表实际内容版本。卡世界（都市/西幻）的有效快照会保存模块，因此该缺陷目前主要影响 cultivation 及所有缺快照的旧修仙档。
- **风险等级**：中。
- **测试覆盖**：`p2-snapshot.test.ts:23-70` 覆盖自定义卡编辑/删除后的冻结；`p2-snapshot.test.ts:102-106` 只检查 builtin marker 存在；无内置内容变更或旧修仙档内容保持测试。

### P3.1-A-05【中】无效/缺失快照会静默回退到当前世界或修仙默认世界，没有用户可见提示

- **代码证据**：`save.ts:241,267`（invalid 快照被丢弃，只有 truthy 才写回）；`world-module.ts:440-467`（解码失败返回 undefined）；`ui/world-editor.ts:25-45`（捕获后按当前注册表/默认 cultivation 回退）；`session.ts:54-62`（无快照时用当前场景补齐）。
- **触发条件**：存档中的快照 schema/版本/模块损坏；自定义世界被删除而快照丢失；旧档没有快照；世界 ID 找不到。
- **实际影响**：旧局可能在新规则或回退世界的规则下继续运行，且没有 `warning` 或 UI 提示；这与 P2 的世界冻结承诺/回归保障不一致，也让损坏定位困难。
- **风险等级**：中。
- **测试覆盖**：`p2-snapshot.test.ts:72-100` 覆盖“无快照旧档不崩并补齐”；无 invalid snapshot 回退提示、版本不匹配或世界丢失的测试。

### P3.1-A-06【中】API 事件生成不受本地事件池的 `minRealm`/事件要求约束

- **代码证据**：`local-driver.ts:17-27` 在本地事件池过滤 `realm >= event.minRealm`、required/excluded flag 和 `checkRequirement`；`api-driver.ts:159-181` 直接请求模型并解析选项；`engine.ts:82-104` 的 `applyChoice()` 只验证选择属于 pending，不重新检查事件 `minRealm`/`requiredFlag`/requirement；`world-rules.ts` 的运行时检查针对世界铁律/隐藏分支/选项条件，而不是事件生成门控。
- **触发条件**：API 模式正常生成事件（非本地回退）。
- **实际影响**：即使世界卡规定某事件只在 `minRealm`/线索后出现，模型仍可能提前生成该事件或等价选项；规则层不会像本地驱动一样过滤事件门槛。数值效果仍受 `sanitizeEffect` 与运行时规则限制，因此是“事件/条件越权”而非任意数值越权。
- **风险等级**：中。
- **测试覆盖**：`index.test.ts:65-145`、`free-action.test.ts:155-188` 覆盖 API mock 解析/失败回退/不信任数字；未覆盖 API 生成事件的 `minRealm`/flag 门控，也未覆盖跨世界 API 事件。

### P3.1-A-07【中】天赋/装备/携带仍固定四维，缺少跨世界属性映射

- **代码证据**：`talents.ts:35-43,67-84,94-104`；`equipment.ts:14-41,83-85`；`meta.ts:362-391`；`meta-panel.ts:129,150`；`p2-worlds.test.ts:139-200` 的下一局测试使用同一世界。
- **触发条件**：在修仙、都市、西幻之间携带天赋/装备；或在非修仙世界打开局外面板。
- **实际影响**：天赋/装备的 `baseStats` 直接按 `health/spirit/comprehension/mindset` 加到新世界；世界只是换了 `spirit` 的标签（例如都市“人脉”）或 `comprehension` 的标签（“专业能力”），没有按世界禁用/替代/映射；部分天赋描述与 UI 标签仍带修仙语义。P5 才计划跨世界成长，因此这是已确认的架构依赖而非当前回归。
- **风险等级**：中。
- **测试覆盖**：`talents.test.ts`、`p1-meta.test.ts` 覆盖固定四维、概率/领取/携带；没有修仙→都市→西幻的属性/效果映射测试。

### P3.1-A-08【中】局外面板/突破文案仍使用修仙固定标签，世界属性只在主界面对齐

- **代码证据**：`ui/meta-panel.ts:38-43` 的 `statText()` 固定 `气血/灵力/悟性/心性`，`129,150` 用于天赋/装备卡片；`ui/app.ts:389` 的突破按钮文案固定“耗 30 灵力”；`ui/app.ts:287-289` 主属性栏已使用 `scenarioAttributes`，说明两条展示路径不一致。
- **触发条件**：在都市/西幻中打开局外奖励/仓库/装备面板，或检查突破入口（当前非修仙隐藏，但字符串仍存在于渲染代码）。
- **实际影响**：玩家在非修仙世界看到修仙属性术语；天赋/装备描述中的“灵气/道体”等静态文本也仍然存在。P2 的标签数据化只覆盖主界面和 API 判定摘要，没有覆盖局外面板。
- **风险等级**：中（展示语义问题，非数值 bug）。
- **测试覆盖**：`p2-ui.test.ts:121-138` 覆盖主界面标签和无突破按钮；无局外面板跨世界标签测试。

### P3.1-A-09【中】`satisfyRequirement()` 直接改状态，现有 P2 测试不能证明正常事件路线可达成结局

- **代码证据**：`p2-worlds.test.ts:48-68`（直接设置 realmIndex/age/stats/flags/traits/dead）；`p2-worlds.test.ts:125-136`（先满足条件再 `checkEnding`）；`p2-worlds.test.ts:139-200`（`start` 的 prepare 回调调用 `satisfyRequirement`，随后一次自由行动触发结局）。
- **触发条件**：以“完整闭环/正常路线可达”作为 P2 或 P3 验收依据。
- **实际影响**：测试证明了多个组件和奖励链路可运行，**不能**证明两个内置非修仙世界能从正常初始状态通过真实选择/自由行动走到隐藏结局。正常路线的实际可达性仍是测试缺口。
- **风险等级**：中。
- **测试覆盖**：缺口本身；`p2-world-card.test.ts:171-198` 验证的是手工测试卡的两步事件链，不是内置都市/西幻的完整事件链；`p2-ui.test.ts:121-138` 只验证 UI 开局。

### E.2 待核实

| 编号 | 待核实项 | 当前依据 | 为什么待核实 |
|---|---|---|---|
| P3.1-A-U1 | 都市/西幻的正常事件链是否能从初始状态达到两个隐藏结局 | 事件/属性/阶段由代码可见；但测试用 `satisfyRequirement()` 直接满足条件（`p2-worlds.test.ts:48-68,125-167`） | 未做正常路线可达性验证；不能把夹具测试当作路线证明 |
| P3.1-A-U2 | API 生成事件越过 `minRealm`/事件条件在真实服务上的发生频率 | 本地过滤在 `local-driver.ts:17-27`，API 生成在 `api-driver.ts:159-181`，`applyChoice` 不重查事件条件 | 代码路径已确认有风险，但没有真实模型/多提供商运行数据；是否属于 P4 事件提案协议范围需要确认 |
| P3.1-A-U3 | 无快照旧档/无效快照回退时应显示哪种警告、是否阻止继续 | `save.ts:241,267` 静默丢快照；`ui/world-editor.ts:30-45` 回退 | 当前没有产品规则；影响与提示策略需确认 |
| P3.1-A-U4 | schema v2 未显式写 `allowBreakthrough` 时的默认值是否符合协议预期 | `world-module.ts:399-400` 只在布尔显式时写入；`engine.ts:260` 只有 `=== false` 才拒绝；内置都市/西幻均显式 false（`urban.ts:29`、`fantasy.ts:29`） | 现有行为明确，但协议默认值是否为“新卡默认不允许”属于产品决策；本次只记录 |

## F. 建议迁移顺序

以下只是建议，不执行修改。顺序按“先降低不确定性，再改存储/语义，最后改局外映射”排列；每一步都应保留 P1/P2 不变量和现有 122 项回归测试。

### 步骤 1：把固定键清单收口为单一来源（行为不变）

- **涉及文件**：`src/core/attributes.ts`、`src/core/types.ts`、`src/core/rules.ts`、`src/core/world-rules.ts`、`src/core/engine.ts`、`src/core/save.ts`、`src/core/ranking.ts`、`src/core/talents.ts`、`src/core/equipment.ts`、`src/core/meta.ts`、`src/core/world-module.ts`、`src/core/world-schema.ts`。
- **前置条件**：基线 122 项测试全绿；确认本次只做常量/访问器等价替换，不改存档结构或世界卡 schema。
- **风险**：低；最大风险是不同模块目前有不同范围/默认值（例如 `sanitizeEffect` -20..20 与 `importEffect` -100..100），收口时要保留各自的边界，不偷偷改数值。
- **验收**：引入统一 `STAT_KEYS`/属性访问工具后，旧测试逐项通过；新增测试证明四维遍历、缺失键、额外键、旧档 round-trip 行为与基线一致；无协议文件变化。

### 步骤 2：先补强快照与回退诊断（独立于属性重构）

- **涉及文件**：`src/core/world-module.ts`、`src/core/world-editor.ts`、`src/core/session.ts`、`src/core/save.ts`、`src/scenarios/registry.ts`、`src/core/types.ts`、相关 P2 测试。
- **前置条件**：步骤 1 通过；保留旧档可读；确认是否允许 builtin 内置内容快照/或至少为内置内容设置真实 `contentVersion`。
- **风险**：中；可能改变世界解析结果，必须保留 `ok/empty/corrupted` 与备份恢复，不得清档；对旧档缺失快照可采用“显式标记/警告后按当前世界运行”，而不能静默换世界。
- **验收**：内置 cultivation 内容变更测试能证明旧存档沿用旧规则（或明确记录无法恢复）；无效快照触发可见 warning/安全回退；自定义卡编辑/删除快照测试继续通过；旧档 round-trip 不崩。

### 步骤 3：引入世界属性映射/兼容读取层（保留 `Stats` 序列化兼容）

- **涉及文件**：`types.ts`、`attributes.ts`、`world-schema.ts`、`world-module.ts`、`engine.ts`、`rules.ts`、`world-rules.ts`、`save.ts`、`free-action.ts`、`ranking.ts`（评分暂不改权重）、`ui/app.ts`、`ui/meta-panel.ts`、`ui/world-editor.ts`。
- **前置条件**：步骤 1 完成；明确“新属性 key 映射到内部四槽位”还是“存储真正的属性 map”；优先采用前者作为小步迁移，旧 `Stats` 键继续可读。
- **风险**：高；世界卡 schema/存档可能需版本迁移；旧卡/旧档、三态存储、API `sanitizeEffect` 范围不能回退；不要让当前固定四维的校验边界被无类型字符串替代。
- **验收**：旧 schema v2 卡和旧档 round-trip；新卡可声明自定义属性 key 并正确进入判定/效果/UI；未声明映射的旧卡继承兼容默认；有迁移测试与不合法 key/引用拒绝测试。

### 步骤 4：拆分成长阶段、社会身份与结局触发

- **涉及文件**：`types.ts`、`engine.ts`、`world-rules.ts`、`society.ts`、`ranking.ts`、`world-schema.ts`、`world-module.ts`、`save.ts`、`scenarios/*`、`ui/app.ts`、`ui/world-editor.ts`。
- **前置条件**：步骤 3 的属性映射稳定；确定 `realmIndex` 的旧档迁移字段（保留兼容字段，增加独立社会位置/阶段配置）。
- **风险**：高；会改变结局、评分、社会影响倍率和旧档语义；必须保留 P1 `runId`/奖励/存档路径和旧修仙世界映射默认。
- **验收**：同一 seed 下旧修仙回归不漂移；非修仙世界可独立配置成长阶段与社会权力；最高阶段不再唯一由默认结局判定；旧档经迁移函数可读；`society`/`ranking` 测试与新高地位低战力用例通过。

### 步骤 5：把突破/阶段推进迁入世界规则适配器

- **涉及文件**：`types.ts`、`world-schema.ts`、`world-module.ts`、`engine.ts`、`session.ts`、`scenarios/cultivation.ts`、`scenarios/registry.ts`、`ui/app.ts`、`ui/world-editor.ts`。
- **前置条件**：步骤 4 完成；明确默认旧世界适配器保持修仙突破完全兼容。
- **风险**：中；旧自定义卡和旧存档默认行为可能变化；不能把 `allowBreakthrough` 一删了之，需要兼容默认。
- **验收**：修仙的突破概率、消耗、失败反噬、自动突破测试不变；都市/西幻拒绝突破；自定义卡可声明非修仙成长规则；旧卡默认映射保留。

### 步骤 6：统一自由行动/事件条件的世界规则

- **涉及文件**：`free-action.ts`、`api-driver.ts`、`local-driver.ts`、`session.ts`、`world-rules.ts`、`world-module.ts`、`engine.ts`、`world-schema.ts`。
- **前置条件**：步骤 3 的属性映射和步骤 5 的成长规则可用；确定 API 事件提案的 schema 与门控策略。
- **风险**：中高；会改变 API 事件可用性、本地行动类别/叙事和判定结果；必须保留 API 失败回退/不信任模型数值。
- **验收**：同 `ActionIntent` 在本地/API 经同一 `adjudicateAction` 得到同裁定；API 事件不能越过 `minRealm`/flag/requirement；非修仙世界不再生成修仙行动类别文案；现有 API mock 与 `free-action` 测试通过。

### 步骤 7：跨世界天赋/装备/评级映射

- **涉及文件**：`types.ts`、`talents.ts`、`equipment.ts`、`meta.ts`、`ranking.ts`、`world-schema.ts`、`world-module.ts`、`ui/meta-panel.ts`。
- **前置条件**：步骤 3–4 完成；与 P5 内容平衡/来源记录协议一起设计；不能在本阶段先删旧天赋/装备。
- **风险**：高；涉及局外档案兼容、携带上限、合成/奖励幂等和平衡；`TalentScope` 目前只是候选池筛选，不应直接声称已完成属性映射。
- **验收**：修仙→都市→西幻→修仙仓库与来源不丢失；不适用效果有显示禁用/替代；旧 meta 迁移可读；奖励幂等、合成概率、携带上限回归通过。

### 步骤 8：补齐正常路线与快照/协议回归测试

- **涉及文件**：P2/P3 新测试文件；后续可增加对 `p2-worlds.test.ts` 的“正常路线”测试（本次未修改）。
- **前置条件**：前面的迁移步骤已完成；`satisfyRequirement()` 仅作为测试夹具，不再作为“路线可达”证明。
- **风险**：低到中；正常路线可能需要调整世界内容权重/条件，但属于内容/平衡变更，应单独审批；不能删除现有测试或用夹具掩盖失败。
- **验收**：两个内置非修仙世界从正常初始状态（不使用 `satisfyRequirement()` 直接改状态）通过真实事件/自由行动达到结局；Seed 复跑稳定；旧档和快照回归全绿；P1/P2 的 122 项基线不减少。

## 审计结论备注

- 指定重点文件均存在，没有缺失文件需要补充虚构实现。
- 本次没有运行或声称完成任何 P3.1-B 迁移；上述问题仅记录，修复应另立阶段并重新评估测试与平衡影响。
