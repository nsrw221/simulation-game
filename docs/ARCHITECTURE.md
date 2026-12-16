# 模拟游戏架构与不变量

## 分层

```text
浏览器界面（src/ui）
  ├─ 游戏界面：只读快照 + 发送选择 / 自由行动 / 突破 / 看海命令
  ├─ 世界编辑器：管理不可信的外部世界数据
  └─ 局外成长面板：奖励、仓库、合成、商店
          ↓
应用服务（src/core/session.ts）
  └─ GameSession：命令串行化、请求代次、AbortController、待选回合持久化、读取/写入状态
          ↓
规则与内容（src/core、src/scenarios）
  ├─ engine：按周/月/季/年推进的状态迁移、pending 回合、结局判定
  ├─ free-action：自由行动解析、属性判定、规则表结算
  ├─ society：社会层级倍率、天下指标（秩序/民生）与事件影响结算
  ├─ world-rules：前置条件、铁律、隐藏分支
  ├─ talents / equipment / meta：局外成长与携带配置
  └─ local-driver / api-driver：同一驱动契约的两种实现
          ↓
基础设施
  ├─ storage：版本信封、主副本、备份恢复、写入结果
  ├─ rng：局内可复现种子随机
  └─ talents.trueRandom：局外系统熵源随机
```

核心规则不依赖 DOM、网络或具体浏览器存储。网络只存在于 API 驱动，存储对象由调用方注入。

## 必须保持的边界

1. **状态迁移**：每回合通过复制状态生成新快照；禁止界面直接修改角色属性来绕过结算。
2. **当前回合**：`pending` 是手动回合唯一事实来源。选择必须属于 `pending.choices`，刷新后不得重新抽取。
3. **规则优先**：AI 只提供叙事和候选效果，属性范围、约束、死亡、突破和结局由规则层裁定。
4. **随机隔离**：局内使用 `rngState`，局外天赋、装备和合成使用安全系统随机；二者不能混用。
5. **失败封闭**：缺少安全熵源、奖励不合法、存档状态非法或备份无法写入时，必须报告失败而不是静默继续。
6. **渲染无副作用**：生成奖励、写存档等操作放在状态提交阶段，`render()` 只负责呈现。
7. **命令只走会话**：界面不再直接调用 `applyChoice` / 存档；`GameSession` 保证同一时间只执行一个异步命令，重开或读档会中止并丢弃旧响应。

## 自由行动闭环

1. 驱动把玩家输入解析成 `ActionIntent`（类别、目标、方式）；本地模式用关键词规则，API 模式只返回意图 JSON，**不返回数值效果**。
2. `adjudicateAction()` 检查世界铁律、读取当前属性，使用局内种子掷骰，并按固定规则表生成结果。
3. 驱动根据已确定的判定结果写叙述；本地模式用模板，API 模式只改写文字。
4. `applyFreeActionResult()` 复用当前时间单位的结算，把输入、意图、属性判定、掷骰值与结果写入 `timeline[].action`，界面可复盘。

API 模式下自由行动目前需要一次意图解析和一次结果叙述请求；失败时不会推进当前时间单位，存档状态保持不变。

## 时间推进

- 开局可选择 `week` / `month` / `quarter` / `year` 推进单位（`WorldState.timeUnit`，默认 `month`）；每次选择或自由行动推进对应时间，跨年时 `year` 增加、玩家和同行者长一岁。
- `month` 为 1–12、`week` 为 1–4（四周折合一个月）；季度推进 3 个月，年度推进 1 年。
- NPC 演化、自动突破和年度成长只在跨年时发生；局内事件、隐藏分支和结局判定仍每次行动检查。
- 旧存档缺少 `month` / `week` / `timeUnit` 时按 1 月、第 1 周、月推进兼容。
- 同行者之间有 `relationships` 关系值（0–100），每年在跨年演化中缓慢变化，达到阈值会产生关系动态；每年还有概率涌现新的同行者并被写入人物列表。

## 跨局奖励与 runId

- 每局开局由 `createGame()` 生成稳定 `runId` 并随单局存档持久化；旧存档缺少 `runId` 时按旧 `scenarioId:seed:turn:mode` 规则补齐，不报错也不清档。
- `MetaProgress.version` 当前写入版本 2，使用 `pendingRewards[]` 未领取队列和 `claimedRunIds[]` 幂等键；读取旧版 `version: 1` 的 `pendingReward` / `runKey` / `claimedRunKeys` 时迁移到新字段。
- 结局提交顺序：`GameSession` 在写入结局单局存档前调用 `onBeforeEndingCommit`；应用层先按 `runId` 幂等写入 meta 队列并确认成功，再允许写入单局存档。任一阶段失败都会保留当前可重试状态。
- 领取奖励按 `runId` 幂等处理，重复刷新不重抽候选，重复领取不重复发放；未领取的旧局奖励保留在队列中，新局不会覆盖。

## 世界卡协议、存储与冻结快照

- `WorldModule` 使用 `schemaVersion`（协议结构）和 `contentVersion`（内容修订）两个版本字段；当前 `schemaVersion` 为 2。旧版 `version: 1` 世界卡与 SillyTavern 角色卡/世界书通过兼容适配器升级为同一规范化结构。
- 世界卡是纯 JSON 数据包：`world-schema` 校验大小、必填字段、枚举、数值范围、重复 ID、引用完整性（属性、成长阶段、标签、NPC、条件/效果字段）、依赖列表与未知字段；依赖 ID 在自定义世界存储注册时对照内置/已注册世界检查。拒绝未知 `schemaVersion`。不执行脚本、HTML 或任意正则运行时。
- 内置注册表 `src/scenarios/registry.ts` 包含 `cultivation`、`urban-life`（都市浮沉）与 `fantasy-adventure`（边陲佣兵）；后两者完全由世界卡编译，不依赖修仙突破流程。`Scenario.attributes` 与 `lifespanLabel` 驱动界面/判定标签，`setStage` 效果负责条件成长阶段推进。
- 自定义世界由 `world-store` 使用 `VersionedStorage` 持久化；旧版裸数组兼容读取，坏条目按条隔离并返回错误列表，整体损坏时报告 `corrupted` 而不崩溃。世界编辑器支持导入预览、校验错误提示、复制、编辑、导出、删除与损坏存储重置。
- 新局由 `createGame()` 将规范化世界卡（或 builtin 标识）写入 `WorldState.worldSnapshot`；读档优先由快照重新编译世界，编辑或删除自定义世界不会改变进行中的对局。旧存档缺少快照时按 `scenarioId` 解析当前世界并在内存中补齐，不报错清档。

## 社会层级与事件驱动影响

- 天下指标保存在 `WorldState.society`（`stability`、`prosperity`，0–100）。
- 事件选项的 `effect.society` 或自由行动规则表给出**影响基数**，`applySocialImpact()` 按玩家当前层级倍率缩放后写入天下指标和 `timeline[].social`。
- 层级来自成长阶段下标；世界可用 `socialRanks` 覆盖展示名称。最低层级倍率为 0（人微言轻），最高层级为 10 倍（一言兴邦/倾国）。
- 事件触发条件可通过 `requirement.society` 读取秩序/民生阈值，实现局势驱动的后续剧情。

## 存档协议

`VersionedStorage` 写入 `{format, envelopeVersion, savedAt, payload}`。写入主档前把上一版主档复制到 `<key>:backup`；备份写失败则不覆盖主档。读取时依次尝试主档、备份和旧的裸 JSON 格式。

单局存档和局外成长分别在写入、读取时做白名单及数值校验。损坏的主档会尝试恢复上一版备份，并在界面显示提示。

`StorageReadResult.status` 明确区分 `ok` / `empty` / `corrupted`。主档损坏但备份可用时返回 `ok` 并提示已恢复；主档和备份都不可用或主档不可读时返回 `corrupted`，不会静默当成无存档。界面据此显示损坏提示，并允许重置损坏的单局存档或局外档案。

所有写入接口返回成功或失败结果（失败必须带 `error`）；UI 必须检查结果，失败时不得静默更新内存状态，并显示可重试提示。`meta-panel` 的合成、商店、携带和返回操作都通过统一提交回调处理失败。

## 后续优先级建议

1. **P3 通用规则解耦**：将修仙突破、固定四维键和历史命名迁移到通用规则适配器，拆分成长等级与社会权力。
2. **P3 NPC 演化**：在现有静态 NPC 与好感/关系基础上补齐目标、资源、记忆和有限年度行动；不要全量调用 AI。
3. **P4 记忆与上下文**：结构化事件账本、长期摘要、按人物/地点召回、上下文预算与 API 失败语义。
4. **P6 存档与发布**：多存档位、显式版本迁移、导入导出、备份恢复与长期性质测试/CI。
