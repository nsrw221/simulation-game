# 单局存档 v3 迁移说明（T1-B）

- 基线：分支 `feature/unified-world-clock`
- 涉及提交：T1-B 日级时间持久化
- 影响范围：仅单局 `WorldState` 内部存档结构；`WorldModule` 世界卡协议（`schemaVersion: 2`）、局外 `MetaProgress.version`（仍为 2）和 `WorldSnapshot` 协议未变。

## 1. 数据结构变化

| 位置 | v2 | v3 | 说明 |
|---|---|---|---|
| `WorldState` | `version: 2`，无 `day` | `version: 3`，`day: 1–7` | `year/month/week/day` 为唯一权威历法坐标；不再存储重复的整数日索引，由 `dateToDayIndex()` 派生 |
| `TimelineEntry` | `year/month?/week?` | 增加 `day?: 1–7` | 新历史记录写入 `day`；旧记录迁移为已有周次的第一日（`day: 1`） |
| `LogEntry` | `year/month?/week?` | 增加 `day?: 1–7` | 同上 |
| 初始状态日志 | 无 `month/week/day` | `month: 1, week: 1, day: 1` | 新开局即携带完整日级日期 |

界面与 API 上下文通过 `formatGameDate()` 使用同一日级坐标；周推进显示包含“第 N 日”（如 `第 1 年 2 月第 3 周第 4 日`），月/季/年粒度在日不为 1 时显示“第 N 日”。未开启日推进 UI。

## 2. 旧档迁移规则

`decodeWorldState()` 接受 `version` 1、2、3：

- **v1 / v2 旧档**：
  - 缺少 `month` → 迁移为 `1`；缺少 `week` → 迁移为 `1`；缺少 `day` → 迁移为 `1`（已有周次的第一日），不伪造更细历史精度。
  - 保留：`characters`（属性、寿命、阶段、特质、记忆、好感、关系、最近行动）、`flags`、`log`、`timeline`、`society`、`worldSnapshot`、`pending`、`rngState`、`runId`、`ending`、`endingRank`、`status`、`paused`、`autoPlay`、`timeUnit`、`seed`、`turn`。
  - `TimelineEntry` / `LogEntry` 缺少 `day` 时补齐为 `1`，其余内容不变。
  - 迁移结果返回 `version: 3`，内存迁移**幂等**：再次解码或写入后重新读取结果一致。
- **v3 存档**：必须携带合法 `month`（1–12）、`week`（1–4）、`day`（1–7）；缺失或越界视为无效存档并拒绝加载，不再静默补值。
- **v1 / v2 显式携带的 `day`**：合法值（1–7）保留；非法值拒绝加载。

## 3. 兼容性限制

- **新版程序读取旧档**：支持 v1 / v2 / v3，旧档在内存中规范化到 v3；下次保存会写成 v3。
- **旧版程序读取新版存档**：旧版 `decodeWorldState` 只接受 version 1/2，读取 v3 时会判定存档无效（返回 `null`，界面按损坏存档提示并尝试备份）。因此升级前建议保留现有单局存档备份；如需回退版本，不能直接读取升级后的 v3 存档。
- **世界卡与世界快照**：本轮未改 `WorldModule` schema 或 `WorldSnapshot` 内容，旧世界卡、自定义世界与冻结快照继续可用。
- **待选回合**：`pending` 原样保留，读档后继续使用已实例化的事件与选项，不重新抽取参与者或重算随机数。
- **跨局奖励**：迁移只发生在读取/保存解码层，不调用结局结算或奖励准备钩子；`runId` 与 `endingRank` 保留，奖励幂等键不变，不会重复领取或重复生成。
- **已发生事件**：不重新执行任何事件；`timeline`、`log` 仅补齐缺失的 `day: 1`，条目数量与顺序不变。

## 4. 已覆盖的测试

- 日级完整存档/读档与月推进保留日偏移。
- v2 旧档迁移（缺 `day`、缺 `month/week`）与迁移幂等。
- v3 缺少/非法日期字段拒绝加载。
- 旧档 `pending` 完整保留且 `resume()` 不重抽。
- 已结局旧档加载不触发 `onBeforeEndingCommit`，`runId` / `endingRank` / 历史保留。
- 纯时钟层非法输入（NaN、Infinity、小数、超出安全整数）拒绝与零时长、分段推进一致性。

## 5. 尚未处理的后续项

- 玩家局内自由切换日/周/月/季/年推进尺度。
- 不同行动的独立耗时。
- 长时间推进中途事件打断。
- 持续事务、结构化因果关系、事件总线与信息传播。
- 从回合数冷却迁移为真实时间冷却。

以上属于后续阶段，本轮不实现；当前 `WorldState.version` 3 只增加日级日期与周期调度基础，不改变现有事件结算与年度演化顺序。
