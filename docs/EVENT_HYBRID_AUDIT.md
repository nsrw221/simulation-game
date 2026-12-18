# 修仙长局事件重复与 H1-lite / 混合驱动独立诊断

2026-12-18 · 立夏（Kimi Code，K2.8 Preview 工程会话）· 任务 `t00t1b` · 基线 `84a13f85aea737e65262587da9ae90b14352d5f1`（`v0.7.0`）

- **性质**：只读源码审查 + 固定种子本地模拟 + 既有 mock 测试复核；未修改任何生产代码、测试、世界卡或存档协议，未调用实网 API，未读取任何凭据。
- **当前额度**：本会话无 `/usage` 或额度查询接口，订阅余额、重置时间与按量 API 消耗均无可靠读数，记为**未知**。
- **衔接边界**：遵循 [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) P4 与 [ARCHITECTURE.md](./ARCHITECTURE.md) 的「目标架构（v1.5 规划，未实现）」和「运行时模式候选」：混合能力优先通过**组合、配置或独立叙事服务**实现，**不机械新增第三套 `HybridDriver`**；H0-lite / H1-lite 已落地，完整 H0–H2 尚未全部完成。

## 1. 结论摘要（按严重程度）

| 级别 | 发现 | 证据位置 | 影响 |
|---|---|---|---|
| 一般问题（P1 体验） | **自由行动没有本地兜底**：API 模式下 `interpretAction` 或 `narrateAction` 超时/401/429/无效输出会让整次自由行动失败，即使本地规则已算出结果也不会提交 | `src/core/api-driver.ts:482-534`；`src/core/session.ts:236-268` | 网络波动直接打断手动核心循环，与「API 不可用时仍可完整运行」目标不符 |
| 一般问题（P1 体验） | **HTTP 错误未结构化，401/403/429 无熔断与退避**：所有 HTTP 错误压成字符串；看海模式每回合重试必败请求，并把「AI 服务暂不可用，HTTP 401…」写进剧情正文 | `src/core/api-driver.ts:68-89, 313-323`；`src/ui/app.ts:392-398` | 鉴权失效/限流时持续无效请求，污染时间线叙事，无法读取 `Retry-After` |
| 一般问题（P2 体验） | **长局重复的根因是「可选内容结构」而非短期避重失效**：仅 15 个无门槛可重复静态事件；「同道求助」标题只含 NPC 名（24 局 62 次仅 3 种标题），5 类模板不随境界/历史变化；高境界无 `maxRealm` 排除，反复抽到凡间小事 | `src/core/local-driver.ts:35-71`；`src/scenarios/cultivation.ts:373-557` | 玩家在金丹/元婴仍反复看到凡间琐事与同一 NPC 同一句话 |
| 优化建议（P3） | **H1-lite 边界**：增强文本仅存内存、历史条目不可回看增强；自动模式失败后 `autoAttemptedKeys` 已占位，本回合不会自动重试；正文事实一致性仅靠提示词约束 | `src/ui/app.ts:129, 249-300`；`src/core/api-driver.ts:154-172` | 刷新后增强消失属既定设计，但短暂限流后的恢复与玩家预期需明确 |

## 2. 修仙长局重复：量化证据与根因

### 2.1 事件池结构（`84a13f8` 源码统计）

- 修仙静态事件共 **40 个**（另有 1 个代码侧动态原型 `companion-request`）：其中 **7 个 `once`**、**25 个带门槛**（`requiredFlag` / `excludedFlag` / `requirement` / `minRealm > 0`）。
- **按静态字段计无门槛可重复事件 15 个（仍需通过人物存活等代码条件）**：`herb-valley(w3)`、`world-event(w1)`、`old-friend(w2)`、`market-day(w3)`、`mountain-rain(w2)`、`refugees(w2)`、`mortal-labor(w3)`、`roadside-tomb(w1)`、`beggar-alms(w2)`、`broken-umbrella(w2)`、`sword-rust(w1)`、`caravan-escort(w2)`、`wolf-trail(w2)`、`ferry-crossing(w2)`、`traveler-news(w2)`。
- **固定种子模拟（只读运行 `LocalDriver`，月制空载，种子 1–24 × 最多 150 回合看海，复现入口 `node scripts/playtest-stats.mjs cultivation 1 24 150`，另逐局统计末段标题和终局境界）**：
  - 平均局长 **72.2 回合**（大雪复核终局境界，炼气 6、筑基 4、金丹 2、元婴 3、化神 9。化神立即终局，没有下一回合，不能用停留回合判定未到达）；最后 20 回合不同标题均值 **17.08/20**，说明短期避重有效。
  - 「同道求助」共触发 **62 次**（平均每局 2.6 次），但只出现 **3 种标题**。
  - 兜底事件 `quiet-interlude` 触发 **0 次**（尚未耗尽到空池）。

### 2.2 根因定位（代码行号）

1. **「同道求助」标题与模板静态化**（`src/scenarios/cultivation.ts:550, 373-490`）：
   - 标题固定为 `` `同道求助 · ${npc.name}` ``（`:550`）。初始非守山同行者只有苏晚晴、莫老樵等少数固定人物，因此 62 次触发只产生 3 个不同标题；玩家看到的时间线反复是「同道求助 · 苏晚晴」。
   - `requestVariant(category)`（`:373-490`）按 `classifyCompanionGoal(npc.goal)` 返回 **5 套固定文案与选项**，不读取玩家境界、年份或过往选择（唯一例外是苏晚晴在 `shared-inheritance` 且灵力 ≥3 时追加 `use-shared-inheritance`，`:346-371`）。同一 NPC 会一字不差地反复「揣着密密麻麻的笔记」「提着旧酒壶招手」。
2. **高境界缺少 `maxRealm` 分层**（`src/core/local-driver.ts:17-26`）：`isEventEligible` 检查顶层 minRealm，也会调用 checkRequirement，已有 requirement.maxRealm 可用，但当前修仙静态表未用上限。帮工换米、路旁孤坟、遇乞者、破伞共渡等凡间事件在金丹/元婴仍在池中，而高境界 `once` 事件（如渡劫相关）用完后，长期重复感加剧。
3. **动态权重只解决短期挤占，不解决内容深度**（`src/core/local-driver.ts:35-71`）：
   - `dynamicEventWeight`：未见 ×1.6，已见按 `1/(1 + 0.6n)` 衰减，近 3/6/10 回合分别 ×0.1/0.35/0.7。
   - `eventPool` 近因排除同时比较 `eventId` 与 `title`（`:63-69`），逐层放宽 3→2→1 回合，全空时回退 `quiet-interlude`（`:8-15, :70`）。
   - **限制**：没有冷却（cooldown）、延迟（delay）、身份/职业差异（散修/宗门/魔修）与时间周期（大比/秘境）驱动；`companion-request` 实例化按好感加权（`20 + affinity/2`，`cultivation.ts:506-510`），高好感 NPC 更容易被反复抽中。

### 2.3 改进方向（不改存档协议）

- **先补内容分层与变体，不建通用调度器**：
  1. 「同道求助」标题纳入动机与情境（如 `同道求助 · 苏晚晴 · 行气关口`），变体按「玩家境界段 × NPC 目标 × 已有 flag/记忆」组合，复用 `composeChoices` 的 `ChoiceSource`。
  2. 为凡间琐事补充高境界排除条件（利用现有 `requirement` 或代码侧 `canPresentEvent`），增加宗门身份、境界专属与历史后续事件。
  3. 只有内容小样证明「固定冷却/周期活动」确有必要时，再按 H2/C2 评估最小冷却原语，不预建事件实例协议。

## 3. H1-lite 独立审查

### 3.1 已验证的安全契约（既有测试全部通过）

- **只对本地事件开放**：`narrativeTargetFor` 要求 `state.mode === 'local'`（`src/ui/app.ts:61-85`）；手动模式绑定 `pending`（`source === 'local'`），看海模式绑定 `timeline` 最后一条。
- **权威隔离**：`ApiDriver.enhanceNarration`（`src/core/api-driver.ts:351-375`）只请求 `{"narration":"..."}`，`temperature: 0.4`；`parseNarrationEnhancement`（`:154-172`）拒绝空文本、拒绝以 `{`/`[` 开头但损坏或缺 `narration` 的 JSON（防止把完整回合结果当正文展示）、限制 4000 字；增强文本只写 UI 内存 `narrativeEnhancement`（`app.ts:129, 271`），**不改 `WorldState`、选项、效果或随机数，不写入存档**。
- **上下文最小披露**：`narrativeFactsFor`（`app.ts:200-247`）只携带公开世界背景、当前时间、玩家公开阶段/特质/记忆、正文提及的最多 3 位 NPC 的公开信息与已知记忆、最近 3 条历史；不发送隐藏分支、未来事件或未揭示秘密。
- **竞态与去重**：`requestNarrativeEnhancement`（`:249-288`）用 `narrativeRequestSeq` + `AbortController` + 响应后二次核对 `nowTarget.key` 丢弃过期响应；`syncNarrativeState`（`:170-181`）在回合推进时中止旧请求；`maybeAutoEnhanceNarrative`（`:290-300`）只在手动 `pending` 自动请求一次（`autoAttemptedKeys`），看海不自动请求、暂停可手动增强；关闭模式中止请求（`:302-317`）。

### 3.2 局限与改进点

1. **失败后本回合不自动恢复**：自动模式下 `autoAttemptedKeys.add(target.key)` 在请求前执行（`app.ts:298`），若遇 429/超时失败，本回合不会再自动尝试，只能手动点「重新生成增强」或进入下一回合。建议区分「可重试错误（429/超时/5xx）」与「终止错误（401/无效输出）」，对可重试错误允许有限次退避重试。
2. **历史与刷新边界**：增强文本只在当前界面内存保留，刷新或推进后消失；历史时间线条目只显示本地原文。这是「不污染存档」的合理取舍，但 UI 提示应明确「增强仅当前回合可见」，避免玩家误以为已保存。
3. **事实一致性无运行时校验**：`parseNarrationEnhancement` 只校验格式与长度，AI 若在增强正文中虚构奖励/人物死亡，虽不会改档，但可能误导玩家。完整 H1 应按 `DEVELOPMENT_PLAN.md` P4 的「默认叙事质量验证（H1）」做同模型/同上下文对照（自然度、事实一致性、人物合理性、重复表达、延迟与 Token），不以单次输出定案。

## 4. 本地 / 超时 / 401 / 429 / 无效输出路径追踪

| 场景 | 实际执行路径（基线 `84a13f8`） | 当前降级与恢复行为 | 状态/随机数影响 |
|---|---|---|---|
| **纯本地手动/看海** | `LocalDriver.presentTurn`（`src/core/local-driver.ts:76-92`）有 `pending` 直接返回冻结值；否则 `nextRandom` 抽池。看海 `presentAutoTurn`（`:94-109`）再抽 1 次选选项。`session.choose`（`src/core/session.ts:221-234`）先提交本回合，再 `requestPresentationAfterCommit`（`:180-189`） | 下一回合加载失败时已提交回合不回滚，提示「本回合已保存，但下一回合加载失败」；读档有 `pending` 不重抽 | 每回合确定性消耗 1–2 次局内 RNG |
| **API 正常 / 命中静态事件** | `ApiDriver.presentTurn`（`src/core/api-driver.ts:410-447`）/ `presentAutoTurn`（`:449-480`）→ `requestRaw`（`:286-311`）→ `parseTurnPayload`/`parseAutoPayload` → `matchingTurnEvent`/`matchingAutoEvent`（`:223-243`）→ `checkEventGate`（`:245-247`） | 命中本地事件时用本地选项 ID/效果覆盖；未命中则查 `originalApiEffectTouchesLocalState`（`:189-217`）与 `canAcceptApiEffect`（`:437-439`） | **成功时不消耗局内 RNG**（`nextRngState = state.rngState`） |
| **网络超时 / 断网** | `requestRaw` 设 `AbortSignal.timeout(30000)`（`:292-300`），与外部 signal 合并；超时抛 `TimeoutError`，断网抛 `TypeError` → `checkFallback`（`:313-323`） | `fallbackToLocal !== false` 时回退 `LocalDriver`，正文前加「（AI 服务暂不可用，请求超时/请检查网络…。本回合使用本地事件。）」 | 回退本地消耗局内 RNG，同种子后续序列与 API 成功路径不同（非重复结算） |
| **HTTP 401 / 403（鉴权失败）** | `!response.ok` → `responseErrorMessage`（`:68-89`）返回 `HTTP 401：…` → `checkFallback:320` 按 `/^HTTP \d{3}/` 回退本地 | 每回合仍重试同一失效 Key；看海每 2.4s/速度 请求一次并逐条写入失败提示 | 本地结算正确，但持续无效请求且污染时间线文本 |
| **HTTP 429（限流）** | 同上，`responseErrorMessage` 丢弃响应头，只保留 `HTTP 429：<detail>`（截断 300 字） | 无 `Retry-After` 解析、无退避/熔断；看海 1x/2x/4x 持续触发限流 | 本地结算正确，无法区分「稍候重试」与「永久错误」 |
| **HTTP 200 但无效输出** | `choices[0].message.content` 缺失/为空 → `textField`（`:91-94, :307-310`）；非 JSON/截断/超长 → `parseScene`（`:96-101`）；选项数不在 2–5 或字段超长 → `parseTurnPayload`（`:103-114`）；`sanitizeEffect`（`src/core/rules.ts:20-68`）白名单钳制 | 结构错误抛错并回退本地，单项数值越界仅被钳制（提示「请检查网络、设置或返回格式」）。`text.slice(indexOf('{'), lastIndexOf('}')+1)` 若尾部含多余 `}` 会解析失败并安全回退 | 不执行未校验字段；回退本地 |
| **API 输出违反本地规则** | 命中不可触发静态事件 → `EVENT_GATE_ERROR`；原创写本地 flag/setStage → `LOCAL_STATE_ERROR`；写本地专属记忆/最近行动 → `LOCAL_EXCLUSIVE_ERROR`（`:433-439, 467-472`） | 回退本地并显示对应原因（`checkFallback:317-319`） | 保护所列专属信息，未禁止所有数值提议 |
| **自由行动（API 模式）** | `session.submitAction`（`session.ts:236-268`）→ `ApiDriver.interpretAction`（`api-driver.ts:482-503`）→ `adjudicateAction` → `ApiDriver.narrateAction`（`:505-534`） | **无本地回退**：`interpretAction`/`narrateAction` 任一失败，`execute`（`session.ts:154-159`）设 `warning = '操作失败，请重试。'`，保留输入草稿但不结算；未知 `actionType` 降级 `'other'`（`:253-255`） | 失败不提交状态、不消耗 RNG；但规则已裁定也因叙述失败而整次作废 |
| **H1-lite 叙事增强** | `app.ts:249-288` → `enhanceNarration`（`fallbackToLocal: false`） | 失败保留本地原文，行内提示「AI 增强失败，已保留本地原文：…」；不阻塞选项与推进 | 不改权威状态 |

## 5. 混合驱动降级与恢复设计（组合式，不新建 `HybridDriver`）

遵循 `DEVELOPMENT_PLAN.md` P4 的「混合驱动候选」与 `ARCHITECTURE.md` 的「运行时模式候选」，将「事实与规则（本地权威）」与「叙事呈现（可选 AI）」解耦，通过**结构化错误 + 统一降级策略 + 会话级熔断状态**实现，不修改 `ModeDriver` 接口：

1. **结构化错误（替代字符串正则）**
   - 在 `ApiDriver` 内部定义 `ApiRequestError extends Error`，携带 `kind: 'timeout' | 'network' | 'http' | 'invalid_output' | 'gate' | 'local_state' | 'local_exclusive' | 'aborted'`、`status?: number`、`retryAfterMs?: number`。
   - `responseErrorMessage` 读取 `Retry-After` 头（秒数或 HTTP 日期）与 `response.status`；401/403 标记为不可自动恢复，429 标记为可退避，5xx/超时/断网标记为可重试，格式错误标记为输出失败。
   - `checkFallback` 改为读取结构化字段，移除 `/^HTTP \d{3}/` 字符串匹配；对外的 `Error.message` 保持兼容。

2. **按路径分级降级**
   - **事件呈现（手动/看海）**：保留现有 `fallbackToLocal` 回退本地；**401/403/404 首次失败即熔断**，看海自动切换为本地推进，仅在状态栏/设置入口显示一次「API 鉴权/模型不可用，已暂停 API 请求」，不再每回合重试或把错误写进剧情正文。429 按 `Retry-After`（缺省 5s→15s→60s 指数退避）暂停 API 请求，期间本地回合照常。
   - **自由行动补本地兜底（优先修复）**：`ApiDriver.interpretAction` 在可降级错误时回退 `parseLocalAction(text)`；`narrateAction` 在可降级错误时回退 `localActionNarration(intent, resolution)`。规则裁定结果不变，网络/叙述失败不再丢弃整次自由行动。仅在玩家主动中止（`AbortError`）或 `fallbackToLocal === false` 时抛错。
   - **H1-lite 叙事增强**：可重试错误（429/超时/5xx）允许手动重试，自动模式对本回合最多退避重试 1 次；401/403 暂停自动增强并提示检查设置。看海继续不自动请求。

3. **半开恢复**
   - 会话内维护 `apiHealth: 'ok' | 'backoff' | 'circuit-open'` 与 `nextRetryAt`（仅内存，不进存档）。
   - 进入 `backoff` 后，到期的下一次玩家手动回合允许 1 次半开探测；成功即清零恢复，失败继续退避。设置窗保存新 Base URL/Key/模型或点击「测试连接」成功时立即重置为 `ok`。

4. **安全与确定性不变量**
   - 世界状态、时间、数值、选项 ID 与关键判定始终由本地规则层裁定；AI 只输出正文或分类意图。
   - 同种子同操作序列下，本地规则路径完全可复现；新混合方案先冻结本地候选，增强成功、失败和重试都不额外消耗规则 RNG，绝不重复结算已提交回合。

## 6. 测试矩阵（既有覆盖 vs 建议新增）

| 编号 | 场景 | 输入 / 固定种子 | 预期结果 | 现状 |
|---|---|---|---|---|
| T1 | 本地手动与看海确定性 | 种子 42/1/6，同状态重放 | 事件、选项、效果、`nextRngState` 完全一致 | 已覆盖：`src/p3-dynamic-events.test.ts:105`；本次 24 种子模拟复核 |
| T2 | 旧 `pending` 读档不重抽 | 含动态组合事件的存档刷新 | 返回冻结 `pending`，不消耗 RNG | 已覆盖：`src/p3-dynamic-events.test.ts:135`；`src/p1-session.test.ts` |
| T3 | API 命中静态事件门控 | mock 返回本地事件原文；满足/不满足条件两组 | 满足则用本地效果；不满足回退本地并提示门控 | 已覆盖：`src/p3-1-c-risks.test.ts:453-528` |
| T4 | API 原创禁止写本地 flag/stage/专属记忆 | mock 原创效果带本地 flag / `shared-inheritance` 记忆 | 拒绝并回退本地，不改档 | 已覆盖：`src/p3-1-c-risks.test.ts:554`；`src/p3-event-composition.test.ts` |
| T5 | HTTP 400 详情透出 | mock 400 + JSON `error.message` | `fallbackToLocal:false` 抛详情；`true` 回退本地并带详情 | 已覆盖：`src/p3-1-c-rules.test.ts:185-212` |
| T6 | H1-lite 手动/自动/看海/竞态/上下文 | jsdom + mock fetch（成功、失败、快速推进、关闭模式、看海暂停） | 只改正文；旧响应丢弃；自动去重；看海不自动请求；上下文无秘密 | 已覆盖：`src/p1-ui.test.ts:388-642`；`src/p3-1-c-rules.test.ts:238-346` |
| T7 | 已提交回合后续呈现失败不回滚 | mock `presentTurn` 在 `choose`/`submitAction` 后抛错 | 本回合已保存，提示下一回合加载失败 | 已覆盖：`src/p1-session.test.ts:335-375` |
| **T8（新增）** | **自由行动意图 API 失败本地兜底** | `fallbackToLocal:true`，`interpretAction` mock 超时/401/无效 JSON | 回退 `parseLocalAction`，`adjudicateAction` 正常结算并推进时间 | **缺口，建议随修复补测** |
| **T9（新增）** | **自由行动叙述 API 失败本地兜底** | 规则已裁定，`narrateAction` mock 429/断网/坏 JSON | 回退 `localActionNarration`，提交相同 `ActionRecord` 与效果 | **缺口，建议随修复补测** |
| **T10（新增）** | **401/403 看海熔断** | 连续 5 次看海 `stepAuto`，mock 始终 401 | 第 1 次后熔断，后续 4 次不再发起 fetch；本地正常推进；时间线不重复写入 401 提示 | **缺口** |
| **T11（新增）** | **429 `Retry-After` 退避与半开恢复** | mock 首次 429（`Retry-After: 2`），随后 200 | 退避期内不请求，本地回合继续；到期后 1 次探测成功恢复 `ok` | **缺口** |
| **T12（新增）** | **HTTP 200 无效输出矩阵** | content 为空 / 非 JSON / 截断 / 选项 1 个或 6 个 / 超长 32001 字 / 尾部多余 `}` | 全部安全回退本地，不抛未捕获异常，不写入未校验效果 | 部分覆盖（解析单测），建议补端到端 `presentTurn`/`presentAutoTurn` |
| **T13（新增）** | **H1-lite 自动模式 429 退避重试** | 自动增强首次 429，重试后成功 | 本回合最多重试 1 次；期间选择/推进不被阻塞 | **缺口** |
| **T14（新增）** | **长局重复对照（内容改进后）** | 24 种子 × 150 回合，对比不同境界段事件分布与「同道求助」标题/模板多样性 | 高境界凡间琐事占比下降；同一 NPC 求助标题/动机组合数提升；平均重复间隔上升 | 本次已建立基线脚本方法，待内容小样后对照 |

## 7. 建议实施顺序（待制作人确认后执行）

1. **P1 工程修复（小范围、低风险）**：`ApiDriver` 结构化错误 + 自由行动本地兜底（T8/T9）+ 401/403 熔断与 429 退避（T10/T11），不改存档协议与 `ModeDriver`。
2. **P2 内容去重小样（修仙）**：「同道求助」标题与境界/历史变体 + 高境界凡间事件分层（T14 对照），优先复用 `composeChoices` 与现有 flag。
3. **P3 完整 H0/H1 对照**：按 `DEVELOPMENT_PLAN.md` 的「候选验证 H0–H2」对都市链与修仙日常/转折/自由行动做同模型对照，评估是否引入本地摘要或独立叙事服务，不预先建设 `HybridDriver`。

## 8. 验证记录与回滚

- **执行命令与退出码**：
  - `npm test`（`84a13f8` 全量，含 H1-lite / API 门控 / 动态事件 / 会话测试）：**279 项通过，0 失败/跳过/TODO，退出码 0**。
  - 只读 24 种子 × 150 回合修仙看海统计（基于编译产物，不改动源码）：退出码 0，结果见 §2.1。
  - `git diff --check`：退出码 0。
- **未验证项**：未调用实网 API（超时/401/429 均来自源码路径与既有 mock 测试）；未做真实玩家长局人工试玩与文风评估；当前额度与重置时间未知。
- **回滚建议**：本分支仅新增 `docs/EVENT_HYBRID_AUDIT.md`，未合入前删除 `analysis/events-hybrid` 分支即可；已合入则 `git revert` 对应文档提交，不影响任何运行行为。

## 整合复验 · 大雪 tdbfem

在 84a13f8 的编译结果上用内存存储与 GameSession，固定种子 1，向 ApiDriver 注入 fetchImpl，分别模拟 HTTP 401、429、TimeoutError、断网 TypeError、成功响应中只有「!」的无效模型文本。五类各跑三条路径，15 组现状断言均通过。没有调用外网模型。

- 手动开局请求失败仍有本地待选。再次在意图阶段失败，或提供合法 cultivate 意图后在叙述阶段失败，submitAction 均返回失败，前后保存字节完全相同。说明没有丢旧档，但这次行动无法继续。
- 看海连续 stepAuto 五次均推进到第 5 回合，每类均调用五次，包括 401 与 429。建议补测 Retry-After 到期、配置更新、手动重试、切局后旧响应返回。恢复只允许后续新请求，不能重新结算已经回退的行动。
- API 原创数值保护仍有缺口。原 API 模式允许白名单内的属性增减，限幅不等于规则授权。新混合模式应以本地可执行选项 ID、已判定结果和公开事实为输入，拒收模型提供的效果、日期、阶段、奖励、关系及地址等额外字段。API 不可用时本地开局→手动/看海→结局→奖励→再开局均需离线跑通。
