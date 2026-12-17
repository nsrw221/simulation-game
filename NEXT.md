# simulation-game 开发续接

2026-12-18 · 产品 v0.5.1（未发布新版本） · 规划 v1.7 · 本次实现基线 `60df41a`（分支 `feature/unified-world-clock`，未合入 main）

## 最近一次交接（2026-12-18 T1-A 加固、T1-B 日级时间持久化、T1-C 周期调度基础）

先读[协作规范](AGENTS.md)。本轮由 DeepSeek Harness 在 `feature/unified-world-clock` 分支完成三部分，每部分独立提交，**不合入 main**：

- **T1-A 时钟加固（`d4ff89c`）**：`time.ts` 拒绝 NaN/Infinity、非法年份（0/负数/小数）、非整数月份/周/日、非整数或负的日索引与推进日数、超出 `Number.MAX_SAFE_INTEGER` 的日坐标/推进数量/运算结果；`dayIndexToDate` 不再 `Math.floor` 静默丢精度。旧档缺省月/周仍兼容回退为 1。
- **T1-B 日级时间持久化（`cb24b54`）**：`WorldState.version` 2→3，新增 `day`（1–7）并保留 `year/month/week` 为唯一权威日期；整数日索引由 `dateToDayIndex()` 派生，不重复持久化。`TimelineEntry`/`LogEntry` 新增 `day`；新开局与初始日志含完整月/周/日；`formatGameDate()` 统一引擎/界面/API 上下文格式化（周粒度显示“第 N 日”，月/季/年粒度在日不为 1 时补充日）。旧 v1/v2 存档缺少日字段时迁移为已有周次的第一日，缺少月/周仍回退 1 月第 1 周；v3 存档要求完整合法日期。迁移保留人物/属性/记忆/flags/历史/RNG/`pending`/`runId`，不触发结局奖励或重新结算；旧程序无法读取 v3 存档（详见 `docs/SAVE_MIGRATION_V3.md`）。
- **T1-C/D 周期调度基础（`916521c`）**：新增 `src/core/period-schedule.ts`——`periodBoundariesBetween()` 返回 `(from, to]` 内按时间排序的周/月/季/年边界，同一时点按“周→月→季→年”稳定顺序；`nextBoundaryBatch()` 返回下一到期日及该日全部边界，支持逐步推进而非逐日扫描；提供 `nextPeriodBoundary()`、`periodBoundariesAt()`、`isDue()`/`isAtOrAfter()`/`isBoundaryDue()`/`daysUntil()`，纯函数不消耗随机数。用既有 `settleTurn`/年度演化验证：3 个年边界对应 3 次 `evolveYear` 且年龄 17→18→19、事件效果先于年度演化、跨年边界上死亡会阻止年度演化与后续行动；未改变 `settleTurn` 原有结算顺序，也未新增第二套引擎。
- **兼容性与数据模型**：`WorldModule` 外部世界卡协议保持 `schemaVersion: 2`，`WorldSnapshot` 与 `MetaProgress.version` 未变。旧版程序读取 v3 单局存档会被判定无效，升级前应保留备份。
- **验证结果**：`npm test` 252 项通过（新增 T1-A 边界 3 项、T1-B 持久化/迁移 5 项、T1-C/D 调度与接入 7 项）；`npm run build` 成功；`git diff --check` 通过；12 种子看海统计与 T1-A 基线完全一致。未新增依赖。
- **尚未实现**：日推进 UI、不同行动独立耗时、长推进中途事件打断、持续事务、因果图/事件总线/信息传播、回合冷却转真实时间。随机事件、资源收益与完整世界状态尚未宣称时间尺度无关。
- **下一步**：交由 GPT 独立审查本分支；通过后再合入 main。下一阶段候选为将多周期/跨多年推进接入未来事务调度（T1-D 后续接口），不在本轮提前实现。

## 上一次交接（2026-12-18 T1-A 统一世界时钟，独立分支）

先读[协作规范](AGENTS.md)。本轮只实施 T1-A 统一世界时钟与时间计算基础，在 `feature/unified-world-clock` 分支完成，**暂不合入 main**，避免半完成的核心重构自动部署至公开试玩页。

- **审计结果**：旧 `engine.ts` 的 `settleYear` 将日期计算与效果结算耦合，周/月/季/年各自维护一套进位逻辑；月/季推进会强制 `week = 1`，年推进会强制跳到 `1 月第 1 周`，丢失原有月内/年内偏移。生产代码中除 `engine.ts` 外，UI 与 API 只读取日期或调用 `formatDate`，无第二套进位实现。
- **统一时钟层**：`src/core/time.ts` 新增简化历法纯函数——`DAYS_PER_WEEK=7`、`DAYS_PER_MONTH=28`、`DAYS_PER_QUARTER=84`、`DAYS_PER_YEAR=336`；`GameDate`、`normalizeGameDate`、`dateToDayIndex`/`dayIndexToDate`、`compareDates`、`timeUnitToDays`、`advanceDate`/`advanceByUnit`（返回 `crossed` 周/月/季/年边界计数）及 `worldClockDate`/`advanceWorldClock`。日级字段仅在纯函数层验证，未开启日推进 UI。
- **引擎接入**：`settleYear` 更名为内部函数 `settleTurn`，时钟推进统一委托 `advanceWorldClock`；事件/自由行动效果、社会影响、致命结局检查、跨年 NPC 演化、自动突破、隐藏分支与日志顺序均未改变，不消耗随机数。
- **兼容性**：`WorldState.version`、`WorldSnapshot`、`WorldModule` schema 未变；旧存档缺少 `month/week/timeUnit` 仍回退为 1 月第 1 周月推进。标准按月开局 12 种子统计与 main 完全一致；既有固定种子路线测试全部保留。
- **验证结果**：`npm test` 237 项通过（新增 7 项时钟往返、偏移保留、边界检测、年=12月=4季等价、引擎月中/年中推进、旧档缺字段与读档兼容测试）；`npm run build` 成功（35 modules）；`git diff --check` 通过；未新增依赖。
- **未来迁移检查点（未实施）**：日级持久化需处理 `save.ts` 解码白名单、`TimelineEntry`/`LogEntry` 日期字段、跨多年推进时年度演化的触发策略、UI 开局 `week: 1` 重置与日级 `formatDate`。本轮不代表随机事件、资源收益或完整世界状态已实现时间尺度无关。
- **下一步建议**：交由开发者与 GPT 审核本分支；通过后再合入 main。下一阶段候选为 T1-B（根据审核结论决定是否持久化日级坐标或推进时间粒度解耦），不在本轮提前开工。

## 最近一次交接（2026-12-18 事件调度优化与修仙内容扩充）

先读[协作规范](AGENTS.md)。本次由 k3 响应 Alpha 试玩反馈（本地模式事件数量不足、重复率过高），完成任务一事件调度优化、任务二修仙内容扩充、任务三组合式「同道求助」纵向验证与任务四可玩性统计；不改世界卡 JSON 协议、存档版本或外部依赖。

- **重复根因**：事件池总量小（15 个）且权重静态，高频事件（如 herb-valley w3、market-day w3、sect-invite）长期挤占其他内容；`sect-invite` 无身份排除，加入宗门后仍重复出现；避重只看最近 3 条，无法约束高频事件。
- **调度改变**：`dynamicEventWeight()` 复用 `timeline[].eventId`——未经历事件 ×1.6，同一事件按历史出现次数 1/(1+0.6n) 递减，最近 3/6/10 回合内分别 ×0.1/0.35/0.7；不新增存档字段，初始时间线为空时统一放大、不改变相对概率与确定性随机。`sect-invite` 新增 `excludedFlag: sect-member`。
- **修仙新增 24 个手写事件**（共 40 + 1 动态原型）：凡人（帮工换米、路旁孤坟、遇乞者、破伞共渡）、修炼（瓶颈困顿、寒潭洗髓、梦入旧山、磨洗旧剑）、游历（护送商队、山狼踪迹、渡口风波、行脚商消息）、宗门（伙房闲话、值夜巡逻、藏经阁抄书、同门挑衅、执事点拨）、人际（故人书信、晚晴约战帖——消费 `sect-tournament` 且需苏晚晴存活）、机缘（受伤幼兽、灵脉泉眼、山中隐者）、局势岁月（劫修掠道、岁月感怀 minAge40）。全部使用现有字段，未伪造货币/物品/地图/组织系统。
- **组合式「同道求助」**：`Scenario` 新增代码侧 `buildDynamicEvents`/`resolveDynamicEvent` 钩子（不进入世界卡 JSON 或快照）。原型仅在有存活且有目标的同行者时进池，实例化按好感加权确定性抽取参与者，按修炼/经营/探索/寻亲/守山目标类别生成讨教心得、结伴探路、打听亲人、守铺帮忙、门槛闲话五种差异动机/选项/后果；婉拒写 NPC 记忆但不阻止其年度目标行动；`timeline.eventId` 记原型 ID、`title` 记具体情境；pending 读档不重抽。
- **统计对照（12 种子看海）**：开局可用 7→15；前 30 回合不同事件 10→21.92；全程不同事件（eventId）12.83→35.83；重复率 0.77→0.54；平均重复间隔 8.71→21.81；平均局长 59→80 回合；兜底事件 0→0；境界覆盖 0–5；组合原型平均每局触发 3 次、具体情境平均 1.67 种；合法性检查（死亡人物被事件改写）0 问题。手动首选项 8 种子交叉验证：34–44 回合自然结局、平均 17 个不同事件。工具：`scripts/playtest-stats.mjs`。
- **验证结果**：`npm test` 230 项通过（新增 `src/p3-dynamic-events.test.ts` 6 项：原型进池条件、五类目标差异、确定性、婉拒后目标延续、pending 读档保真、看海结算）；`npm run build` 成功；`git diff --check` 通过。更新 `urban` 固定路线测试序列（动态权重下 `urban-dinner` 合理重复一次）并给两个浅拷贝测试场景显式去掉动态钩子。
- **未验证边界**：真实浏览器人工试玩新增内容、真实 API 与私人存档未验证；当前会话额度无可靠读数，记为未知。main 推送会触发 Pages 自动更新公开试玩页。
- **未获批准事项**：不发布新版本、不打标签；「外门风声」继续暂缓；都市/西幻内容扩充与卡世界动态事件协议等待开发者另行决定。

## 上一次交接（2026-12-18 首次公开网页试玩准备）

先读[协作规范](AGENTS.md)。本次由 Kimi Code 暂停人物/世界生成/事件机制扩张，完成现有版本的可试玩与 GitHub Pages 静态部署准备；未改世界卡 JSON 协议、存档结构、产品版本号或依赖。

- **构建与入口核查**：`vite.config.ts` 已使用 `base: './'` 与 `build.outDir: 'dist-web'`，产物资源为相对路径（`./assets/*`），可直接托管在 `/simulation-game/` 子路径；新增 `public/.nojekyll`。
- **玩家提示**：首页增加「Alpha 技术试玩版」说明，明确本地模式免 Key、API Key 自行提供且无后端上传、存档/天赋/API 设置仅存当前浏览器 `localStorage`、不同设备或域名之间不自动同步；API 设置弹窗同步补充信任服务商提示。
- **移动端样式**：`src/ui/style.css` 新增 `@media (max-width: 480px)` 规则（Vite 构建后为 `@media (width<=480px)`）、安全区底部留白、单列表单与弹窗滚动限制。
- **GitHub Pages 工作流**：新增 `.github/workflows/deploy-pages.yml`，Node 22 + `npm ci` → `npm test` → `npm run build` → 产物/私钥校验 → `upload-pages-artifact@v3`（`dist-web`）→ `deploy-pages@v4`；支持 `main` 推送与 `workflow_dispatch`，顶层权限仅 `contents: read`，仅 `deploy` 任务持有 `pages: write` 与 `id-token: write`。
- **验证结果**：`npm test` 224 项通过（新增 1 项 Alpha/设置提示 UI 测试）；`npm run build` 成功（35 modules）；现有 `http://127.0.0.1:4173/` 开发服务器返回 200；`vite preview --base /simulation-game/` 与纯 Node 静态子路径托管均返回 200（HTML/JS/CSS/`.nojekyll`）；桌面（1280×800）与移动端（375×812）jsdom 加载构建产物完成首页、设置、开局、选项、切换看海与暂停冒烟测试，无超宽内联样式。
- **部署状态与待办**：本环境无 `gh` CLI/浏览器，**尚未确认 GitHub Pages 已开启，也未宣称已上线**。开发者需在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**，然后推送 `main` 或手动运行工作流；首次部署成功后试玩地址为 https://nsrw221.github.io/simulation-game/ 。真实桌面/手机浏览器视觉与触控验收仍待开发者完成。
- **变更文件**：`.github/workflows/deploy-pages.yml`、`public/.nojekyll`、`src/ui/app.ts`、`src/ui/style.css`、`src/ui.test.ts`、`README.md`、`docs/CHANGELOG.md`、`NEXT.md`；未新增依赖。

## 上一次交接（2026-12-18 人物生命周期一致性与组合式人物生成小样）

先读[协作规范](AGENTS.md)。本次由 Kimi Code 执行任务一（人物生命周期一致性审查与修复）、任务二（组合式人物生成最小验证）与任务三（目标与性格驱动行为验证）；不改世界卡 JSON 协议、存档结构或外部依赖，不建设完整经济、组织、信息传播或世界生成系统。

- **复现与缺陷定性**：历史遗留缺陷包括寿终只改 `lastAction` 不改气血（覆盖文本后“复活”）、死亡 NPC 在 `evolveYear` 中仍破境回血/散播流言（种子 9 可复现）、`applyEffects`/`applyHiddenBranch` 对死亡 NPC 仍写记忆并覆盖 `lastAction`、`old-friend`/`rival-duel`/`cave-return`/`sect-exam` 缺少参与人物存活门槛；上一轮小样遗留 `p3-character.test.ts` 在突破失败时 `break` 丢弃失败状态。均已先复现再修复。
- **生命周期修复**：`isCharacterDead()` 增加 `age >= lifespan` 判定；自然寿终将 NPC `health` 置 0；`evolveYear()` 在行为前跳过已故人物；`engine.applyEffects()` 与 `applyHiddenBranch()` 跳过已故 NPC 的 `npcEffects`；`canPresentEvent` 覆盖 `old-friend`（莫老樵）、`rival-duel`/`cave-return`/`sect-exam`/`inheritance-study`（苏晚晴）。已呈现的 `pending` 回合保持兼容可读。
- **组合式人物生成**：新增 `src/core/character-gen.ts`，以固定 5 次局内随机抽取组合原型、出身、性格与目标，按权重和兼容条件过滤，无兼容组合时失败封闭；修仙 `WANDERER_ARCHETYPE`（3 出身、3 性格、4 目标，散漫性格不能选宗门晋升目标）在 4 位固定涌现 NPC 之后可生成 1 名 `npc_gen_wanderer`。固定人物与前 4 位涌现人物保持不变。
- **目标与性格驱动行为**：`proposeCompanionYearlyAction()` 按目标类别（修炼/经营/探索/寻亲/守山）与特质计算社交、成长、践行、静养效用权重，并结算真实属性差异（经营药铺提升悟性/心性、进山记录提升悟性/灵力、高好感按目标赠送不同补给）。当前仍无独立经济系统。
- **测试修正与新增**：修正路线测试在突破失败时丢弃失败消耗/RNG 状态的问题；新增 `src/p3-character-lifecycle.test.ts` 9 项测试，覆盖寿终文本覆盖、死亡不破境回血、死亡 NPC 效果跳过、五个事件门槛（含模拟 API 手动/看海）、失败突破状态保留、同种子复现/不同种子差异/实例隔离、不兼容组合抛错、长局组合人物生成及目标行为倾向差异。
- **验证结果**：`npm test` 223 项通过、0 失败、0 TODO；`npm run build` 成功（35 modules）；`git diff --check` 通过。规划文档升级至 v1.7，`ARCHITECTURE.md`、`CONTENT_PLAN.md`、`CHANGELOG.md` 与 `docs/content-authoring/` 七份资料已同步。
- **未验证边界**：真实浏览器人工试玩、真实游戏 API、私人存档、真实文风/延迟/Token 均未验证；当前会话额度无可靠读数，记为未知。
- **未获批准事项**：不发布新版本、不打标签；「外门风声」继续暂缓，留作后续信息传播机制验证样本；通用关系/契约、经济资源、卡世界人物生成协议均等待开发者另行决定。

## 上一次交接（2026-12-18 组合式架构校准与人物模块化小样）

先读[协作规范](AGENTS.md)。本次由 Kimi Code 执行组合式世界模拟架构任务：完成任务 A 现有架构审计、任务 B 规划/架构文档校准，以及任务 C 的最小人物模块化纵向验证；不推翻现有实现，不建设通用调度器、资源系统或空壳模块。

- **架构审计**：在 `docs/ARCHITECTURE.md` 新增“组合式模块化校准（v1.6）”，将模拟内核、功能模块、内容素材包、世界卡、世界实例五类候选对象映射到现有 `engine/rng/time/world-rules/storage`、`society/free-action/cultivation.evolveYear/meta`、`WorldModule`、`WorldState`；明确已实现、部分实现、可用现有 flags 表达、必须最小扩展和暂不必实现的远期能力。
- **静态人物与运行时状态分离**：`src/scenarios/cultivation.ts` 抽出纯数据模板 `INITIAL_COMPANIONS` 与工厂 `makeCompanion()`（含苏晚晴、莫老樵初始关系），消除内联修改 `relationships`；新增纯函数 `proposeCompanionYearlyAction()` 分离年度行动提案与 `evolveYear()` 结算，保持原有随机数抽取次数、顺序和阈值完全不变。
- **统一存活与运行时事件准入**：`src/core/rules.ts` 新增 `isCharacterDead()`，供自由行动、年度演化和界面复用；`Scenario` 新增代码侧可选钩子 `canPresentEvent`（不进入世界卡 JSON 或快照），由 `isEventEligible()` 统一调用，本地与模拟 API 共用。
- **最小纵向小样**：`src/scenarios/cultivation-events.ts` 新增 `inheritance-study`（青灯拆篇，`shared-inheritance` + `minRealm:2` + `once` + 苏晚晴存活可参与）。`cross-check`/`split-work` 写入链记录 `inheritance-studied` 并提升好感/写入 NPC 记忆；`keep-core` 独留总纲降低好感并写入摩擦记忆；独享 `inheritance` 与雷劫路线不变。外部草案“外门风声”“分道或同契”因缺少信息传播与关系/契约模型，留在 C2 候选未实现。
- **规划与资料同步**：`README.md`、`docs/ARCHITECTURE.md`、`docs/DEVELOPMENT_PLAN.md`（v1.6）、`docs/CONTENT_PLAN.md`（v1.6）、`docs/CHANGELOG.md` 与 `docs/content-authoring/` 七份资料已同步至本轮提交；明确 `canPresentEvent` 不属于世界卡 JSON 能力。
- **验证结果**：`npm test` 214 项通过、0 失败、0 TODO（新增 `src/p3-character.test.ts` 8 项，覆盖种子 42 正常开局合法抵达青灯拆篇、种子 101 独享对照、三个选项效果、苏晚晴死亡/坐化时本地与模拟 API 回退、行动提案与模板隔离、读档与旧快照兼容）；`npm run build` 成功（34 modules）；`git diff --check` 通过。未新增外部依赖。
- **兼容性与未验证边界**：`WorldState.version`、`WorldSnapshot`、`WorldModule` schema 均未变；旧档与旧快照继续兼容。尚未进行真实浏览器人工试玩、真实游戏 API 调用、私人存档及真实文风/延迟/Token 验证；当前会话额度无可靠读数，记为未知。
- **未获批准事项**：不发布新版本、不打标签、不启动 C1–C5 完整阶段或 H2 全量验证；信息传播模型、多维关系/契约、卡世界 NPC 通用演化、程序化世界生成均等待开发者另行决定。

## 上一次交接（2026-12-18 离线内容创作资料包）

先读[协作规范](AGENTS.md)。本次只整理供外部 AI（Gemini 等无法访问 Git 的模型）使用的离线内容创作资料，不修改引擎、正式事件库、存档协议、世界卡或现有运行逻辑。

- 新增 `docs/content-authoring/` 七份文件：`PROJECT_CONTEXT.md`、`AUTHORING_SPEC.md`、`CULTIVATION.md`、`URBAN.md`、`FANTASY.md`、`CONTENT_BACKLOG.md`、`GEMINI_CONTEXT.md`。`GEMINI_CONTEXT.md` 是可直接上传的单文件整合版。
- 资料以源码基线 `3f9738c` 为准，明确区分已实现机制、C0/C1 等规划状态和未实现机制；包含当前事件/选项/隐藏分支/NPC/flag/路线、真实字段范围和直接来自源码的事件示例。
- 事件库存以当前源码为准：修仙 15 个普通事件、都市 8 个、西幻 6 个；同时纠正了 C0 历史审计中都市仍是 6 个事件、`networked` 未消费的旧口径。资料保留现有 ID、人物 ID 和 flag 语义，并把 `shared-inheritance`、`joined-product`、`ruin-loot` 等当前无消费者标记列为 backlog。
- 明确当前不能通过内容卡片新增资源/物品/独立身份/事件调度/冷却/延迟/选项级条件；外部模型需要这些能力时必须标为引擎依赖，不能伪造字段。
- 不包含 API Key、私人存档或浏览器本地存储；不调用真实游戏 API，不伪造真实文风、延迟或 Token 数据。
- 验证：资料文件与内部链接检查；纯文档改动后重新运行 `npm test`（206 项通过）、`npm run build`（成功）和 `git diff --check`。未改生产代码，测试数量预期不变。
- 变更文件：`docs/content-authoring/*` 七份、`README.md`（资料包索引）、`NEXT.md`；未新增依赖。
- 维护规则：以后世界定义、事件库存、人物、flag、引擎协议或字段能力变化时，同步更新资料包；若不能同步，必须在资料中标注最后核对的 commit 和差异。
- 后续：等待开发者验收资料包；内容创作方向仍按开发者决定进入事件内容扩充与人物因果链（建议首项为修仙共享传承→苏晚晴后续），资料整理不自动启动功能实现。

## 更早一次交接（2026-12-18 H1-lite 混合叙事体验完善）

先读[协作规范](AGENTS.md)。本次由 DeepSeek Harness 在 H0-lite 基础上实现策略、上下文和呈现完善；只改叙事呈现路径与设置，不新增依赖、存档结构或权威协议。

- 本地事件 AI 叙事策略：设置窗提供关闭 / 手动 / 自动，默认手动，自动由玩家主动开启并保存在现有 API 配置中。自动模式只在本地手动事件出现后后台请求；看海连续运行和暂停时不自动请求，暂停时仍可手动增强。
- 自动请求按当前事件键去重，重复渲染或保存设置不会重复请求；推进或切换关闭模式时中止旧请求，旧响应继续丢弃。
- 叙事上下文按需加入公开世界背景、当前时间、玩家身份和成长阶段、事件文本提及的角色公开信息/已知记忆和最近 3 条历史；不放隐藏分支、未来事件、事件池或未揭示秘密。
- 增强文本与本地原文可通过按钮切换；界面显示手动/自动、增强中、AI 增强/本地原文和失败状态。失败保留本地原文并显示行内提示，不使用弹窗。
- 默认叙事提示词继续强调自然表达、人物行为逻辑和事实一致性，避免修辞堆砌、刻意象征和机械悬念；增强只接收并返回叙事正文，不改事件 ID、选项、权威状态或随机数，不写入存档。
- 工程验收：`npm test` 206 项通过、0 项失败、0 项 TODO；`npm run build` 成功；`git diff --check` 通过。
- 变更文件：`src/core/api-driver.ts`、`src/ui/app.ts`、`src/p1-ui.test.ts`、`src/p3-1-c-rules.test.ts`、`README.md`、`docs/ARCHITECTURE.md`、`docs/CHANGELOG.md`、`NEXT.md`；未新增依赖。
- 已知边界：增强文本仍只在当前界面显示，不写入存档；自动模式不覆盖看海；本地摘要、完整 H0/H1/H2、独立叙事服务、事件实例和调度器尚未实现。真实 API 的文风、响应速度、Token 消耗尚未人工验证，不伪造数据。
- 未验证边界：H1-lite 尚未通过真实浏览器和真实 API 人工验收；都市小样读档/看海/提前结局、C0 人工验收、真实游戏 API 与私人存档仍待验证。
- 后续方向：开发者已明确下一轮转向事件内容扩充和人物因果链；不继续无限优化提示词，也不自动启动 H2 或大型架构。

## 更早一次交接（2026-12-18 H0-lite 实现）

先读[协作规范](AGENTS.md)。本次由 DeepSeek Harness 实现 H0-lite 最小混合叙事增强，开发模式按开发者最新决策进入快速迭代；只改叙事呈现路径，不改世界卡、存档结构、权威规则或依赖。

- 本地模式手动待选事件和本地看海最近一回合增加可选「AI 增强」按钮；本地内容立即呈现，AI 只返回改写后的叙事正文，不改事件 ID、选项、权威效果、历史事实或随机数。
- 增强请求在界面层后台执行，不占用 `GameSession` 的活动锁，不阻塞选择、时间推进或看海控制；用 `runId`、回合和当前事件/时间线条目键校验，推进后旧响应被中止并丢弃。
- 失败时保留本地原文，显示行内状态提示（包含 HTTP 服务端错误详情），不使用阻塞游玩的对话框。
- API 默认叙事提示词同步加入自然表达、人物行为逻辑和事实一致性要求，避免修辞堆砌、刻意象征和机械悬念；增强请求复用同一叙事边界。
- 工程验收：`npm test` 198 项通过、0 项失败、0 项 TODO；`npm run build` 成功；`git diff --check` 通过。
- 变更文件：`src/core/api-driver.ts`、`src/ui/app.ts`、`src/p1-ui.test.ts`、`src/p3-1-c-rules.test.ts`、`README.md`、`docs/ARCHITECTURE.md`、`docs/CHANGELOG.md`、`NEXT.md`；未新增依赖。
- 已知边界：当前只提供可选按钮，不自动请求 AI；本地增强文本只在当前界面显示，不写入存档，刷新后回到本地原文；本地看海只针对最近一回合；未实现独立叙事服务、事件实例、完整 HybridDriver、本地简短摘要或异步预生成。API 模式仍走既有完整 API 回合路径。
- 未验证边界：尚未在真实浏览器和真实 API 上人工验收本轮增强；都市小样读档/看海/提前结局、C0 人工验收、真实游戏 API 与私人存档仍待验证。
- 未获批准事项：不启动 H1/H2 自动执行，不新增事件调度器、事件实例协议、后端、插件、多人模式或远期功能；等待开发者验收后再决定下一项。

## 上一次交接（2026-12-18 产品定位与混合驱动规划修订）

先读[协作规范](AGENTS.md)。本次由 DeepSeek Harness 按开发者的产品定位校准要求做文档修订；只修改 `README.md`、`docs/DEVELOPMENT_PLAN.md`、`docs/ARCHITECTURE.md`、`docs/CONTENT_PLAN.md`、`NEXT.md`、`docs/CHANGELOG.md`；未修改生产代码、测试代码、世界卡协议、存档结构或依赖，未发布版本、未打标签、未推送，也未执行 H0–H2。

- 产品定位：补充项目根本动机、开放式世界模拟游戏基座定位、目标体验以及与 AI 聊天软件、纯随机事件游戏、全量社会仿真器的边界；README 区分已实现能力与未来目标。
- 规划整合：规划文档升级到 v1.5，保留既有 P/C 阶段和历史审计；新增 World Autonomy、Causality First、Narrative Independence、Player Agency、Progressive Detail，以及默认叙事质量、事件来源、人物自主行为和渐进式叙事要求，分别纳入 P3、P4、C1、C2。
- 目标架构：架构文档增加“目标架构（v1.5 规划，未实现）”，记录世界模拟、事件调度、事件实例、叙事呈现和 AI 增强的职责边界、当前差距、候选运行时模式与叙事维度；不把目标分层写成现状。
- 内容规划：补充作者固定、可组合情境、人物行为、历史后续、世界变化和 AI 候选六类事件来源，补充 H2 人物自主行为、H0 多叙事呈现、H1 默认叙事质量与 C1–C4 验收衔接。
- 工程验证：文档修订前后 `npm test` 均为 193 项通过、0 项失败、0 项 TODO；`npm run build` 成功（34 modules）；`git diff --check` 通过。代码无变化。
- 未解决问题：规划 v1.5 尚待开发者确认；H0–H2 尚未执行；都市小样真实浏览器/读档/看海/提前结局、C0 人工验收、真实游戏 API 与私人存档仍未验证；API 模型拉取/选择尚待用户真实浏览器复测。
- 未获批准事项：不启动 H0–H2，不新增 HybridDriver、事件调度器、事件实例协议、叙事服务或 NPC 自主行动系统，不批量生成事件，不改变双驱动和存档协议。

## 上一次交接（2026-12-18 工程修复）

先读[协作规范](AGENTS.md)。本次由 DeepSeek Harness 承接上一轮只读审查指出的四项问题；只改规则、界面、测试和文档，没有发布新版本，没有调用真实游戏 API。

- 待选回合读档保真：内置事件允许的 `-25` 反噬效果在待选回合读档后不再被 API 的 `-20` 清洗范围裁剪；命中本地事件的 API 手动/看海回合同样使用本地事件自身的权威效果。
- 结局奖励准备/领取分离：仍遵守 P1“先写奖励队列、再写结局单局存档”的顺序；队列新增 `prepared` / `ready` 状态，只有结局单局存档成功或重新加载已结局档后才转为 `ready`。失败的结局尝试留下的 `prepared` 奖励不显示、不可领取，旧档缺少状态按 `ready` 兼容。
- A-06 原创剧情保护：API 原创剧情仍可保留，但不能写入本地事件读取或产出的剧情标记、隐藏分支 `secret:` 标记，或推进有本地剧情图世界的成长阶段；违反时回退本地事件。
- 已提交回合错误语义：开局、选择、自由行动或切回手动已写档成功后，下一回合加载失败不再反报本次操作为失败；保留已提交状态并显示“本回合已保存，但下一回合加载失败”。
- API 400 诊断与模型选择：设置窗新增“拉取模型列表”，调用 OpenAI 兼容 `GET /models`，展示模型 ID 并同步到模型输入框；默认模型更新为当前 DeepSeek 支持的 `deepseek-flash`。“测试连接”（发送最小请求）保留 HTTP 失败的状态码与服务端错误消息（最长 300 字），不再只显示 `HTTP 400`；同时修正取消按钮类型，避免回车触发取消而不保存。
- 工程验收：`npm test` 共 193 项，193 项通过、0 项失败、0 项 TODO；`npm run build` 成功（34 modules）。新增 8 项回归覆盖 -25 读档、奖励准备/可领取、失败结局后的奖励隔离、API 原创剧情保护、提交后加载失败语义、API 400 详情和模型列表。
- 变更文件：`src/core/{api-driver,meta,rules,save,session}.ts`、`src/ui/app.ts`、6 个测试文件（新增 8 项回归并补充奖励状态断言）、`README.md`、`docs/ARCHITECTURE.md`、`NEXT.md`；未新增依赖。
- R0 研究报告：`docs/REFERENCE_PROJECTS.md` 已重放到最新主线，随本轮提交进入主线；报告仍基于 6108607 研究基线，本轮未重写其结论。
- 未验证边界：仍未做真实浏览器人工试玩、真实游戏 API、私人存档、都市申请后读档与切换看海、提前结局专项验证；用户已确认 HTTP 400 是模型名不被支持（`deepseek-v4.1-flash` 不在服务端列表），新模型拉取/选择尚待用户真实浏览器复测；额度无可靠读数，记为未知。
- 未获批准事项：不发布新版本、不打标签、不改 C1/C2 内容协议；本轮只修复上述工程问题。

## 上一次交接（2026-12-17）

先读[协作规范](AGENTS.md)。前序 Codex、DeepSeek Harness 与 Kimi 协作改动已由 Kimi Code 收尾并提交；随后继续接手剩余 A-06，由 Kimi Code 实现、补测和更新文档。没有回退未提交工作，没有发布新版本，本轮未新增 DSH 或真实游戏 API 调用。

- A-04 内置世界冻结：修仙新局在 `WorldSnapshot.content` 保存标题、描述、成长阶段、事件池、世界规则、隐藏分支、评级风格和自动突破开关。读档按白名单恢复纯数据，继续使用注册表内置函数，不执行存档代码。旧 builtin 标记没有 `content` 时仍恢复当前注册表世界。
- A-05 损坏快照与备份：已有快照损坏、`null` 或世界 ID 不匹配时报告损坏，不再静默当成旧档；真正缺少快照的旧档继续兼容。界面显示无备份警告或备份恢复信息。重新保存时只用可解码主档更新备份，避免损坏主档覆盖有效备份；非法状态不能覆盖原档。
- A-06 API 事件准入：本地与 API 驱动共用 `isEventEligible` 资格检查。手动响应完整匹配本地事件的标题、叙述、全部选项及效果，看海响应完整匹配事件与所选结果时才建立关联；条件不足回退本地事件并显示原因，条件满足才写入正式事件和选项 ID。不是只按标题拦截，原创同标题剧情仍可保留。匹配成功的手动选择与看海结果均已实际结算，验证属性变化和 timeline 事件 ID。
- 都市内容小样：`urbanWorld.contentVersion` 为 2。团建加入聊天写入 `networked`，部门调整提供林岚内推分支，申请后可进入交接并选择转组或撤回。普通版与内推版共用 `restructure-done`，避免重复调整；离职和其他结局仍有退出条件。固定种子 1 可从正常开局完成“团建 → 加班 → 晋升 → 内推 → 交接 → 加班 → 带队 → 合伙人”，没有直接改角色状态；未参加社交的对照仍走普通部门调整。
- 工程验收：`npm test` 共 185 项，185 项通过、0 项失败、0 项 TODO。覆盖 A-04、A-05、A-06、原都市与西幻路线、都市转组及无社交对照、本地和模拟 API 手动/看海铁律。`npm run build` 与 `git diff --check` 均通过。A-06 资格满足后的手动和看海结果均继续通过真实规则引擎结算，未只检查解析或类型。
- 未验证边界：尚未完成真实浏览器人工试玩、真实游戏 API、私人存档、都市申请后读档与切换看海、提前结局专项验证。API 原创剧情若无法完整关联本地事件，不能推断作者未提供的触发条件；本次没有用“只看标题”掩盖这一限制。若未来允许模型改写既有事件，需要另做稳定事件引用协议。
- 文档：架构说明已同步内置内容快照、有效备份和 API 事件准入规则；总体规划与内容规划记录当前状态。C1/C2 正式规范与设计交付尚未完成，都市工程小样不等于 C3 或批量扩库完成。历史审计和修复前测试报告保留原证据，没有改写成当时已修复。
- 额度：Codex 在前序审查中报告额度上限并提示 12:06 后重试，当前可用额度未知。DeepSeek Harness 前序调用的总消耗与余额未知，本次收尾未新增 DSH 调用。Kimi 当前会话余量未知，未据此推断余额。

先核对当前提交和工作区。产品方向与阶段安排见[总体规划](docs/DEVELOPMENT_PLAN.md)，故事样例与内容边界见[内容规划](docs/CONTENT_PLAN.md)。历史问题复现见[第一轮测试报告](docs/P3_1_C_TEST_REPORT.md)，当前结果以本文件和实际测试为准。

## 下一步

1. **等待审查**：将 `feature/unified-world-clock` 分支（含 T1-A 加固、T1-B 日级持久化、T1-C/D 周期调度）交由开发者与 GPT 独立审查；审查通过前不合入 main、不部署公开试玩页。
2. **下一阶段候选**：按审查意见决定是否把 `periodBoundariesBetween`/`nextBoundaryBatch` 接入未来的持续事务/多周期推进；保持现有 `settleTurn` 语义，不提前开启日推进 UI 或事件总线。
3. **保留现有前置验收**：完成都市小样、C0 人工验收与既有内容在真实浏览器/API 的试玩验证；本分支的 v3 存档迁移需在真实浏览器中验证一次正常升级与回退备份。
4. **后续边界**：H1-lite 不替代完整 H1 默认叙事质量对照；H2（现有 NPC 有限自主行动与可追踪后续）另行评估。H0/H2 只有证明现有 flags、requirements、时间与 NPC 机制无法表达时，才记录最小引擎依赖，不自动开启新的长期开发线。
5. **资料包同步维护**：后续任何世界定义、事件/人物/flag、引擎协议或字段能力变化，都必须同步更新 `docs/content-authoring/`；若暂不能同步，先标注差异和最后核对 commit。
6. **不提前建设机制**：`local`/`api` 双驱动、存档和世界卡协议保持不变，直至另行批准；不启动后端、插件、多人模式或其他远期功能；真实 API 文风/速度/Token 留待人工试玩验证。
