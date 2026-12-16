# 开发改动说明（Changelog）

本文件记录阶段交付、可回退版本标签和兼容性说明。更细的架构约束见
[ARCHITECTURE.md](./ARCHITECTURE.md)，阶段规划见 [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md)，P0 审计见
[AUDIT_REPORT.md](./AUDIT_REPORT.md)。

## 版本快照

| 阶段 | 代码提交 | 标签 | 主要交付 |
|---|---|---|---|
| 基线 | `1d0aa73` | `backup/20261217-time-units-npc` | 时间单位、NPC 关系与涌现、双模式基础 |
| P0 | `9fb9a4e` | `backup/20261217-p0-audit` | 基线审计、开发计划、问题清单 |
| P1 | `b4b88f3` | `backup/20261217-p1-save-safety` | 存档三态、`runId`、奖励队列与跨 key 安全落盘 |
| P2 | `0086d19` | `backup/20261217-p2-world-cards` | 世界卡协议、内容注册表、自定义世界迁移、世界快照与两个非修仙世界 |

## P1：跨局闭环与存档安全

- 存档读取结果明确区分 `ok` / `empty` / `corrupted`；主存档损坏且无备份时不再静默当成空档，界面提示可重置损坏存档或局外档案。
- 所有写入接口返回成功/失败结果，失败必须带 `error`；`meta-panel` 的合成、商店、携带和返回操作统一检查保存结果，失败不更新内存状态并给出提示。
- 每局生成稳定 `runId` 并持久化；旧存档缺少 `runId` 时按旧 `scenarioId:seed:turn:mode` 规则补齐。
- 局外奖励改为 `pendingRewards[]` 队列和 `claimedRunIds[]` 幂等键；旧版 `pendingReward` / `runKey` / `claimedRunKeys` 自动迁移。
- 结局提交顺序：先幂等写入 meta 奖励队列并确认成功，再写入结局单局存档；单局存档失败可重试且不重复发奖。
- 保留现有评级、合成概率、星尘成本和携带上限。
- 合成确认前展示成功率、将消耗的两颗天赋，以及失败时获得的星尘数。
- P1 后测试：95 项通过。

## P2：世界卡协议与内容注册表

- 新增规范化世界卡字段：`schemaVersion`（当前为 2）、`contentVersion`、属性定义、成长阶段、属性标签、寿命标签、静态 NPC、依赖列表、`allowBreakthrough` 等。
- 严格校验 JSON 大小、必填字段、枚举、数值范围、未知字段、重复 ID、属性/阶段/标签/NPC 引用、条件/效果字段、依赖列表；不支持 `schemaVersion` 时明确拒绝。
- 旧版 `version: 1` 世界卡与 SillyTavern 角色卡/世界书通过适配器升级到同一结构；仅接受纯 JSON，不执行脚本或 HTML。
- 自定义世界存储迁移到带版本信封和备份的 `VersionedStorage`；兼容旧版裸数组，坏条目逐条隔离，整体损坏显示 `corrupted` 提示且不影响内置世界；编辑器支持重置损坏存档。
- 新局在 `WorldState.worldSnapshot` 冻结当前世界卡及 `schemaVersion` / `contentVersion`；读档优先使用快照，编辑或删除自定义世界不会改变进行中的对局。缺少快照的旧单局存档按 `scenarioId` 降级并在内存中补齐。
- 新增两个内置非修仙世界：
  - 都市浮沉（`urban-life`）：精力 / 人脉 / 专业能力 / 心态，职场晋升与条件结局。
  - 边陲佣兵（`fantasy-adventure`）：生命 / 战技 / 洞察 / 意志，遗迹探索与佣兵团长结局。
- 通用引擎新增世界属性标签、`setStage` 阶段推进、`allowBreakthrough` 开关和静态 NPC 支持；两个世界不进入修仙突破流程。
- 世界编辑器补齐导入预览、校验错误提示、复制编辑、导出、删除、损坏隔离提示和版本展示；修改内容后 `contentVersion` 自动递增。
- P2 后测试：122 项通过；`npm run build` 成功。

## 兼容性说明

- 旧单局存档缺少 `runId`、`worldSnapshot` 时仍可读取；前者按旧规则派生，后者按当前注册表降级并在内存中补齐。
- 旧版 `version: 1` 世界卡可继续导入；旧版自定义世界裸数组存储可读取，下次保存写为版本信封。
- `WorldState.version` 仍为 2，新增字段均为向后兼容的可选字段；局外 meta 继续使用 v2 队列结构。
- 修仙世界的既有规则、评级、天赋/装备、合成、奖励与携带逻辑未被删除；P1/P2 的既有回归测试均保留。
- 未在 P2 清理核心内部历史命名（如 `health/spirit/realmIndex`），该工作留待 P3。

## 回退方式

```bash
# 查看可用阶段标签
git tag -n1 | grep -E 'p0|p1|p2'

# 恢复到 P1 稳定点（只读检出，不改写 main 历史）
git switch -c restore/p1 backup/20261217-p1-save-safety

# 恢复到 P2 稳定点
git switch -c restore/p2 backup/20261217-p2-world-cards
```

不要直接对 `main` 执行强推；回退或修复请在新分支完成后按正常流程合并。
