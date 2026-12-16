# 版本号与发布约定

- 生效日期：2026-12-17
- 当前产品版本：`0.5.1`
- 权威来源：仓库根目录 [package.json](../package.json) 的 `version`

## 1. 产品版本

- 产品版本采用语义化版本 `MAJOR.MINOR.PATCH`。`package.json` 中不写 `v` 前缀；Git 发布标签统一写 `vX.Y.Z`，例如 `v0.5.1`。
- `package-lock.json` 的根包 `version` 必须与 `package.json` 一致；[CHANGELOG.md](./CHANGELOG.md) 记录对应版本。
- 发布标签是带说明的附注标签，只创建在通过检查的 `main` 发布提交上。已推送的版本标签不移动、不删除、不复用；需要修正时发布新的 PATCH 版本。
- `1.0.0` 之前：MINOR 表示阶段里程碑、新玩法或向后兼容的新增功能；PATCH 表示兼容修复，以及只涉及测试、文档、审计等不改变玩法行为的发布；确需不兼容调整时也提升 MINOR，并在 CHANGELOG 中说明影响。
- `1.0.0` 之后按 SemVer：不兼容变更升 MAJOR，向后兼容的新功能升 MINOR，向后兼容的修复升 PATCH。

## 2. 不要和产品版本混用的编号

| 编号 | 含义 | 是否为产品版本 |
|---|---|---|
| `P0–P6`、`P3.1-A/B/C`、`C0–C5` | 工程或内容开发阶段编号 | 否 |
| 规划文档修订号 `v1.x`（当前 `v1.2`） | [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) / [CONTENT_PLAN.md](./CONTENT_PLAN.md) 的文档修订 | 否 |
| `schemaVersion`、`contentVersion`、`WorldState.version`、`MetaProgress.version` 等 | 数据或协议版本，按各自的兼容规则演进 | 否 |
| `backup/YYYYMMDD-<主题>` | 既有历史备份标签，保留作安全快照 | 否，不新增、不当作发布版本 |

## 3. 版本历史（含追溯标签）

| 产品版本 | 代码提交 | 对应阶段 / 主要交付 |
|---|---|---|
| `v0.1.0` | `5b283b6` | 初始可玩骨架：双模式、规则、天赋与局外成长 |
| `v0.2.0` | `9845b3f` | 阶段 0-1：`GameSession` 命令层与自由行动 |
| `v0.3.0` | `1d0aa73` | 社会影响、叙事与上回余波、紧凑 UI、同行者关系、月/周/季/年时间推进 |
| `v0.4.0` | `b4b88f3` | P1：跨局奖励闭环与存档安全 |
| `v0.5.0` | `0086d19` | P2：世界卡协议、内容注册表、世界快照与两个新世界 |
| `v0.5.1` | 本次版本规范整理提交（`v0.5.1` 标签所在提交） | P3.1-A/B 审计与特征测试、C0 事件审计、规划文档 v1.2 修订、版本号规则整理 |

`v0.1.0`–`v0.5.0` 是本次整理时按既有里程碑追溯补建的版本标签；旧提交内容和旧标签均未改写，所以这些旧标签内的 `package.json` 仍保留当时的历史值。自 `v0.5.1` 起，`package.json`、`package-lock.json`、CHANGELOG 与版本标签保持一致。

既有的 `backup/20261217-*` 标签保留作历史快照，不删除、不重命名；可用 `git tag -l 'backup/*'` 查看。它们只用于追溯，不代表产品版本。

## 4. 发布前检查

1. 更新 `package.json` 和 `package-lock.json` 的版本号，并在 CHANGELOG 增加同版本记录。
2. 运行 `npm test` 和 `npm run build`，确认工作区只包含预期的发布改动。
3. 提交到 `main`，在该提交创建附注标签（如 `git tag -a vX.Y.Z -m "release: vX.Y.Z"`），再推送提交和标签。
