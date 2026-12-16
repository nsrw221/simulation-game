# P0 审计报告

日期：2026-12-17  
基线 HEAD：`1d0aa734a6f68de623dff77aa5d656267a46b791`  
工作区：`/root/workspace/模拟游戏`  
范围：仅执行 DEVELOPMENT_PLAN 的 P0「基线保护与审计」；未执行 P1，未新增玩法，未推倒重来，未更换技术栈。

## 1. 基线环境与命令结果

审计开始时 `git status --short` 为空，工作区干净。

| 项目 | 实际结果 |
|---|---|
| Node | `v24.22.3` |
| npm | `11.19.1` |
| package | `simulation-game@0.1.0` |
| lockfileVersion | `3` |
| `npm ci --no-audit --no-fund` | 退出码 0；`added 62 packages in 3s`；有 `whatwg-encoding` 的 deprecated 警告，无安装失败 |
| `npm test` | 退出码 0；`tests 70 / pass 70 / fail 0`；耗时约 1.44s |
| `npm run build` | 退出码 0；`tsc && vite build` 成功；生成 `dist-web/assets/index-B_v9W0DB.js`（133.56 kB）与 CSS |
| Git 工作区 | 审计开始时干净；本次只新增 `docs/DEVELOPMENT_PLAN.md`、新增 `docs/AUDIT_REPORT.md`、修正过期文档表述 |

开发计划文件已原样写入 `docs/DEVELOPMENT_PLAN.md`，SHA-256 为
`463f26631ff0150158ffa71b8a4af9cdc8aa53da3c8a026611b0474b0f81d30d`，与导入附件一致。

## 2. 功能现状矩阵（基于实际代码与测试）

| 能力 | 状态 | 实际验证依据 |
|---|---|---|
| 规则引擎、属性边界、突破、死亡、寿元、结局 | 已验证核心 | `index.test.ts`、`regression.test.ts`、`ranking.test.ts`、`society.test.ts` 等通过 |
| 本地随机与 API 双模式 | 已验证普通回合 | `api-driver` mock 测试与本地驱动测试通过；自由行动 API 失败不等于自动降级，见下文问题 |
| 世界铁律、隐藏分支、自由行动判定 | 已验证核心 | `free-action.test.ts`、`world-rules.test.ts`、`world-rules.test.ts` 相关断言通过 |
| 周/月/季/年时间推进 | 部分验证 | `time.test.ts` 直接验证引擎推进；UI 仅验证了按钮写入 localStorage，未验证从 UI 选择后在完整会话中运行 |
| 评分与称号体系 | 逻辑已验证 | `ranking.test.ts` 覆盖四种风格与确定性 |
| 天赋、装备、合成、星尘商店、携带 | 逻辑已验证，持久化路径部分验证 | `talents.test.ts` 覆盖概率/失败/购买/携带；未覆盖写入失败、重复领取和连续多局 |
| 社会层级、天下秩序与民生 | 已验证核心，产品限制仍存在 | `society.test.ts` 通过；层级当前只来自 `realmIndex`，社会身份尚未独立 |
| 世界书、隐藏分支、自定义世界导入 | 已验证导入逻辑，损坏数据路径未验证通过 | `importWorldJson` 测试通过；损坏的自定义世界会在运行中抛错，见 A2 |
| NPC 年度动态、NPC 关系值、涌现模板 | 已验证内置修仙剧本，尚未通用化 | `npc.test.ts` 验证年度动态、关系变化、涌现和存档关系；实现位于 `cultivation.ts` 闭包 |
| 命运长卷、上回余波、折叠面板、更多菜单 | 单个 UI 流程已验证 | `ui.test.ts` 通过一次点击流程；暂停、奖励、世界编辑器和写入失败未覆盖 |
| 存档信封、主副本/备份恢复 | 已部分验证 | `architecture.test.ts` 验证备份恢复和拒绝非法状态；无备份主档损坏路径仍静默清空，见 A1 |
| README 声明的开发/演示命令 | 基线命令已验证 | `npm ci`、`npm test`、`npm run build` 均成功 |

## 3. 问题清单

### A1【高】主存档损坏且无备份时被静默当作“无存档”

- 涉及文件：`src/core/storage.ts:48-89`，调用方 `src/core/session.ts:50-55`、`src/ui/app.ts:52-77`
- 实际验证：用 `loadGameResult` 读取主档 `{broken` 且没有 `save:backup` 时，返回：
  `{"value":null,"source":"empty","recovered":false}`；主档是结构非法 JSON（有版本字段但缺必要字段）时也返回同样结果，没有 `error`。
- 影响：玩家打开页面会以为没有存档，而不是看到损坏警告；继续开局可能覆盖原始主档，备份也不存在时无法恢复。
- 修复建议：`VersionedStorage.load` 在“主档存在但解码失败且没有有效备份”时返回明确的 `error`/损坏状态，UI 必须显示并保留原始数据；补充无备份损坏测试。属于 P1 存档可靠性工作。

### A2【高】自定义世界存储绕过版本信封、备份和校验，坏数据会阻断启动

- 涉及文件：`src/ui/world-editor.ts:9-27, 259,293,313`，`src/ui/app.ts:52-56`
- 证据：
  - `loadCustomWorlds` 直接 `JSON.parse(localStorage.getItem(...))` 并 `as WorldModule[]`；
  - `saveCustomWorlds` 直接 `localStorage.setItem`，没有捕获配额/存储错误；
  - 实际执行 `resolveScenario('broken')`，在自定义世界为 `[{"id":"broken"}]` 时抛错：`未找到角色卡、世界书或本游戏世界模块`；
  -  `app.ts` 在挂载时直接调用 `resolveScenario(initialWorldId)`，坏世界会阻断页面启动。
- 修复建议：复用现有 `VersionedStorage` 或新增世界卡存储适配器；保存前用 `importWorldJson` 验证；读写失败必须回传结果并在世界编辑器展示；单个坏卡隔离，不应让应用启动失败。由 P2 世界卡协议统一处理，P1 可先修复存储适配。

### A3【高】奖励生成与领取没有跨 key 事务，未领取奖励可被覆盖

- 涉及文件：`src/ui/app.ts:93-110, 139-151, 443-445`，`src/core/meta.ts:29-52, 142-190`，`src/ui/meta-panel.ts:148,172,189,198,211,236`
- 证据：
  - 结算时先写单局存档，再通过 `onStateCommitted` 生成并写入 `simulation-game:meta:v1`，两个 key 不是一次原子提交；
  - `ensurePendingReward` 只检查 `claimedRunKeys` 和当前 `pendingReward.runKey`；若旧局奖励未领取就开新局并结束，新的奖励会替换旧的 `pendingReward`；
  - 面板中合成、商店、携带、领取路径多次调用 `saveMeta(localStorage, meta)` 但忽略 `StorageWriteResult`，失败后内存状态与持久化状态不一致；
  - runKey 当前由 `scenarioId:seed:turn:mode` 拼接，缺少稳定 `runId`，虽然种子随机使碰撞概率低，但不是一个明确稳定的局标识。
- 修复建议：P1 引入稳定 `runId`；奖励候选持久化且不可重抽；未领取奖励保留队列或禁止被新局覆盖；写入失败时不提交内存状态并显示错误；使用单一权威快照或可恢复的事务日志。具体方案见第 5 节。

### A4【高】进行中的对局只保存 scenarioId，自定义世界更新会改变旧存档

- 涉及文件：`src/core/types.ts` 的 `WorldState.scenarioId`、`src/core/session.ts:53-55`、`src/ui/world-editor.ts:24-27`
- 证据：单局存档没有保存不可变的世界定义快照或版本号；读档时 `GameSession` 通过 `resolveScenario(restored.value.scenarioId)` 重新从当前 localStorage 编译世界。玩家编辑或删除自定义世界后重新载入旧局，旧局会悄悄使用新世界定义或回退到修仙世界。
- 修复建议：P2 世界卡协议中给世界定义增加 schemaVersion/contentVersion 和稳定 ID，并在开局时把世界快照或校验摘要写入单局存档；世界卡修改不得在未确认的情况下作用于进行中的对局。P1 至少确认并记录该限制。

### A5【高】核心规则仍高度绑定修仙语义，无法支撑“不同世界真正不同规则”

- 涉及文件：`src/core/types.ts`（固定 `Stats` 与 `realmIndex`）、`src/core/engine.ts:26-28,164,208-232`、`src/core/save.ts:34-53,214-267`、`src/core/free-action.ts:20-91`、`src/core/society.ts`、`src/core/ranking.ts`
- 证据：在 `src/core` 搜索 `realmIndex|health|spirit|comprehension|mindset` 等修仙专属标识符出现 120 处；突破结算硬编码扣除 `spirit`、增加 `lifespan`，属性解码硬编码四维，自由行动类别固定为 seven 类，社会层级倍率来自 `realmIndex`。
- 影响：当前自定义世界只能替换事件/文案/世界书，无法真正替换属性、成长、社会身份与判定规则；这与 DEVELOPMENT_PLAN 的产品成功标准存在差距。
- 修复建议：作为 P2/P3 的主线工作，不要用大规模重写解决；先写入兼容测试和规则适配边界，再逐步把通用状态与修仙专属规则分开。P0 不改动现有行为。

### A6【中】效果清洗逻辑重复且已经出现字段漂移

- 涉及文件：`src/core/rules.ts:13-58` 与 `src/core/world-module.ts:323-349`
- 证据：`sanitizeEffect` 支持 `stats/lifespan/addMemory/setFlag/setFlags/society/npcEffects`；世界模块的 `importEffect` 重复实现同一件事，但没有 `npcEffects`，两处数值上限也不同（API 为 -20..20 等，世界卡为 -100..100）。自定义世界事件无法表达 NPC 影响，新增字段也容易只改一边。
- 修复建议：抽出唯一的 `ChoiceEffect` schema/清洗函数，世界卡导入与 API/save 共用，允许通过显式选项传入边界；P2 前补字段一致性测试。

### A7【中】NPC 关系与涌现是 cultivation 剧本地闭包，尚未成为通用核心能力

- 涉及文件：`src/scenarios/cultivation.ts`（`evolveYear`、`EMERGENT_NPC_TEMPLATES`）、`src/core/session.ts`、`src/core/world-module.ts`
- 证据：初始 NPC、涌现模板、年度关系数值变化、阈值新闻都写在修仙剧本内部；`WorldModule` 没有 NPC 定义字段，自定义世界没有 NPC，只有 4 个固定涌现模板，没有正式人格/关系类型/行动目标/势力与记忆模型。
- 修复建议：P3 按 DEVELOPMENT_PLAN 将 NPC 初始化、目标、关系边、年度行动和涌现下沉为通用领域服务，由世界卡提供 NPC 定义；当前先保留现有修仙实现作为兼容基线。

### A8【中】可选时间单位改变了行动密度，但尚未统一内容频率与局外奖励效率

- 涉及文件：`src/core/engine.ts:107-190`、`src/core/local-driver.ts:25-33`、`src/core/time.ts`、`src/ui/app.ts`（单位选择）
- 证据：默认月模式下 12 次行动跨年，周模式 48 次，年模式 1 次；事件选择只按最近 3 条 timeline 去重，不按历法时间间隔；NPC 年度演化和自动突破只在跨年触发；局外奖励按一次完整结局发放。属性/事件收益不随单位换算，年模式可更快刷完一局，周模式同一历法周期会触发更多事件和自由行动。
- 修复建议：在 P1/P3 明确时间规格：事件冷却、属性收益、NPC 行动、奖励速率按实际经过时间归一化或有明确难度说明；增加 session/UI 全链路 per-unit 测试和长局测试。P0 只记录，不改变当前数值和用户已选的单位行为。

### A9【中】多个 UI 模块绕过统一会话/事务边界直接写存储并忽略失败

- 涉及文件：`src/ui/meta-panel.ts:148,172,189,198,211,236`、`src/ui/world-editor.ts:21,271,315`、`src/ui/app.ts:643`（API 设置）
- 证据：局外成长面板直接调用 `saveMeta` 不检查结果；世界编辑器直接 `localStorage.setItem`；API Key 长期写入 localStorage（P4 规划要求默认会话级）。
- 影响：存储配额、隐私模式、写入失败时 UI 仍显示成功，刷新后状态回退；架构文档宣称“所有状态变更经会话命令”，目前仅单局游戏状态满足。
- 修复建议：P1 把局外 meta 提交路径收敛到应用服务/统一 `commitMeta` 并检查 `StorageWriteResult`；P2 统一世界卡存储；P4 再把 API Key 改为会话级并明确持久化选择。

### A10【中】存档版本迁移与历史数据边界缺少显式契约

- 涉及文件：`src/core/save.ts:214-268,274-289`
- 证据：`WorldState.version` 仍固定为 2，而时间单位、月份/周、关系、社会等字段是逐步增加的可选字段；读取时通过默认值兼容，但没有显式 `migrateV1ToV2` 之类迁移函数或旧 schema 版本测试；单局日志和 timeline 在读/写校验时静默截到最后 2000 条；角色之间的 `relationships` 只校验数值范围，不校验目标 ID 是否存在。
- 影响：后续 v3 结构变化时风险集中在 decode 函数；历史丢失和悬空关系不容易被用户/测试发现。
- 修复建议：P1 增加显式迁移入口和版本固定测试（至少覆盖 v1/v2 及缺少 month/timeUnit/relationships 的真实旧对象），定义截断策略并给出一致错误；P2 校验关系引用。

### A11【低/中】测试与 CI 覆盖缺口

- 证据：
  - 仓库没有 `.github/workflows/*`，DEVELOPMENT_PLAN P6 的 `npm ci + npm test + npm run build` CI 尚未建立；
  - `src/ui.test.ts` 只有一个 jsdom 流程（开局/选择/自由行动/单位按钮写入）；
  - 缺：无备份主档损坏、meta 写入失败/重复领取/旧奖励被覆盖、损坏自定义世界、暂停/看海定时、周/季/年完整会话、世界卡版本迁移、API 设置、奖励事务、移动端长局等测试。
- 修复建议：P1 先补与跨局闭环和存档可靠性直接相关的测试；P6 再接入 CI。不要把现有 70 个测试通过当成这些未覆盖路径的证明。

### A12【低】过期文档表述（已在本次 P0 同步修正）

- 原 `docs/ARCHITECTURE.md` 仍把“应用服务层/GameSession”列为后续任务，且使用“月度推进/月度结算”表述，但当前已支持周/月/季/年；原 `README.md` 使用“上一月”，API 驱动失败描述也未区分普通回合与自由行动。
- 本次已更新：`docs/ARCHITECTURE.md`、`README.md`；新增 `docs/DEVELOPMENT_PLAN.md` 与 `docs/AUDIT_REPORT.md`。未改动游戏规则代码。

## 4. 明确的产品/规划冲突（P0 只记录）

1. **时间单位与局外奖励**：周/月/季/年改变行动次数和事件密度，当前奖励仍按一局发放，年模式可能成为更快的刷奖励方式。P1/P3 必须先定义时间归一化或接受数值差异。
2. **命运长卷位置的历史要求**：用户曾明确要求放在状态栏下方/选项上方，后续规划改为选项后折叠历史；当前代码遵循后者。P1/P6 前需要确认最终 UX，避免继续无依据调整。
3. **轻量事件驱动 vs 完整 NPC 社会**：之前决定“只做事件驱动社会影响”，后续提出类《鬼谷八荒》NPC 涌现与关系系统；方向兼容，但范围扩大，必须拆成结构化世界/NPC 档案/关系的阶段交付，不能只继续增加随机模板。
4. **社会层级与境界**：当前倍率由 `realmIndex` 推导，皇帝/财阀等社会身份尚未独立；若产品目标包含非修仙世界，这需要在 P2/P3 解耦。
5. **世界卡更新与进行中对局**：当前存档只关联 `scenarioId`，世界卡修改会影响旧局，违反 DEVELOPMENT_PLAN 的“世界定义不可变快照”约束，需要在 P2 处理。

## 5. P1 阶段具体实施方案（待 P0 完成后执行，不在本次实施）

目标保持 DEVELOPMENT_PLAN P1 原文：以现有修仙世界为基准，把开局、自由行动、自动推进、结局、奖励领取、合成、装备携带、下一局完整串联；不改变评级、概率、星尘成本和携带上限。

### 5.1 稳定对局标识与奖励幂等

1. 在 `WorldState` 增加 `runId`（开局时生成并写入单局存档），旧存档在显式迁移中从 `scenarioId/seed` 派生并保存迁移结果，不再依赖 `turn` 拼接。
2. 结算奖励只允许按 `runId` 生成一次：生成前写入/读取持久化记录；重复刷新、重读、重复点击不重新抽取候选。
3. 若旧局奖励未领取就开新局，保留未领取奖励（建议有界的 `pendingRewards` 队列或阻止新局结束前覆盖）；未经产品确认不要改变“必须选满 N 个”的现有规则。
4. 领取必须以幂等 mutation 更新 meta：先验证 `runId` 未领取、选择数与候选合法，再尝试保存；保存失败时回滚内存并保留待领取状态。

### 5.2 跨 key 事务/恢复

1. 将“单局存档 + 局外 pendingReward/领取结果”视为一次可恢复操作：选择单一权威快照，或在写入前写 `tx-intent` 记录，成功提交后清理，重新打开时按意图完成或回滚。
2. 任何 `saveGame`/`saveMeta` 返回 `{ok:false}` 时，UI 不得静默更新为成功；显示可重试错误，保留原状态。
3. `meta-panel` 的合成、商店、携带、保存全部改走同一提交函数，消除直接 `saveMeta` 忽略结果；确保失败后库存和星尘不会出现内存与存储不一致。
4. 增加崩溃注入测试：在两个 key 写入之间失败，恢复后奖励既不丢失也不重复。

### 5.3 存档与 UI 回归测试

1. 补 `architecture`/`save` 测试：主档损坏且无备份必须报告损坏状态；备份恢复、写入失败不覆盖、旧 schema 缺字段（month/week/timeUnit/relationships/runId）迁移。
2. 补 meta 测试：结算前后刷新、重复点击领取、候选选举数量、未领取奖励跨局保留、合成/商店保存失败回滚、连续两局携带效果。
3. 扩展 `ui.test.ts`：开局前选择周/季/年后真实会话推进；暂停/继续、更多菜单、折叠状态、领取奖励、仓库合成确认、读取损坏存档提示。
4. 运行 `npm ci`、`npm test`、`npm run build`，并固定记录实际输出；不把未运行测试标记为通过。

### 5.4 P1 验收对应文件与边界

预计修改（以现有模块为准）：`src/core/types.ts`、`src/core/save.ts`、`src/core/storage.ts`、`src/core/meta.ts`、`src/core/session.ts`、`src/ui/app.ts`、`src/ui/meta-panel.ts`、对应测试文件。P1 不应开始 P2 的世界卡 schema 重构，不应修改现有概率、星尘价格、携带上限或修仙事件数值。P1 完成后应更新本报告未解决的 P2 事项并提交独立 commit/备份标签。

## 6. P0 最小修复清单（供 P1 排序）

1. 修复无备份损坏主档的静默清空（A1）。
2. 统一元数据/世界卡存储与错误回报（A2、A3、A9）。
3. 引入稳定 runId、奖励幂等和跨 key 事务（A3、A10）。
4. 补存档损坏、奖励事务、时间单位全链路和 UI 测试（A11）。
5. 确认并冻结时间单位、命运长卷位置、NPC 范围、社会层级与境界的关系等产品决策（第 4 节）。
6. A4–A8 属于 P2/P3 的架构演进，不在 P1 直接实施。

## 7. 最终基线结论

- P0 基线可复现：`npm ci`、`npm test`（70/70）、`npm run build` 均成功。
- 当前代码能作为后续迭代基线，但不能把“测试通过”理解为所有产品声明已验证。
- 最优先的工程风险在存档可靠性、奖励事务/世界卡存储和修仙耦合；最优先的产品决策风险在时间单位奖励效率、NPC 范围、社会身份与境界是否解耦。
- 本次未修改任何 `src/` 游戏逻辑，仅同步了文档并写入开发计划和审计报告。
