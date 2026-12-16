# R0 开源参考项目研究与技术复用可行性审计

- 日期：2026-12-17
- 本项目基线：`6108607aae61bdb04b1868b3c6938813c6487709`
- 审计范围：只读源码研究；未修改本项目生产代码、测试、世界卡、事件、存档、数值、奖励或已有文档；唯一新增文件为本报告。
- 外部仓库位置：`/tmp/r0-reference-projects/`（仓库外临时目录）；未安装任何外部项目依赖，未执行任何外部项目脚本或代码，未调用真实 AI API。

## 1. 研究范围与版本基线

### 1.1 本项目基线

```text
$ git status --short
（无输出，工作区干净）

$ git rev-parse HEAD
6108607aae61bdb04b1868b3c6938813c6487709

$ npm test
ℹ tests 144
ℹ pass 144
ℹ fail 0
ℹ duration_ms 2063.9575

$ npm run build
✓ 34 modules transformed.
✓ built in 173ms
```

本报告同时以 `docs/C0_EVENT_LIBRARY_AUDIT.md` 的 A-04/A-05/A-06 和 C0-01–C0-07 作为研究问题清单，而不是按参考项目 README 的功能宣传做功能堆积。

### 1.2 外部仓库基线

获取日期均为 2026-12-17；均为浅克隆，只阅读源码、文档与许可证文件。

| 项目 | 仓库地址 | 分支 | 实际 commit | commit 时间 | 许可证 |
|---|---|---|---|---|---|
| thousand-lives | https://github.com/rockbenben/thousand-lives | `main` | `09c1ee691bc878cc3ba174e7b461db41097719a7` | 2026-12-10T07:51:32+08:00 | MIT |
| SillyTavern | https://github.com/SillyTavern/SillyTavern | `release` | `82b64a45c34facbc98ff4b9f33c067d3ccab6a17` | 2026-11-19T23:08:08+01:00 | AGPL-3.0 |
| cultivation-world-simulator | https://github.com/4thfever/cultivation-world-simulator | `main` | `471fe745e7c3d582048d647257c74ae566cd235f` | 2026-08-16T19:21:30+08:00 | CC BY-NC-SA 4.0 |

## 2. 许可证核验结果

### 2.1 实际许可证文件

| 项目 | 实际文件/声明 | 关键结论 |
|---|---|---|
| 本项目 | `package.json:18` 为 `"license": "MIT"`；仓库根目录未发现 `LICENSE` 文件 | 当前只有元数据声明，**缺少根 LICENSE 文件**；在分发或复用 MIT 代码前应补齐许可证文本与第三方声明。本报告不修改许可证。 |
| thousand-lives | 根 `LICENSE` 为 MIT（Copyright 2026 rockbenben）；`README.md:71-73` 写“代码 MIT”；三款字体为 SIL OFL 1.1 | 代码可作为 MIT 代码复用（保留版权与许可声明）；字体保留 OFL；事件文本/图片没有单独的独立许可证文件，批量复用前需作者确认（见 2.2） |
| SillyTavern | 根 `LICENSE` 为 AGPL-3.0；`package.json` 也声明 AGPL-3.0；`public/lib/structured-clone/LICENSE` 是第三方单独许可 | 直接复制/合并代码需遵守 AGPL-3.0 的网络 copyleft；与当前项目 MIT 授权目标冲突，列为 D |
| cultivation-world-simulator | 根 `LICENSE` 为 CC BY-NC-SA 4.0；`ASSETS_CREDITS.md` 另列音乐 CC BY 4.0、音效 CC0，并声明代码许可证不覆盖媒体资产 | 代码及内容非商业且相同方式共享；不能直接用于当前项目的商业或开放生态目标，列为 D；第三方媒体也不是统一可复用包 |

### 2.2 资产与第三方依赖边界

- **thousand-lives**：10 个内置剧本的 `.ts` 源码、`docs/scenario-format.md`、字体与 2,092 个配图槽位引用。README 明确提“代码 MIT”与字体 OFL，但没有单独的剧本/事件文本/图片许可证声明。代码与字体可分别按 MIT/OFL 处理；**事件文本、剧情资产、图片在批量复用前属于授权不明确项（C），需要作者确认**。字体若实际采用，必须保留 OFL 许可与版权声明。
- **SillyTavern**：主许可证 AGPL-3.0；第三方依赖各自按自身许可证（`package-lock.json`、`public/lib/*/LICENSE` 等）。本报告不逐个审计全部依赖，也不建议引入其代码；第三方扩展是运行时的任意 JS，其许可证与安全风险由扩展自身承担。
- **cultivation-world-simulator**：代码 CC BY-NC-SA 4.0；`ASSETS_CREDITS.md` 对音乐/音效给出独立 CC BY/CC0 声明，并明确“代码许可证不包含媒体资产”。本报告不采用其代码或媒体资产。
- **本项目**：除 `package.json` 的 MIT 声明外，没有发现独立第三方内容声明；当前未引入上述项目代码、图片、字体或事件内容。

### 2.3 复用分类

| 分类 | 对象 | 说明 |
|---|---|---|
| **A：满足许可义务后可复用** | thousand-lives 的 MIT 代码（纯函数、类型/调度/校验逻辑等） | 需保留 MIT 版权与许可声明，并补齐本项目 LICENSE/第三方声明；本报告仍建议先做数据适配或独立实现，避免结构耦合 |
| **B：参考设计思想，独立实现** | thousand-lives 的属性/条件/事件调度/成就模型；SillyTavern 的世界书定时激活、卡片校验、扩展清单；cultivation-world-simulator 的关系本体、独立身份/资源、确定性背景 NPC | 不复制受限制代码；只取设计约束，在自身类型与协议中独立实现 |
| **C：授权不明确，需进一步确认** | thousand-lives 事件文本、剧情资产、图片（README 只明确代码 MIT 与字体 OFL）；SillyTavern/CWS 的具体第三方依赖 | 不批量导入；先向作者/权利人确认并保留证据 |
| **D：与当前授权目标冲突，不建议直接复用** | SillyTavern 代码/默认内容、cultivation-world-simulator 代码/内容（AGPL/非商业-SA） | 未经项目所有者批准，不引入 AGPL 或非商业代码及内容 |

## 3. thousand-lives 源码研究

### 3.1 内容资产规模

按源码文本扫描内置 10 个剧本（`src/scenarios/*.ts`），统计事件 `summary`、`choices[].text`、`endings[].condition`；不计测试文件、非内置生成结果。结果：

| 剧本 | 属性数 | 开局数 | 本地事件 | 选项 | 结局 |
|---|---:|---:|---:|---:|---:|
| `xian` 缥缈仙途 | 3 | 3 | 186 | 483 | 28 |
| `book` 穿书 | 3 | 3 | 157 | 399 | 38 |
| `spy` 孤岛谍影 | 3 | 3 | 146 | 421 | 43 |
| `wuxia` 武侠 | 3 | 3 | 142 | 319 | 42 |
| `sanguo` 三国 | 3 | 3 | 134 | 281 | 32 |
| `wasteland` 末世 | 3 | 3 | 157 | 379 | 36 |
| `officialdom` 官场 | 3 | 3 | 157 | 386 | 50 |
| `scifi` 科幻 | 3 | 3 | 142 | 317 | 45 |
| `voyage` 大航海 | 3 | 3 | 135 | 285 | 33 |
| `liyuan` 梨园 | 3 | 3 | 140 | 311 | 48 |
| **合计** | 30 | 30 | **1,496** | **3,581** | **395** |

其他源码扫描指标：事件 `requires` 字段约 769 个、`requiresItem` 131 个、`once` 306 个、`minTurn` 1,094 个、`maxTurn` 72 个、`keyMoment` 129 个、`endTone` 82 个、`flagsSet` 149 个；内置事件未使用 `wildcard`（0）。这些是源码字段出现次数，不是运行期触发次数。

规模对照：本项目当前为 3 个内置世界、27 个普通事件、62 个选项、7 个隐藏分支；千世书的内容资产量约为普通事件的 55 倍、选项的 58 倍、结局的 56 倍。这个规模差距本身就是 C0-01 的主要证据，但不应直接等同于架构质量。

### 3.2 剧本协议与内容组织

核心文件：

- `src/scenarios/schema.ts`：Zod 定义 `attributeSchema`、`openingSchema`、`endingSchema`、`localEventSchema`、`localChoiceSchema`、`outcomeSchema`、`scenarioSchema`、`importScenarioSchema`。
- `src/scenarios/index.ts`：注册 10 个内置场景；`src/scenarios/xian.ts` 等大文件是实际事件库。
- `docs/scenario-format.md`：作者向字段/条件语法/导入说明（README 指向 schema 为最终规范）。

已确认的能力：

- **任意属性**：属性 key 为小写 ASCII 标识符，支持 `initial`、`max`、`deathBelow`、`decayPerTurn`、`ceiling`、`ceilingUnlocks`、`bands`；可以定义 3 个甚至更多自定义属性。对比本项目固定 `health/spirit/comprehension/mindset`，这是解决 C0-07 的最强参考。
- **开局身份**：`openings[].name/prompt/flag`；开局 flag 写入状态，用于门控事件/结局和属性上限解锁。
- **条件语法**：`src/engine/condition.ts` 解析 `maxTurns`、`has(flag)`、`!has(flag)`、`attr<=N`、`attr>=N` 及 `&` 连接；支持 `turn>=N` 伪属性。
- **事件门控/调度字段**：`requires`（条件表达式）、`requiresItem`、`minTurn`/`maxTurn`、`once`、`weight`、`keyMoment`、`wildcard`。
- **选项分支**：`choices[].effects` 或 `outcomes[]` 加权分支；可设置 `flagsSet/flagsClear/itemsGained/itemsLost/endTone`。作者手册明确 `effects` 与 `outcomes` 不应同时使用。
- **结局**：`condition/tone/epilogue/art/gen`；支持多条并列死亡结局和 salience（最具体条件优先）；`state.ts:127` 的 `checkEnding` 实现死亡/条件/最高回合择优。
- **成就/图鉴**：`engine/achievements.ts` 的 `computeAchievements` 为纯函数；`scenarios/achievementConfig.ts` 为 10 个场景配置 legend/clear/complete；`storage.ts` 的 ending log/stats 记录已见结局与统计。
- **AI 生成与导入**：`src/ai/generateScenario.ts` 分骨架/事件批处理，产出后经 `localEventSchema`/`importScenarioSchema` 校验，过滤未定义属性和非法 `requires`；`Home.tsx` 的 `onImport` 使用 `importScenarioSchema` 并拒绝内置 ID 冲突。

### 3.3 无 AI 的本地模式与调度

`src/engine/local.ts` 的 `pickLocalEvent` 是直接可借鉴的核心：

1. 以 `summary` 作为本局已见事件身份，`once` 防止重复；`fresh` 优先挑选未见事件。
2. 过滤 `minTurn/maxTurn`、`requiresItem`、`requires` 条件（条件非法时跳过，不崩溃）。
3. `keyMoment` 由 `isKeyMoment` 安排到命运节点；普通回合排除 keyMoment，关键回合优先。
4. 可用池从“新鲜+阶段符合”逐步放宽到“非 once”“任意事件”，保证有事件可选；事件池为空时由调用方 fallback 文本。
5. 权重不是裸 `weight`：`requiresItem` 乘 5、`requires` 乘 2、`wildcard` 乘 1.5，并叠加 `stageBias`（事件效应量级与回合进度匹配度）后的加权随机。
6. 没有正式的事件冷却字段；`once`/`minTurn/maxTurn`/已见 summary 是现有重复控制。多阶段链主要靠 `requires` + `flagsSet` + `requiresItem`，而非引擎链模型。

### 3.4 结局、成就、存档与 AI

- 结局条件取“满足条件中最具体”者；死亡结局先按死亡子句匹配，再在并列死亡基调中随机或确定性取一个（`checkEnding`）。
- 评级 `gradeRun` 为纯函数：属性归一化均值 ×0.5 + 存活回合比例 ×0.5，S–D 阈值固定；这为“评级应来自世界配置/可审计事实”提供了实现样例，但不是本项目必须采用的权重。
- 成就由 `computeAchievements` 从结局图鉴、累计统计和场景专属配置纯函数推导，不把场景 ID 写进引擎；场景专属成就由 `achievementConfig` 提供。
- 存档 `storage.ts`：`SAVE_VERSION=2`，`validateSaveGame` 校验 `v`/scenario/state/pendingTurn，旧非法存档返回 null；导出为 `{kind:'thousand-lives-save',version:1,game}`，可读裸 SaveGame JSON；有 localStorage 存档位、结局图鉴和 stats。
- 关键差异：`storage.ts:6-15` 的 `refreshBuiltin` 会把内置场景刷新到当前定义（只保留存档里的 `maxTurns`）。**这不是 A-04/A-05 的解决方案，反而与“固定历史内置内容”的目标相反**；不能照搬。
- 没有独立 NPC/关系实体：源码中未发现 NPC 管理、关系或自主演进系统；它是单主角事件叙事引擎。这使它不适合作为 NPC/世界演化参考，但对内容协议、调度和收集系统价值很高。
- AI 模式：`src/ai/turn.ts` 用 Zod 校验 AI 回合结构（choices、effects、flags、endTone、items、memory 等）；`src/ai/generateScenario.ts` 对 AI 生成剧本做 schema/属性门控校验；`src/ai/turnSource.ts` 把本地/AI 来源统一成 TurnSource。AI 模式可直接生成事件，**不经过本地 `localEvents` 池的 `requires` 过滤**，因此不构成 A-06 的等价校验方案；其 Zod 校验/错误兜底思路可借鉴。

### 3.5 内容生产与工程规模

- 40 个测试文件；10 个内置场景；约 111 个 `src` 顶层/子目录 TS/TSX 源文件；架构为 React + Vite + Zod。
- `src/scenarios/content-integrity.test.ts` 对每个内置场景检查：结局条件只引用已定义属性、事件 requires 只引用已定义属性、choice/outcome 效果键不越界、effects 与 outcomes 不同时使用、开局初始值不超上限、requiresItem 与 has(flag) 都有来源、narrative 不重复。这直接回应 C0-02 和部分 C0-03。
- AI 生成结果不是直接入正式资产：`generateScenario` 用 schema 分批生成并丢弃非法事件；这为 C4/C1 的“结构校验 + 内容审查”提供了流程样例。
- 事件文本/图片/字体授权见第 2 节；不得因为代码 MIT 而默认批量复制图片和剧本。

### 3.6 对本项目的结论

- thousand-lives 在**内容量、通用属性、条件表达、本地事件调度、事件/结局完整性测试、成就与图鉴**上显著领先本项目。
- 它不是完整模拟基座：没有独立 NPC/组织/世界演化，AI 模式与本地事件不是同一门控，存档只做基础校验和内置刷新，没有本项目 P1 的备份/损坏三态/runId/meta 事务。
- 对本项目最有价值的不是直接复制其 React 应用，而是把 **R-001–R-005** 的属性/条件/调度/完整性测试/成就模型拆成可迁移设计，按本项目规则适配。

## 4. SillyTavern 源码研究

### 4.1 运行框架与内容资产分离

SillyTavern 是 Node 服务端 + 浏览器前端的聊天运行框架；内容并非硬编码在引擎中：

- **角色内容**由角色卡提供；`src/character-card-parser.js` 支持 PNG tEXt chunk `chara`/`ccv3`；`src/endpoints/characters.js` 支持 `yaml/yml/json/png/charx/byaf` 导入和 PNG/JSON 导出，角色文件存于用户数据目录。
- **世界书**是 JSON 条目集合；`src/endpoints/worldinfo.js` 从用户目录读取/写入世界书；`public/scripts/world-info.js` 是通用匹配/激活引擎。
- **扩展**由目录中的 `manifest.json` + JS/CSS 声明；`src/endpoints/extensions.js` 从 Git 安装/更新扩展，`public/scripts/extensions.js` 统一加载并检查清单、依赖和加载顺序。
- **AI 供应商**是后端适配层；`src/endpoints/backends/chat-completions.js` 等统一处理 OpenAI/Claude/Gemini/Ollama/Kobold 等来源；模型配置和预设另存。

### 4.2 内容协议细节

- `src/validator/TavernCardValidator.js` 支持 V1/V2/V3：V1 要求 `name/description/personality/scenario/first_mes/mes_example`；V2 校验 `spec='chara_card_v2'`、`spec_version='2.0'`、`data` 字段及 `data.character_book`；V3 校验 `spec='chara_card_v3'` 和 3.x 版本。
- `src/character-card-parser.js` 写入 V2 `chara` 且尝试写入 V3 `ccv3`；V3 读取时优先于 V2。导出前会移除私有字段。
- 世界书条目（`public/scripts/world-info.js`）有 `key`、`keysecondary`、`selectiveLogic`、`scanDepth`、`caseSensitive`、`matchWholeWords`、`sticky`、`cooldown`、`delay`、`selective`、`position`、`insertion_order`、group、probability、recursion 等；扫描可按 `world_info_depth`、`world_info_budget`、`world_info_min_activations`、`world_info_recursive`、`world_info_max_recursion_steps` 控制。
- `WorldInfoTimedEffects`（`public/scripts/world-info.js:479` 起）实现 sticky/cooldown/delay；`delay` 在对话轮数不足时抑制；`sticky` 结束后可转入 cooldown；这正好是 C0-04 的成熟设计，但它作用于 prompt 世界书条目，不是游戏事件状态机。

### 4.3 扩展机制与安全边界

- 清单示例 `public/scripts/extensions/assets/manifest.json` 有 `display_name`、`loading_order`、`requires`、`optional`、`js`、`css`、`author`、`version`、`homePage`、`hooks`。
- `public/scripts/extensions.js` 的加载逻辑（约 533–622 行）读取 manifest，按 loading order 激活，并检查 `requires`、`dependencies`（含依赖存在/禁用检查）。
- `src/endpoints/extensions.js:92` 的安装接口通过 Git clone 扩展，支持 `global` 但要求管理员权限、只接受 HTTP(S)、使用 `sanitize-filename` 防目录名注入；安装后检查 manifest。
- 但扩展是安装在服务器/浏览器环境中的 JS，不是数据沙箱；`public/scripts/templates/thirdPartyExtensionWarning.html` 明确警告第三方扩展可能造成安全问题。对本项目而言，**不建议把任意 JS 扩展作为世界卡/事件包运行方式**。

### 4.4 AI 基础设施

- 多供应商适配：`src/endpoints/backends/chat-completions.js`、`text-completions.js`、`kobold.js`、`google-models.js`；供应商/模型兼容细节非常多。
- 上下文和 prompt：`public/scripts/PromptManager.js` 管理 prompt 条目、注入位置/深度/顺序/触发生成类型、token 计数；`src/tokenizers` 提供多种 tokenizer 模型；`public/scripts/world-info.js` 负责关键词/递归/预算/定时激活。
- 这套 AI 基础设施成熟，但与我们当前“无 AI 本地事件核心”方向不同；不应为了 AI 增强而引入整个运行框架。

### 4.5 产品/交互/部署

- 响应式 CSS：`public/style.css` 有多个 `@media` 断点（约 888、2505、2636、3731、6092、6316 行），包含 mobile/compact 样式。
- 部署/运行：Node 服务、Docker、Electron（`src/electron`）、远程/多用户目录；功能完整但系统复杂度远高于当前 Vite 纯前端范围。

### 4.6 对五个问题的直接回答

1. **运行框架与内容资产如何分离？** 服务端/前端只提供通用加载、提示、历史和供应商能力；角色卡、世界书、扩展和 AI 预设作为数据/目录内容加载。它是内容在“运行框架之外”的模式，但没有强制游戏规则层。
2. **哪些设计适合本项目世界卡/事件包？** 版本化角色卡/世界书内容、清单/加载顺序/依赖检查、世界书激活预算和 timed effects（作为设计参考），以及导入/导出校验体验；世界卡可保留数据化，不需要扩展 JS。
3. **哪些机制适合独立实现？** 卡片 schema 校验与导入/导出、世界书关键词/层级/预算/递归/定时激活、扩展清单和依赖/加载顺序（如果未来确有内容包）；不能用其 AGPL 代码。
4. **哪些过于复杂，不适合当前阶段？** 多供应商完整适配、PromptManager/多 tokenizer、扩展 Git 安装/更新与任意 JS 运行时、Electron/服务器部署、完整角色聊天 UI/主题系统。当前世界卡/事件系统应保持本地优先。
5. **本项目如何在不依赖 AI 的情况下形成类似内容生态？** 用数据化世界卡 + 可校验的事件/人物/规则数据 + 本地确定性调度 + 导入导出 + 内容验收 + 成就/图鉴；AI 只作为独立驱动增强，不成为内容加载或世界运行的必要条件。

## 5. cultivation-world-simulator 源码研究

### 5.1 实际工程规模与架构

- 376 个 Python 源文件、163 个测试文件；`src/classes` 下 50 余个动作类、关系/组织/地图/物品/事件/宗门系统。
- Vue 前端、Python 后端、WebSocket、Docker、桌面打包（`web`、`src/server`、`desktop`、`docker-compose.yml`）。
- 3 张 84×60 地图（`static/game_configs/maps/{classic,island_seas,mountain_frontier}/map.json`）；`static/game_configs` 约 980 行 CSV 配置，覆盖宗门、人物、物品、事件、世界观等。
- 单局保存为 JSON + 独立 SQLite 事件库（`src/sim/save/save_game.py`、`src/classes/event_storage.py`）。

### 5.2 实际存在的机制

| 能力 | 源码证据与实际实现 | 是否依赖 AI |
|---|---|---|
| NPC 自主行为/目标/决策 | `Avatar` 持有 `thinking`、`short_term_objective`、`long_term_objective`、`current_action`、`planned_actions`；`LLMAI.decide` 为所有待决策角色批量生成动作链；`actions.py:28` 直接调用 `llm_ai.decide` | **依赖 LLM**（正常模式）；测试模式返回空动作链 |
| 关系 | `relation.py` 有血缘/身份/师徒/恋人/结拜/计算关系；`RelationState` 有 friendliness 数值；`relation_delta_service.py` 支持 fixed/llm 两种模式；`relation_resolver.py` 调 LLM 生成关系变化 | **部分依赖 AI**；fixed 模式可确定性 |
| 记忆 | 没有独立 `memory` 字段；`EventStorage` 表示事件历史，支持 `EventMemoryScope.MAJOR/MINOR`、按角色/两人查询大事/小事；prompt context 使用 long/short objective、recent events 和 AI context | 历史存储可脱离 AI；**叙述/关系解析依赖 AI** |
| 世界时间 | `World.month_stamp`、`simulator_engine/finalizer.py` 每步 `+1` 月；有 annual 维护、宗门决策/思考周期 | 规则时间不依赖 AI；部分年度决策依赖 AI |
| 地图与空间 | `Map`/`Tile`/`Region`、84×60 地图、移动/距离/区域资源、POI、宗门领地；`known_regions` | 规则层不依赖 AI；NPC 选择移动目标由 LLM 决定 |
| 组织/门派 | `Sect` 有成员、等级、贡献、宗门决策/思想、宗门任务、宗门战争/外交；`Dynasty`、官阶系统；`official_rank.py` | 组织规则/战争/任务不依赖 AI；宗门决策/思想有 LLM 路径和 fallback |
| 资源/经济 | `MagicStone`、材料、物品、灵药/装备；`Prices` 按 realm 固定基础价和买卖倍率；区域 `population`/容量/月度增长；宗门有 `magic_stone` | 多数规则确定性；没有动态市场/粮价/银两经济模型 |
| 战斗/成长 | 50 余动作类、`CultivationProgress`、Technique、Root、境界突破、HP、寿元、装备/丹药/辅助/灵兽、宗门等级、官阶 | 由规则执行；动作选择依赖 LLM |
| 世界事件/涌现 | `EventManager`/`EventStorage`、`StoryEventService`、机会/冷却、秘境/拍卖/宗门事件、世界秘密、天道现象、背景 NPC、随机小事件 | 多种事件正文/决策依赖 LLM；背景 NPC 和部分机会/冷却确定性 |
| 持久化 | JSON 世界 + 角色/关系/事件/宗门/地图快照 + 独立 SQLite events.db；`save/load sections` | 不依赖 AI；没有严格版本兼容校验（见下） |

### 5.3 无 AI 能力与测试模式

- `docs/specs/rule-based-test-mode.md` 定义了 `test_mode`，目标是不调用真实 LLM 完成世界初始化、模拟循环、存档/读档与集成验证。`src/utils/llm/runtime_mode.py` 使用 `ContextVar`，`client.py:418/491` 在统一入口短路并提供 fallback/明确不支持。
- `src/utils/llm/test_mode_fallbacks.py` 对 `action_decision` 返回**空动作链**，对 `relation_resolver` 返回 `changed:false`，对 `story_teller` 返回空故事；对 `world_lore_*`、角色扮演生成等明确抛“不支持”。
- 结论：规则测试模式能防止真实 API 调用，**但不是完整的无 AI 游戏模式**：NPC 不会自主行动、关系/故事会退化；背景 NPC 事件确实不调用在线 LLM（`docs/specs/background-npc-system.md`、`systems/background_npc/service.py`），但它们是“只生成 Event、不改变状态”的配置模板。
- 因此“CWS 支持本地无 AI 完整游玩”是不成立的；它更依赖 LLM，不符合本项目 Local First 的方向。可借鉴的是**统一 LLM 网关 + 单局 run_config 作用域 + 明确不支持错误**的边界设计，而非照搬其模拟器。

### 5.4 可简化为确定性规则的设计

- 关系类型/互逆关系/关系数值与冷却（独立于 LLM 的固定 delta 模式）；
- 宗门/官阶/贡献/资源/人口/地图空间/行动冷却/机会冷却；
- 背景 NPC 预写模板的权重/冷却/身份过滤；
- 事件索引与大事/小事记忆查询（可用当前事件账本/分层记忆）。

不应简化掉的：

- NPC 自主策略决策、关系语义变化、宗门长期目标、自由对话、故事讲述；这些是 CWS 的主要体验来源，但也是 AI 依赖最高、成本最高的部分。

### 5.5 高成本/重复功能

- 376 个 Python 文件、163 个测试、完整地图/组织/宗门/官阶/经济/桌面打包维护成本高；与当前纯前端、世界卡、本地事件为核心的范围不匹配。
- 多数模拟能力与本项目已有 NPC/关系/事件/资源/存档存在重叠，但实现语言、数据模型和许可证都不同；**不建议集成 CWS**。

### 5.6 对 CWS 六个问题的直接回答

1. **哪些机制能在没有 AI 的情况下运行？** 地图/时间/区域人口增长、固定价格计算、动作冷却、机会冷却、背景 NPC 预写模板、大部分规则动作执行、事件存储和存档可以脱离 AI；但正常 NPC 自主决策依赖 LLM，规则测试模式会把 `action_decision` 退化为空动作链，因此不是完整的无 AI 世界。
2. **哪些依赖 AI 或特定运行环境？** NPC 行动决策、关系解析/语义变化、长期目标、故事叙述、宗门决策/思考、随机/故事事件、自定义内容生成、角色扮演对话；运行环境需要 Python 后端、WebSocket、模型服务，桌面版还需要额外打包环境。
3. **哪些设计可以简化为确定性规则？** 关系类型本体与固定 delta、官阶/宗门等级/贡献、资源/人口、行动/机会/背景 NPC 冷却、地图/区域约束、事件历史查询。这些可以作为独立规则原语设计，不应照搬其代码。
4. **哪些适合未来的通用模拟基座？** 多身份/多轨成长的结构思想、关系类型与可逆关系、机会/冷却、事件历史分层、确定性背景内容；但需最小化、数据化，并保持本项目 Local First。
5. **哪些策略性能/维护成本高？** 每个 NPC 每回合 LLM 决策、全量地图/宗门/人口/事件数据库、376 个 Python 源文件/163 个测试、前后端/Docker/桌面多端；这些不适合当前纯前端本地核心。
6. **哪些与本项目已有功能重复？** NPC/关系、事件历史、存档、社会状态、资源/成长；本项目已有世界卡、跨局成长、本地事件调度和 UI，CWS 的完整模拟器不应替换这些。

## 6. 功能对照矩阵与 C0 问题对应

### 6.1 功能与架构对照

缩写：本项目 `S`；thousand-lives `T`；SillyTavern `St`；cultivation-world-simulator `C`。

| 能力 | 本项目当前实现 | thousand-lives 实际实现 | SillyTavern 实际实现 | CWS 实际实现 | 借鉴/许可结论 |
|---|---|---|---|---|---|
| 世界卡 | `WorldModule` schema v2 + 校验 + 快照 + 编辑器 | scenario JSON + custom 场景导入/导出存档；无 world card 版本化/快照 | 角色卡 V1–V3 + character_book；世界书独立文件 | 地图/CSV 固定配置，无通用 world card | T 的任意属性/条件值得适配；St 仅设计；C 不直接采用 |
| 属性系统 | 固定四维 `health/spirit/comprehension/mindset` | 任意 key、max、deathBelow、decay、ceiling、bands（`scenario/schema.ts`） | 世界书不是角色属性系统 | 修为/道心/寿元等多维 + 根骨/功法/境界等 | T 是最直接参考；C 的属性远超我们范围且许可受限 |
| 资源系统 | flags + society 两指标；无资源表 | 任意属性可近似资源 + inventory 物品集合 | 无游戏经济资源 | 灵石/材料/物品/丹药/人口/价格表；无动态粮价市场 | T 可先用于数值资源；C 只作设计参考 |
| 成长系统 | 单一 `realmIndex` + `setStage` + 修仙突破 | 多属性 bands/ceilingUnlocks；没有固定 realmIndex | 无 | 多维度境界/功法/宗门等级/官阶/技能 | T 的属性成长模型可借鉴；C 的独立轨道可借鉴但许可为 B |
| 行动系统 | 事件 choice + 固定 free-action 规则；世界卡无行动定义 | 本地事件 choices + AI 自由行动 | 聊天消息，不是游戏动作 | 50+ 规则动作类（移动/修炼/宗门/战斗等） | T 的本地选项可参考；C 的动作类规模过大 |
| 条件解释 | 白名单结构化字段（minRealm/stats/flags 等） | 字符串 DSL（attr/flags/maxTurns/turn，&）；`condition.ts` | 世界书关键词/selective/递归/预算 | 代码/CSV/条件逻辑 | T 的 DSL 可作 C1 作者输入；不要直接替换本项目类型校验 |
| 效果执行 | `ChoiceEffect` whitelist；runtime clamp | `effects` record + flags/items/outcomes/endTone | 世界书 prompt 注入，不是游戏结算 | 动作类规则/资源/关系/事件操作 | T 的效果/outcomes 可参考；C 不引入 |
| 事件调度 | 本地权重/条件/once/最近避重/fallback；API 不受本地门控 | `pickLocalEvent` 新鲜/阶段/门控/权重/关键回合/逐步降级 | 世界书 sticky/cooldown/delay/递归/预算；非游戏事件 | 月度 phase、机会冷却、行动冷却、背景 NPC 冷却、随机事件 | 调度设计 T/St/C 都有可借鉴；T 最贴近本地事件 |
| 剧情链 | flags + requirement；无显式 chain | requires/flags/requiresItem/outcomes/keyMoment；无统一 chain 引擎 | 递归世界书/outlet/递归延迟；非剧情链 | 宗门/关系/事件历史；无预设事件链模型 | T 的 flags/requires 链模型值得 C2 参考 |
| NPC | 修仙 NPC 年度演化；P2 静态 NPC | 单主角叙事，未发现独立 NPC/关系系统 | 聊天角色卡，不是世界 NPC | 完整 Avatar/NPC 动作/关系/目标/事件记忆/社会身份 | C 最完整但依赖 AI 且非商业许可；参考关系/身份模型 |
| 社会关系 | NPC affinity、relationships；有限 | 未见独立关系系统 | 用户角色卡/聊天关系，不是模拟关系 | 血缘/师徒/恋人/结拜/好友/仇敌 + friendliness | T 不适用；C 关系本体可作 B 级设计 |
| 世界演化 | 修仙年度演化，其他系统静态；无地图/组织 | 无世界实体，只有单主角时间线 | 无游戏世界 | 时间/地图/宗门/王朝/人口/天地异象/世界秘密/机会/战争 | C 最丰富但高成本；T/St 不适合 |
| 成就 | 无 | `computeAchievements` + 10 场景专属 + 累计统计 + 图鉴 | 无游戏成就 | 排名/宗门记录等，未见同类成就系统 | T 是直接设计参考；R-P2/P3 |
| 结局 | 常规生命/寿终/阶段 + hiddenBranches | 条件表达式结局 + salience + epilogue；395 个 | 无游戏结局 | 角色死亡/世界持续，无统一结局页 | T 最值得借鉴；C 不是游戏结局系统 |
| 跨局成长 | 天赋/装备/合成/奖励/携带 + meta 跨局 | 收集、成就、结局图鉴、存档位；无天赋/装备携带 | 角色/预设/扩展，不是跨局游戏成长 | 无跨局 meta（单世界持续模拟） | 本项目已有核心优势；T 只补收集/成就 |
| 存档 | 版本信封/备份/损坏三态/runId/快照/奖励事务 | localStorage、存档位、导出导入、v2 校验；内置刷新 | 用户目录文件/聊天/服务器状态 | JSON + SQLite 事件库；版本兼容检查很弱 | 本项目 P1 强于 T/C；不可为了借鉴回退 |
| AI 接入 | 可选 ApiDriver，失败回退本地 | 24 家供应商/AI 生成剧本/与本地模式并存 | 多供应商/PromptManager/世界书/多模态 | 几乎所有 NPC 决策/关系/故事依赖 LLM；测试模式只做集成 | T 可参考本地/AI 分离和校验；St 过重；C 不符合 Local First |
| 内容编辑器 | 世界编辑器 + JSON 导入预览/复制/导出 | 导入剧本 JSON + AI 生成；无完整世界编辑器 | 角色卡/世界书编辑 UI + 扩展管理 | 通过 Web/API 管理自定义内容，非世界卡编辑器 | T 的 AI 生成管线可借鉴；St 的无代码编辑体验参考 |
| 模组管理 | 世界级 dependencies；无事件包/运行时插件 | 自定义 scenario 列表；无包依赖 | 扩展 Git 安装/更新/manifest 依赖 + 任意 JS | 地图/自定义内容/资源注册；无通用模组协议 | 世界卡可借鉴 T 场景；St 扩展机制不直接采用 |
| 自适应 UI | 纯前端 UI，已有移动端样式/测试 | React UI，未在 R0 运行验证具体响应式 | 明确多断点 CSS/Electron/Docker | Vue 前端 + Electron/Docker | 参考交互模式，不引入框架 |
| 客户端分发 | Vite 静态站点，无后端 | Vite 静态站点 | Node 服务/Docker/Electron | Python 后端 + Vue + Docker/桌面 | 本项目保持纯前端静态分发优势 |

### 6.2 C0 问题对应表

| C0 问题 | thousand-lives | SillyTavern | CWS | 对本项目结论 |
|---|---|---|---|---|
| A-04/A-05 快照/内容版本复现 | 无冻结 solution；`refreshBuiltin` 主动刷新内置内容 | 卡片/世界书文件读取，但无“单局冻结”游戏状态语义 | JSON + SQLite 事件库，版本兼容仅 JSON 可读 | **没有成熟可复用实现**；保持本项目 P1/P2 方向，A-04/A-05 需自行处理 |
| A-06 AI 事件与本地规则一致 | AI 回合 Zod 校验 + 生成剧本 schema，但 AI 事件不经过 local events 门控 | 世界书/提示与聊天内容分离，无游戏规则层 | 统一 LLM 网关、test_mode fallback、拒绝未支持能力；但 action_decision 返回空动作 | **无等价事件门控方案**；CWS 的集中网关/显式 fallback 思路可独立借鉴 |
| C0-01 小事件池/重复游玩 | **强**：10 个场景、1496 事件、395 结局、本地模式 | 世界书/卡库提供内容管理，不是事件玩法池 | 内容多但由 LLM 驱动，本地玩不完整 | T 是主要参考；不能直接复制事件内容 |
| C0-02 标记与后续关联 | **强**：requires/flags/items/outcomes + content-integrity 测试 | 世界书递归/关键词关联，不是故事 flag 系统 | 关系/宗门/事件历史丰富，但代码许可受限 | T 的 flag/requires/校验测试 + CWS 的历史/关系设计可参考 |
| C0-03 隐藏剧情可发现性 | keyMoment、requiresItem 权重、stage bias、局部 fallback | 世界书递归/预算/优先级，不是游戏隐藏路线 | 机会/世界秘密/背景 NPC/宗门事件提供发现机制 | T 最贴近；CWS 只作设计 |
| C0-04 冷却/延迟/优先级/互斥/链 | minTurn/maxTurn/once/keyMoment/权重/条件；无正式 cooldown/delay/chain | **强**：世界书条目 sticky/cooldown/delay/递归/预算；非游戏事件 | 行动 cooldown、机会 cooldown、背景 NPC 冷却、年度 phase | 设计参考多个；本项目尚无事件字段，需 C2 最小化实现 |
| C0-07 属性/资源/独立身份/多成长轨道 | 任意属性 + max/ceiling/bands/deathBelow/decay；items；无独立社会身份 | 无游戏属性体系 | 修为/官阶/宗门等级/贡献/灵石/人口/关系等多轨；高成本 | T 的属性模型可独立适配；C 只作设计参考；不可直接复用 |

## 7. thousand-lives 剧本适配可行性

### 7.1 字段映射

| 源字段（thousand-lives） | 目标（本项目） | 转换方式 | 信息损失 | 是否需扩展引擎 |
|---|---|---|---|---|
| `id` | `WorldModule.id` | 直接映射；内置/自定义 ID 冲突需改新 ID | 源无本项目世界级依赖 | 否 |
| `title` | `WorldModule.name` | 直接 | 无 | 否 |
| `genre` | 无对应字段 | 建议写入描述/标签；当前会丢失 | 有 | 可选扩展 |
| `intro` | `description`/`background` | 拆分或放入 description/background | intro/description 语义合并 | 否 |
| `systemPrompt` | `background`/`lorebook` | 作为背景/世界书文本；不是原始系统提示 | AI 提示语义弱化 | 可选 AI 适配 |
| `attributes[]`（key/name/initial/max/deathBelow/decay/ceiling/ceilingUnlocks/bands） | `attributes[]` + `initialStats`（仅 3–4 固定 key） | 只改标签/初始值；新 key/max/death/ceiling/bands 需要引擎扩展 | 大量：任意属性/上限/衰减/死亡/状态带/解锁 | **是**（P3.1-C 核心） |
| `openings[]`（name/prompt/flag） | `traits`/`startingFlags`/`playerName` | 只能近似开局身份；多个可选开局无法保留 | 多开局选择/身份 prompt/flag 语义丢失 | **是** |
| `turnUnit` | `TimeUnit` 全局枚举 | `天/年/载/章` 无法无损映射到 week/month/quarter/year | 语义丢失 | **是** |
| `maxTurns` | 无 | 可用寿命/阶段近似，但不等价 | 无固定回合终点 | **是** |
| `ambitions` | 无 | 无直接对应 | 丢失 | 可选扩展 |
| `endings[]`（condition/tone/epilogue/art/gen） | `hiddenBranches[]`（requirement/ending immediate） | 简单属性/flags 条件可为 requirement；salience/epilogue/语气/美术/多条成就会被丢失或改变 | 大量语义丢失 | **是**（结局引擎/内容元数据） |
| `localEvents[].narrative` | `eventPool[].narration` | 直接 | 无 | 否 |
| `localEvents[].summary` | `eventPool[].title` 或生成 `id` | summary 在源中兼作唯一身份/once 键，本项目需要稳定 event ID | 语义不完全等价 | 需适配器生成 ID |
| `localEvents[].choices[]` | event `choices[]` | text/effects 可映射；reaction 无对应 | reaction 丢失 | 可选扩展 |
| `choices[].effects` | `ChoiceEffect.stats` 等 | 仅固定四维数值可映射；任意属性/资源不可 | 新属性/资源丢失 | **是**（属性/资源模型） |
| `choices[].outcomes[]` | `ChoiceEffect` 单分支 | 无加权结果分支；若强行取首个分支会改变语义 | 巨大概率/分支语义丢失 | **是** |
| `flagsSet/flagsClear` | `ChoiceEffect.setFlag(s)` / `flags` | set 可映射；clear 无现成字段；需要扩展 | 删除标记能力丢失 | **是**（clear 支持） |
| `requires` 条件字符串 | `event.requirement`/`requiredFlag` | 简单 `attr cmp` 可转 fixed stats；`turn`/任意属性/组合语义不同 | 部分/大量 | **是**（条件模型/属性映射） |
| `requiresItem`/`itemsGained`/`itemsLost` | 无物品栏 | 只能以 flags 作一次性近似；无数量/背包 | 全量丢失 | **是**（物品系统） |
| `minTurn/maxTurn` | 无 | 当前没有回合区间字段（项目有年份/月份，但语义不同） | 丢失 | **是**（回合/时间调度） |
| `once` | `ScenarioEvent.once` | 直接映射，但源按 summary 身份、本项目按 event ID | 需保证 summary/ID 一一对应 | 适配器 |
| `weight` | `ScenarioEvent.weight` | 直接映射；源有 stageBias/requires 权重增强 | 权重语义不完整 | **是**（可选调度增强） |
| `keyMoment/wildcard` | 无 | 只能按权重/available 近似；关键回合/乱入语义丢失 | 丢失 | **是** |
| `choices[].endTone` | 无 | 源可强制结局基调；本项目只有 hiddenBranches immediate | 丢失 | **是** |
| `achievements`/场景专属成就 | 无 | 无成就系统；可未来 C5 借鉴 | 当前不映射 | **是**（未来） |
| `art/gen/gen` 等 | 无 | 纯内容/图片资产；本项目无此字段 | 丢失 | 可选（不优先） |
| 存档 `mode/local`、本地 A/B | 本项目本地驱动/API 驱动 | 概念相近，但状态形状与调度语义不同 | 需适配器 | 部分 |

### 7.2 适配结论

- **可以直接映射**：`id`、`title`、`intro`（作为背景/描述）、`localEvents[].narrative`、基础选项 label/outcome 文本；`once`/`weight` 可在保证稳定 ID 后映射。
- **可以通过适配器转换**：部分 `localEvents[].choices[].effects`（仅固定四维）、简单 `requires`（属性比较/flags）、`requiresItem` 以 flags 近似、`summary` 转 event ID/title；转换需记录信息损失和来源。
- **需要扩展本项目规则**：任意属性 key、`max/deathBelow/decay/ceiling/bands`、多开局身份、`maxTurns`、`openings[].flag`、`outcomes[]` 加权分支、`itemsGained/itemsLost`、`minTurn/maxTurn`、`keyMoment/wildcard`、`endTone`、salience 多结局、`flagsClear`、成就/结局元数据。
- **无法无损转换**：通用属性体系、多结局择优/epilogue、物品栏与加权结果分支、AI 游玩中的自由生成语义、美术/配图关联、成就/结局收集语义；即使引擎能力补齐，也需要重新设计内容语义。
- **授权需要单独确认**：event/scenario 文本和图片（README 只明确代码 MIT 与字体 OFL）；在作者确认前不批量导入，不将“能解析 JSON”当作“可合法/无损复用”。
- **窄范围可适配**：`title/intro/background`、部分 `localEvents` 叙述、2–4 个固定属性值、简单 `effects`、`once`、`weight`、基础 flags 可以转为当前世界卡子集，但要做 ID 生成、属性映射、文本审查和（若保留）授权声明。
- **无损适配不可行**：通用属性、max/deathBelow/decay/ceiling/bands、openings、turnUnit/maxTurns、多结局 salience/epilogue、outcomes 加权、items、minTurn/maxTurn、keyMoment/wildcard、endTone、achievements 都不能完整表达；需要 P3.1-C 的属性/条件/结局/事件调度能力，且部分本体需要新的内容模型。
- **不建议现在编写适配器**：当前 27 事件的世界卡规模虽小，但先编写适配器会把千世书的语义塞进不支持的固定四维模型，造成不可审计的信息损失；应先完成 C0/C1 与 P3.1-C 的目标能力。
- **内容复用判断**：千世书 1,496 个事件、3,581 个选项、395 个结局在规模和本地调度上非常有吸引力；但代码 MIT/字体 OFL、事件文本/图片授权需确认，且语义适配成本高。建议先做**一个或几个内容主题的合法试点**（经项目所有者批准），而不是批量导入。

## 8. 技术复用候选清单

以下为候选建议，不是已批准或已实施事项。优先级按 R-P0/R-P1/R-P2/R-P3/Deferred 记录，不给未经验证的工期。

### R-001：通用属性/上限/状态带模型

- **名称**：通用数值属性模型（任意 key、max、deathBelow、decay、ceiling/ceilingUnlocks、bands）。
- **来源**：thousand-lives，commit `09c1ee691bc878cc3ba174e7b461db41097719a7`；`src/scenarios/schema.ts`（attributeSchema）、`src/engine/state.ts`（effectiveCeiling/clampEffects/decayEffects）。
- **许可证**：MIT（保留声明；字体不涉及）。
- **解决问题**：C0-07、A-01/A-02；当前固定四维、固定 0–100、无资源/上限/状态带。
- **与现有模块关系**：替代/扩展 `Stats`、`ChoiceEffect.stats`、`ChoiceRequirement.stats`、`world-schema` 属性校验、`save` 解码、UI 属性栏。
- **建议复用方式**：数据适配 + 独立实现；不直接改本项目类型。
- **前置条件**：P3.1-C 属性适配器设计、旧档/旧卡迁移方案、项目 LICENSE 与 MIT 声明。
- **预计涉及模块**：`types.ts`、`attributes.ts`、`rules.ts`、`world-schema.ts`、`world-module.ts`、`engine.ts`、`free-action.ts`、`ranking.ts`、`save.ts`、UI。
- **测试要求**：任意属性、上下限/死亡/衰减/解锁、旧四维迁移、随机与固定预期测试。
- **兼容性风险**：高（存档、世界卡 schema、所有固定属性消费者）；需要版本迁移，不能直接替换。
- **维护成本**：中高。
- **优先级**：**R-P1**（直接服务 P3.1-C，且被 C0-07 证明）。

### R-002：条件表达式与结局择优模型

- **名称**：类型化条件/结局 salience 方案。
- **来源**：thousand-lives，commit `09c1ee691bc878cc3ba174e7b461db41097719a7`；`src/engine/condition.ts`（`parseCondition`/`evalCondition`/`conditionImplies`）、`src/engine/state.ts`（`checkEnding`/`regionCoveredBy`）。
- **许可证**：MIT。
- **解决问题**：C0-04（条件/优先级）、结局条件冲突和隐藏分支可发现性。
- **与现有模块关系**：`world-rules.ts`、`world-schema.ts`、`engine.checkEnding`、`ranking.ts`。
- **建议复用方式**：独立实现/数据适配；其字符串 DSL 可作为 C1 作者格式参考，不建议直接把字符串作为核心类型。
- **前置条件**：C1 条件清单、C2 事件链/互斥需求。
- **涉及模块**：条件类型、世界卡 schema、`world-rules`、`engine`、内容验收。
- **测试要求**：条件语法/非法输入/最具体结局/并列死亡/递归边界。
- **兼容性风险**：中；现有结构化条件需并存/迁移。
- **维护成本**：中。
- **优先级**：**R-P2**（结构和内容成熟后）。

### R-003：本地事件调度与路线可发现性

- **名称**：`pickLocalEvent` 的新鲜/once/阶段/权重/关键节点/渐进降级策略。
- **来源**：thousand-lives，commit `09c1ee691bc878cc3ba174e7b461db41097719a7`；`src/engine/local.ts`（`pickLocalEvent`/`localTurn`）、`src/engine/condition.ts`、`src/engine/keymoment.ts`（`isKeyMoment`）。
- **许可证**：MIT。
- **解决问题**：C0-01、C0-03、C0-04 的本地事件重复与关键路线可见性。
- **与现有模块关系**：`local-driver.ts`、`types.ts`、`world-module.ts`、`world-schema.ts`、C1/C2 内容规范。
- **建议复用方式**：独立实现（调度策略可适配；不照搬 summary 作为 ID）。
- **前置条件**：C0 审计结论、C1/C2 内容规则、本项目稳定 event ID/flag 体系。
- **涉及模块**：本地驱动、事件模型、世界卡字段/校验、内容测试。
- **测试要求**：固定种子、条件/once/关键节点/fallback、正常路线、重复率。
- **兼容性风险**：中；改变事件分布会影响内容路线。
- **维护成本**：中。
- **优先级**：**R-P2**（内容线优先参考）。

### R-004：内容 schema 校验、完整性和 AI 生成契约

- **名称**：内容/后果引用完整性测试与分批 AI 生成校验流程。
- **来源**：thousand-lives，commit `09c1ee691bc878cc3ba174e7b461db41097719a7`；`src/scenarios/content-integrity.test.ts`、`src/scenarios/schema.ts`（`scenarioSchema`/`importScenarioSchema`）、`src/ai/generateScenario.ts`、`src/ai/turn.ts`（`turnResultSchema`/`parseTurnResult`）。
- **许可证**：MIT（不采用其 Zod 依赖）。
- **解决问题**：C0-02、C0-03、C0-H；当前缺少作者向校验材料、死 flag/来源检查和 AI 内容校验契约。
- **与现有模块关系**：`world-schema.ts`、`world-module.ts`、计划中的 C1 内容规范、P3.1-B 测试。
- **建议复用方式**：独立实现/流程参考；C1 写成作者清单，不新增 zod 依赖。
- **前置条件**：C0/C1；项目类型体系确定。
- **涉及模块**：world-schema、测试、C1 文档、AI 辅助生产流程。
- **测试要求**：坏条件/缺引用/重复 ID/无来源 flag/无消费者 flag/非法效果/正常路线。
- **兼容性风险**：低到中（仅工具/校验；不要把旧卡一律判死）。
- **维护成本**：中。
- **优先级**：**R-P1**（对 C1/C4 直接降本，且不依赖引擎重构）。

### R-005：成就、图鉴与结局收集

- **名称**：成就/结局图鉴/统计模型。
- **来源**：thousand-lives，commit `09c1ee691bc878cc3ba174e7b461db41097719a7`；`src/engine/achievements.ts`（`computeAchievements`）、`src/scenarios/achievementConfig.ts`（`achievementConfig`）、`src/storage.ts`（`recordEnding`/`readEndingLog`）。
- **许可证**：MIT（事件/场景内容另见第 2 节）。
- **解决问题**：C0 之后的重复游玩与长期目标缺少；C0-01 的收集驱动。
- **与现有模块关系**：meta/奖励/UI；C5。
- **建议复用方式**：数据适配/独立实现。
- **前置条件**：C3 内容、P5 跨世界成长规则、奖励幂等约束。
- **涉及模块**：meta/UI/内容资产、保留现有 P1 队列与幂等。
- **测试要求**：成就幂等、重复领取、旧 meta 迁移、正常路线可达。
- **兼容性风险**：中高（涉及 meta/内容资产）；不要破坏 P1 事务。
- **维护成本**：中。
- **优先级**：**R-P2**（内容收集成熟后）。

### R-006：世界书定时激活设计（SillyTavern）

- **名称**：sticky/cooldown/delay/递归/预算/分组评分的定时激活模型。
- **来源**：SillyTavern，commit `82b64a45c34facbc98ff4b9f33c067d3ccab6a17`；`public/scripts/world-info.js:479-730`（`WorldInfoTimedEffects`）；激活阶段相关 `sticky/cooldown/delay` 逻辑同文件。
- **许可证**：AGPL-3.0；**仅参考设计，不复制代码**。
- **解决问题**：C0-04 的事件冷却/延迟字段缺口（作为设计类比）。
- **与现有模块关系**：未来 `local-driver`/事件调度/世界书激活。
- **建议复用方式**：独立实现最小事件冷却/延迟原语；不把世界书 prompter 逻辑整体带入游戏引擎。
- **前置条件**：C2 内容设计证明需要；C1 定义内容语义。
- **涉及模块**：事件模型、world schema、local-driver、测试。
- **测试要求**：sticky/cooldown/delay 的边界、存档恢复、时间线确定性。
- **兼容性风险**：中；可能改变内容频率和难度。
- **维护成本**：中。
- **优先级**：**R-P2**（若 C2 需要，先独立实现）。

### R-007：角色卡/世界书外部格式互操作

- **名称**：SillyTavern V1–V3 卡与 character_book/world info 导入映射。
- **来源**：SillyTavern，commit `82b64a45c34facbc98ff4b9f33c067d3ccab6a17`；`src/validator/TavernCardValidator.js`（`validateV1/V2/V3`）、`src/character-card-parser.js`（`read`/`write`/`parse`）、`src/endpoints/characters.js`（`importFromJson`/端点导出）、`public/scripts/world-info.js`。
- **许可证**：AGPL-3.0；仅参考设计。
- **解决问题**：外部内容导入兼容；当前 P2 已有旧版/SillyTavern 基础适配，但可扩展世界书字段/激活语义。
- **与现有模块关系**：`world-module.ts`、`world-schema.ts`、世界编辑器。
- **建议复用方式**：独立实现适配器；不复制 AGPL 代码。
- **前置条件**：P2 适配器与来源/许可证元数据；确认不需要聊天角色卡语义。
- **涉及模块**：导入/校验/编辑器/来源记录。
- **测试要求**：V1/V2/V3、character_book、坏卡、ID/version/许可证字段。
- **兼容性风险**：中；语义（世界书关键词 vs 游戏卡）差异大。
- **维护成本**：中。
- **优先级**：**R-P3**（长期内容生态；当前不急需）。

### R-008：独立身份/资源/关系的游戏化模型（CWS）

- **名称**：多重身份、官阶/宗门等级/贡献、资源、关系本体。
- **来源**：cultivation-world-simulator，commit `471fe745e7c3d582048d647257c74ae566cd235f`；`src/classes/core/avatar/core.py:85-120`、`official_rank.py`、`sect_ranks.py`、`relation/relation.py`、`relation_delta_service.py`、`environment/region.py`。
- **许可证**：CC BY-NC-SA 4.0；**仅参考设计，不复用代码/内容**。
- **解决问题**：C0-07 的独立身份/资源/多轨成长；F 类假设世界。
- **与现有模块关系**：未来属性/身份/资源/NPC 系统；P3/P5。
- **建议复用方式**：独立实现最小模型；不引入其代码/数据。
- **前置条件**：C0/C1 证明需求；P3 规则解耦；跨世界成长协议。
- **涉及模块**：types、society、rank、meta、world schema、UI。
- **测试要求**：身份与战斗/成长独立、旧档迁移、社会倍率独立。
- **兼容性风险**：高；不改现在实现。
- **维护成本**：中高。
- **优先级**：**R-P3**（长期架构，当前只作为设计参考）。

### R-009：确定性背景 NPC/机会冷却设计（CWS）

- **名称**：背景板 NPC 预写模板、冷却、机会/行动冷却。
- **来源**：cultivation-world-simulator，commit `471fe745e7c3d582048d647257c74ae566cd235f`；`src/systems/background_npc/service.py`（背景 NPC 服务）、`docs/specs/background-npc-system.md`、`src/systems/opportunity/manager.py`/`phases.py`/`config.py`、`src/classes/action/cooldown.py`（`cooldown_action`）。
- **许可证**：CC BY-NC-SA 4.0；仅参考设计。
- **解决问题**：C0-04 的冷却/事件节奏，C0-01 的日常内容密度。
- **与现有模块关系**：local-driver、NPC/事件内容；未来内容线。
- **建议复用方式**：独立实现；不复制代码。
- **前置条件**：C1/C2；内容验收；许可审查。
- **涉及模块**：本地调度、NPC/事件模型、测试。
- **测试要求**：无状态副作用/冷却、固定种子、存档。
- **兼容性风险**：低到中。
- **维护成本**：中。
- **优先级**：**R-P3**。

### R-010：千世书事件内容试点适配

- **名称**：少量千世书本地事件/结局到本项目世界卡的内容试点。
- **来源**：thousand-lives，commit `09c1ee691bc878cc3ba174e7b461db41097719a7`；`src/scenarios/*.ts`（`localEvents`/`endings`/`attributes`）、`docs/scenario-format.md`。
- **许可证**：代码 MIT；事件文本/图片授权需作者确认（C）；字体 OFL 与本项目暂不使用。
- **解决问题**：C0-01 内容量不足、C0-03 路线丰富度；验证内容迁移成本。
- **与现有模块关系**：世界卡、事件/结局/内容验收；不进入 engine 核心。
- **建议复用方式**：数据适配/人工改写试点；不批量导入。
- **前置条件**：作者/权利人许可；P3.1-C 的属性/结局/事件能力；C1 验收清单；C0/C1 批准。
- **涉及模块**：world schema/world module、内容测试、世界编辑器。
- **测试要求**：来源记录、许可保留、正常路线、结构与语义不丢失评估。
- **兼容性风险**：中高（语义、许可、内容质量）。
- **维护成本**：高。
- **优先级**：**Deferred**（待授权和能力准备后）。

## 9. 通用模拟基座架构建议

1. **引擎与世界内容解耦**：保持 `WorldState`、规则执行、内容定义、世界卡协议、UI、AI 驱动分层；内容包只声明数据与规则原语，不执行任意引擎代码。当前 `WorldModule` + `world-schema` + `WorldSnapshot` 是正确的边界，下一步应扩展“通用属性/资源/条件”原语，而不是把千世书/CWS 的整个运行时引入。
2. **有限规则原语**：数值属性/资源、阶段/身份、flag、物品、条件、效果、事件调度、关系、组织结构、世界状态、结局/评级配置。用类型化的有限原语表达题材，而不是 DSL/脚本运行时。千世书的 `condition.ts` 说明字符串条件可用于作者接口，但核心内部应保留结构化类型与校验。
3. **创作者零代码**：世界卡 JSON + 预览/校验/试玩/固定种子验收；作者文档、参考事件、反例、ID/引用规则；`world-editor` 只处理数据，不加载任意 JS。
4. **外部协议适配在边界**：SillyTavern 卡、千世书剧本、未来其他内容包使用独立适配器/来源记录，不把外部字段塞进核心协议；适配器必须报告信息损失与授权来源，不污染 `WorldModule`。
5. **内容包版本/依赖/冲突**：保留现有 `schemaVersion`/`contentVersion`/`dependencies` 基础；后续如需事件包，采用单一权威数据清单、显式依赖/版本/冲突检测与来源记录；当前不引入数据库、后端或代码插件系统。
6. **AI 可选**：规则/事件/存档/奖励完全不依赖 AI；AI 只通过驱动接口参与意图解析/叙事/内容草案。外部内容（事件、角色、世界书）必须经过结构与规则校验；AI 内容不能跳过本地条件/知识边界。CWS 的 `test_mode` 说明“单局运行语义 + 统一 LLM 网关 + 明确不支持”值得参考，但当前无 AI 本地游戏不能靠空动作链。
7. **跨世界成长独立**：P1 的 `runId`、奖励队列、meta 和 P2 的世界快照保持独立；跨世界天赋/装备映射应由显式世界属性映射与来源记录决定，不能用任一参考项目的全局状态替代。
8. **跨平台**：保持纯前端核心、静态 Vite 构建、无服务器依赖；未来客户端可作为壳/打包层，不反向依赖 Node/Python 服务。SillyTavern/CWS 的服务端/桌面架构不适合作为当前基座。
9. **已有基础设施不要重造**：P1 的版本信封/备份/损坏三态/奖励幂等、P2 的世界卡校验/快照/世界编辑器、P3.1-A/B 的依赖审计与固定种子测试已经优于参考项目的对应部分；应复用这些，而不是换成千世书 localStorage 或 CWS JSON+SQLite。

## 10. 不建议采用的方案及原因

- **直接合并 SillyTavern 代码或默认内容**：AGPL-3.0 网络 copyleft 与当前 MIT 授权目标冲突；其多供应商/PromptManager/扩展运行时/服务器部署远超当前本地优先范围。
- **把任意 JS 扩展作为世界卡/事件包运行方式**：SillyTavern 扩展有安装/更新和权限警告，但本质是服务器/浏览器任意代码；这与“纯 JSON 内容、无脚本运行时、可审计”的项目方向冲突。可参考 manifest/依赖设计，不做 JS 插件运行时。
- **直接采用 CWS 代码或内容**：CC BY-NC-SA 4.0 非商业且相同方式共享；其 376 个 Python 源文件、163 个测试、全 NPC LLM 驱动、地图/宗门/事件数据库成本高；与本项目本地优先/纯前端/世界卡方向不一致。
- **照搬千世书完整应用/依赖**：其 React/Zod/服务端内容不适合当前 vanilla TS + Vite 架构；代码虽 MIT，但事件文本/图片授权需确认；`refreshBuiltin` 自动刷新内置内容的策略与本项目 A-04 冻结快照方向冲突。可借鉴但不整体移植。
- **在 C1/C2 前直接做千世书剧本适配器或批量导入事件**：当前固定四维/固定结局/无 outcomes/items/minTurn 等语义会大量丢失；“能读入文本”不等于游戏体验等价。
- **把千世书的 summary 作为本项目事件 ID、把它的 `maxTurns` 当作本项目生命周期**：两者语义不同；会破坏现有事件 ID、快照、存档与内容验收。
- **为了功能对齐引入 ECS、通用 DSL、脚本引擎、数据库或后端**：当前 C0 证据不支持这些规模；先以最小规则原语和内容规范验证。

## 11. 对 P3.1-C、C1、C2 等后续阶段的建议

### P3.1-C（属性/成长/规则解耦，未开始）

- C0-07 与 A-01–A-03 是最高优先级的引擎债务；参考 R-001 的属性模型和 R-002 的条件/结局模型，但设计应保持类型安全和旧档迁移，不引入 ECharts/React/DSL 运行时。
- 建议在独立实现前先确定：新属性/资源 key 如何落盘、旧四维如何迁移、社会身份与成长阶段是否拆分、结局/评级如何由世界配置。A-04/A-05/A-06 应先于大规模内容/属性迁移处理或至少明确其阻塞关系。
- 不应因为千世书有 1,496 事件就直接复制其事件模型；先让通用属性、条件和结局表达能力可验证。

### C1（事件设计规范与验收，未开始）

- 采用千世书 `content-integrity.test.ts` 的检查思想（来源/消费者、未知属性、重复/缺失引用、无效条件/效果、正常路线），但写成本项目自己的作者规范与校验工具；不要引入 Zod。
- 交付应包括字段/条件/效果清单、ID/引用规则、参考事件与反例、内容验收清单、AI 生成后人工审核流程。
- 明确记录许可来源与第三方内容声明；thousand-lives 事件文本/图片在确认授权前不得进入官方内容库。

### C2（连锁事件与内容包，未开始）

- 优先级先低/后评估：先用最小事件原语（`minTurn/maxTurn`、`once`、`requires`、flags/items、keyMoment、加权分支）验证 C0 内容缺口，再决定是否需要冷却/延迟/互斥/链模型。
- SillyTavern 的 timed effects 可作设计参考：冷却/延迟/递归/预算应作为独立事件调度器能力评估，而不是引入其世界书代码。
- 不引入任意脚本、不设计完整新协议；事件包依赖/版本/冲突先只做设计记录，等 C0/C1 有实际消费者后实现。

### C3/C4/C5 的参考优先级

- C3 内容扩充优先借鉴千世书的本地调度/内容规模与质量检查，但先建立 C1 规范、再决定内容移植策略。
- C4 AI 辅助生产参考千世书的多阶段 schema 校验与 CWS 的 LLM 网关/明确不支持边界；不得绕过本项目规则校验，不得把运行时 AI 作为本地内容运行前提。
- C5 成就/图鉴可参考千世书 `computeAchievements` 与 endings log，但要保留本项目 P1 奖励幂等；跨世界内容联动仍应与 P5 的跨世界成长边界一致。

## 12. 尚未验证的问题

- thousand-lives 的事件文本/剧情资产和图片是否被 MIT LICENSE 覆盖：`README.md:71-73` 只明确“代码 MIT”和字体 OFL，缺少单独的 content/art license；需作者确认。
- SillyTavern 及其第三方依赖/默认内容的完整许可证清单未逐一审计；其 AGPL 网络 copyleft 对最终分发的影响需法律确认；本报告未运行其代码。
- CWS 的代码、第三方媒体和自定义内容许可范围只按根 LICENSE 与 ASSETS_CREDITS 记录；未运行其模拟器，也未验证其测试/实际行为。
- thousand-lives 的事件/选项/结局计数来自源码文本扫描，未运行其测试/构建；1,496 等统计是静态规模，不是实际可达性/体验质量测试。
- thousand-lives 的 AI 模式与本地模式事件门控不等价；AI 输出的 `effects` 记录可接受任意 key，运行时 clamp 会忽略未知属性；具体对内容质量的影响未在真实模型上验证。
- CWS 的 `test_mode` 未完整运行；静态代码显示 `action_decision` fallback 为空动作链，不能证明无 AI 时世界仍具备完整可玩性；真实模型 provider 行为未验证。
- thousand-lives 到本项目的字段映射只是设计评估，没有编写适配器、没有进行转换样例验证；兼容性和信息损失需在 C1/C2 之后用实际适配器验证。
- 本项目目前缺少根 `LICENSE` 文件；补齐并建立第三方声明是后续发布/复用的前置合规事项，本轮未修改许可证或新增依赖。
- 本报告没有执行任何外部项目安装、外部脚本、真实 AI API 或网络服务调用；外部仓库只做浅克隆和只读检查。
