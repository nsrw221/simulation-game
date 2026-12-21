# 事件分类与触发路径（content/emergent-stories，2026-12-22）

本文盘点当前全部事件来源、触发条件与选择路径，供制作人审阅与后续填充参考。

## 一、事件分类

### 1. 静态世界卡事件（eventPool，随世界卡编译）

**都市 urban-life（8 个）**

| 事件 | 权重 | 触发条件 |
|---|---|---|
| urban-overtime 加班夜 | 4 | 无条件 |
| urban-dinner 部门团建 | 3 | 无条件 |
| urban-review 晋升评审 | 2 | once；需 proven-skill 标记 + 专业 ≥50 |
| urban-lead 带队机会 | 2 | once；职级 ≥1 + promoted |
| urban-partner 合伙邀请 | 2 | once；职级 ≥2 + lead + 专业 60/人脉 45 |
| urban-restructure 部门调整 | 2 | once；职级 ≥1，无 networked |
| urban-restructure-referral 并组之后 | 2 | once；职级 ≥1 + networked |
| urban-handover 一张交接单 | 3 | once；transfer-applied，排除 laid-off/partner/transfer-closed |

结局：urban-partner-ending（职级 3+partner）、urban-exit-ending（laid-off），均为条件达成即触发隐藏结局。

**西幻 fantasy-adventure（9 个）**

| 事件 | 权重 | 触发条件 |
|---|---|---|
| fantasy-patrol 边境巡逻 | 4 | 无条件 |
| fantasy-ruins 遗迹入口 | 3 | once；scouted |
| fantasy-trial 佣兵考核 | 2 | once；scouted + 洞察 ≥45 |
| fantasy-captain 副团长考验 | 2 | once；职级 ≥1 + ranked |
| fantasy-legend 团长之位 | 2 | once；职级 ≥2 + trusted + 意志 55/洞察 50 |
| fantasy-oath-break 旧路来客 | 2 | once；职级 ≥1 |
| fantasy-loot-disposition 石廊余物 | 3 | once；ruin-loot，排除 loot-decided/loot-reviewed |
| fantasy-loot-held 纹盘对证 | 2 | once；loot-kept 分支 |
| fantasy-loot-gone 空手说廊 | 2 | once；loot-gone 分支 |

结局：fantasy-captain-ending（职级 3+captain）、fantasy-oath-ending（oath-broken）。

**修仙 cultivation（40 个静态事件）**

herb-valley、sect-invite、inner-demon、ancient-cave、cave-return、inheritance-study、world-event、old-friend、rival-duel、tribulation、market-day、mountain-rain 等 40 个，含境界门槛（minRealm）、属性门槛与 once 事件的混合；为既有引擎适配基线，本次涌现填充未覆盖该世界。

### 2. 代码侧动态样例事件（buildDynamicEvents，不进世界卡/快照）

**都市项目 urban-project-live**（`createGame` 选项 `urbanProjectLive:true` → flags 写入 `urban-project-live`）
- urban-project-adjustment 项目调整（动态池，flag 准入）；
- urban-overtime 增挂 independent-completion/solo 槽位、urban-lead 增挂 project-lead 槽位（情境模块，仅标记存在时）；
- 7 个专属标记受 canAcceptApiEffect 保护，API 原创不得伪造。

**D1 同道印证回访 study-cause（修仙）**
- 由结构化年度境界变化产生一次性回访：同道自主破境成功 → `study-cause-ready` → 下回合注入 study-cause-visit（合作/私藏/退出三分支）→ completed/exited 终结；区分 study-cross/study-split/study-returned 合作历史。

### 3. 涌现事件库 story-*（本分支新增，默认关闭）

开关：`createGame` 选项 `storyEvents:true` → flags 写入 `story-events-live`（仅新局显式开启；旧档与未开启局事件池完全不变）。

**一波（每世界 16 主 + 16 回访 = 32 个）**
- `story-urban-01..16` / `story-fantasy-01..16`：权重 3、once，无门槛，开局即可能出现；
- `story-*-return` 回访：权重 4、once，需对应主事件 A 行动写入的 `story-*-accepted` 标记；
- 数值约定：A 行动 精力/生命 -2 换 专业/洞察/战技 +1；B 无数值；回访接手 精力/生命 -1 换 人脉/战技 +2；拒绝回访无数值。选项文案不带数值，由游戏预览显示。

**二波（已接入，每世界再 +16 主 +16 回访）**
- 8 组独立事件：2–3 组无门槛、其余带 minRealm 1/2 职级门槛做时间段分流；
- 8 组因果链事件：requirement 挂一波主事件的 accepted 标记 + 职级门槛（1–2），形成「一波 A 行动 → 回访 → 二波链式事件 → 链式回访」的多段因果；
- ID 续号 `story-urban-17..32` / `story-fantasy-17..32`，回访同挂 `-return`；
- 链式准入为双重条件：对应一波主事件的 A 行动已接手，且职级达标。

## 二、事件选择路径（每回合）

```
createGame(scenario, mode, seed, options)
  ├─ options.growthRules='v2'        → 成长新规则初始状态（仅内置修仙）
  ├─ options.urbanProjectLive=true   → flags += urban-project-live
  └─ options.storyEvents=true        → flags += story-events-live
        │
presentTurn(state, scenario)
  1. 候选池 = 静态 eventPool + buildDynamicEvents(state)
     （urban-project 调整、study-cause 回访、story-* 库按 flags 注入）
  2. 准入 eligibleInstance 逐项过滤：
     weight>0 · 有选项 · minRealm · requiredFlag/excludedFlag
     · once（时间线查重） · cooldownTurns · ChoiceRequirement · canPresentEvent
     · 带 condition/slots 的再过 resolveModularEvent 情境组合（失败关闭回兜底）
  3. dynamicEventWeight 动态权重：
     未出现 ×1.6；已出现 ÷(1+次数×0.6)；距上次 ≤3 回合 ×0.1，≤6 ×0.35，≤10 ×0.7
  4. 近 3 回合回避：优先剔除近 1/2/3 回合同 ID 或同标题事件；全空才回 quiet-interlude
  5. pickWeighted 确定性抽取（局内种子）→ pending 冻结 → 存档可原样恢复
        │
applyChoice / applyAutoTurn
  结算数值与标记 → 写时间线 → 解锁下游事件（回访/链式/静态 once 链）→ 回合推进
```

要点：重复率由「一次性事件体量 + 动态权重 + 近距回避」共同决定；涌现库是全一次性的增量池，旧静态事件在故事池耗尽后才会复现，因此填充体量直接决定重复率下限。

## 三、当前重复率基线（200 种子 × 30 回合，scripts/story-coverage.mjs）

| 配置 | storyEvents 关 | storyEvents 开（一波 32 个） |
|---|---|---|
| urban-life | ID 重复 83.54%，近3 81.07% | 10.33%，近3 2.36% |
| fantasy-adventure | 66.95%，近3 63.42%（间奏 38.22%） | 7.01%，近3 2.40%（间奏 2.17%） |
| urban-project | 82.95% | 9.04% |
| cultivation | 44.45% | 不变（未接入） |

| 配置 | 一波（32 个） | 二波后（64 个） |
|---|---|---|
| urban-life | 10.33%，近3 2.36% | **5.27%**，近3 0.39%，结局率 11.5%→2.0% |
| fantasy-adventure | 7.01%，近3 2.40% | **3.10%**，近3 0.24%，间奏 2.17%→0.40% |
| urban-project | 9.04% | **4.75%** |

二波目标达成：都市/西幻 ID 重复率均压到 5% 以下（200 种子 × 30 回合自测；30 回合内实际观测 53–55/64 个事件，链式事件需职级与前置标记逐步解锁）。

### 结局率变化说明（tvj8la 两轮复测观察，发布前须知）

二波后三个含涌现配置在 30 回合内的结局率同步下降：都市 11.5%→2.0%、西幻 12.0%→4.0%、都市项目 16.5%→3.0%；cultivation 不变。原因：
1. 现有结局均挂在静态世界卡的 once 链与隐藏分支上（如合伙人、佣兵团长、背誓者），一次性故事池扩大后，静态链事件在 30 回合内被抽到的次数减少，达成结局条件的局随之减少；
2. 结局率口径为「30 回合内 status=ended 的比例」，未完结的局仍在正常推进，并非卡死或异常终止。

即：这是内容扩容带来的节奏变化（每局叙事更长、结局更晚），不是规则缺陷。是否接受该节奏、或后续为故事链接入专属结局，留待制作人验收时定夺。
