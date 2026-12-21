# 事件分类与触发路径（content/emergent-stories，2026-12-22，代码提交 fe1acf0）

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

**D1 同道印证回访 study-cause（独立修仙样例）**

仅 `studyCauseTrial()` 启用，内置修仙不含这条链。已有合作历史（study-cross、study-split、study-returned 任一），苏晚晴在年度结算前后存活、目标为修炼且境界提升，才写入 `study-cause-ready`。人物仍在场时，`study-cause-visit` 可参与抽取。选项随合作历史变化，可以印证或退出。完成或退出后不再出现。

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

**三波（已接入，每世界再 +32 主 +32 回访 = 64 个）**
- 20 组独立 + 12 组因果链；ID 续号 `story-urban-33..64` / `story-fantasy-33..64`，回访同挂 `-return`；
- 独立/链式事件按 minRealm 1–3 分流；链式事件要求对应先序主事件 A 行动接手，主/回访均 once；
- 全池累计 64 主 + 64 回访/世界。

**四波（已接入，每世界再 +36 主 +36 回访 = 72 个）**
- 24 组独立 + 12 组因果链；ID 续号 `story-urban-65..100` / `story-fantasy-65..100`，回访同挂 `-return`；
- 链式 after 共 12 条/世界，引用既有主事件 1–64；四波每世界 minRealm 0/1/2/3 = 24/6/4/2（独立事件 minRealm 0，链式 1–3）；
- 全池累计 100 主 + 100 回访/世界（200 个 story-* 事件）；该职级分布是为在 100 回合测试内把都市/西幻 ID 重复率压到 <15% 的取舍。
- 当前 storyEvents 仍默认关闭，UI 新局入口未接；可经 createGame 选项、覆盖率脚本或测试开启；四波普通故事本身不含条件模块。五波的 API 分流见下节。

**五波（已接入，每世界再 +24 主 +24 回访 = 48 个，含随机组合因果链）**
- 12 组独立事件 + 12 组随机组合链；ID 续号 `story-urban-101..124` / `story-fantasy-101..124`，回访同挂 `-return`；
- 随机组合链（StorySpec5）：`afterAny` 列出 2–3 个候选前置主事件，**任一前置的 A 行动接手即解锁**（condition `op:'any'` + hasFlag 节点，失败关闭）；`minRealm` 继续按职级分流；
- 情境插槽 `origin`（exclusive）：按实际命中的前置标记补入对应 `origins` 文本，同一链事件随游玩历史呈现不同因果叙事；多前置同时命中时按声明优先级取第一个，确定性可复现；
- 全池累计 124 主 + 124 回访/世界（248 个 story-* 事件）。

## 二、事件选择路径（每回合）

五波开启后，都市和西幻的动态池始终包含带条件的事件。手动和看海的 API 事件请求都由 `ApiDriver.useLocalEventPool` 在准入筛选前交给本地驱动，即使当前没有解锁任何组合链，也不会请求模型。普通界面新局未传入 `storyEvents`，都市项目勾选框只控制项目线。下图展示本地抽取流程。

```
createGame(scenario, mode, seed, options)
  ├─ options.growthRules='v2'        → 成长新规则初始状态（仅内置修仙）
  ├─ options.urbanProjectLive=true   → flags += urban-project-live
  └─ options.storyEvents=true        → flags += story-events-live
        │
presentTurn(state, scenario)
  1. 候选池 = 静态 eventPool + buildDynamicEvents(state)
     （urban-project 调整、story-* 库按 flags 注入）
  2. 准入 eligibleInstance 逐项过滤：
     weight>0 · 有选项 · minRealm · requiredFlag/excludedFlag
     · once（时间线查重） · cooldownTurns · ChoiceRequirement · canPresentEvent
     · 带 condition/slots 的再过 resolveModularEvent 情境组合（失败关闭回兜底）
  3. dynamicEventWeight 动态权重：
     未出现 ×1.6；已出现 ÷(1+次数×0.6)；距上次 ≤3 回合 ×0.1，≤6 ×0.35，≤10 ×0.7
  4. 近 3 回合回避：先排除近 3 回合同 ID 或同标题事件，若无候选则依次缩至 2、1 回合，仍为空才回 quiet-interlude
  5. pickWeighted 确定性抽取（局内种子）→ pending 冻结 → 存档可原样恢复
        │
applyChoice / applyAutoTurn
  结算数值与标记 → 写时间线 → 解锁下游事件（回访/链式/静态 once 链）→ 回合推进
```

静态事件与已解锁的故事同池抽取。故事尚未耗尽时，静态事件也可能重复。职级和是否接手前置事件会改变每局可用的故事数量。

## 三、重复率基线（200 种子；scripts/story-coverage.mjs）

`--turns=N` 设置每局最大回合数，省略时默认 30。下表为二波阶段的 30 回合历史记录：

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

二波阶段 30 回合目标达成（历史）：都市/西幻 ID 重复率均压到 5% 以下（200 种子 × 30 回合自测；30 回合内实际观测 53–55/64 个事件，链式事件需职级与前置标记逐步解锁）。

### 二波 30 回合结局率变化（历史，tvj8la 两轮复测观察）

二波后三个含涌现配置在 30 回合内的结局率同步下降：都市 11.5%→2.0%、西幻 12.0%→4.0%、都市项目 16.5%→3.0%；cultivation 不变。原因：
1. 现有结局均挂在静态世界卡的 once 链与隐藏分支上（如合伙人、佣兵团长、背誓者），一次性故事池扩大后，静态链事件在 30 回合内被抽到的次数减少，达成结局条件的局随之减少；
2. 结局率口径为「30 回合内 status=ended 的比例」，未完结的局仍在正常推进，并非卡死或异常终止。

即：这是二波 30 回合口径下内容扩容带来的节奏变化（每局叙事更长、结局更晚），不是规则缺陷。是否接受该节奏、或后续为故事链接入专属结局，留待制作人验收时定夺。

### 四波 100 回合基线（200 种子，`--turns=100`，storyEvents 开）

| 配置 | ID / 正文重复率 | 近3重复率 | 间奏率 | 结局率 | story 覆盖 |
|---|---|---|---|---|---|
| urban-life | 10.6747% / 10.6747% | 7.2330% | 0% | 77.5% | 168 / 200 |
| fantasy-adventure | 6.6062% / 6.6062% | 4.6353% | 4.3190% | 57.0% | 172 / 200 |
| urban-project | 9.1756% / 9.1756% | 5.9920% | 0% | 84.5% | 173 / 200 |
| cultivation | 76.7287% / 74.9760% | 0% | 0% | 85.0% | 0（未接入） |

- 四波目标：都市/西幻 ID 重复率均 <15%，达成；都市项目约 9.18%。较三波 100 回合（都市 41.45%、西幻 29.60%、都市项目 43.31%）继续下降。
- 四波后 100 回合结局率：都市 77.5%、西幻 57.0%、都市项目 84.5%，修仙 85.0%；较三波 100 回合（55.5%、28.5%、54.5%）上升。口径为最多 100 回合时 `status=ended` 的局数占比；可能与四波低职级事件增加、A 行动消耗气血有关，需制作人验收时决定是否接受，或后续为故事链接入专属结局/调速。

### 五波 100 回合基线（200 种子，`--turns=100`，storyEvents 开；含随机组合因果链）

| 配置 | ID / 正文重复率 | 近3重复率 | 间奏率 | 结局率 | story 覆盖 |
|---|---|---|---|---|---|
| urban-life | 6.8201% / 6.8201% | 3.9422% | 0% | 81.5% | 188 / 248 |
| fantasy-adventure | 4.8999% / 4.8999% | 3.1050% | 2.9680% | 61.5% | 194 / 248 |
| urban-project | 6.2178% / 6.2178% | 3.5781% | 0% | 87.0% | 185 / 248 |
| cultivation | 76.7287% / 74.9760% | 0% | 0% | 85.0% | 0（未接入） |

- **计入提前结局的三组汇总 ID/正文重复率均低于 10%**（都市 10.67%→6.82%、西幻 6.61%→4.90%、都市项目 9.18%→6.22%）。近3 重复率均 ≤3.95%。
- 随机组合链准入与情境补文经定向测试验证：任一前置解锁、按实际前置补文、多前置按优先级确定、旧档无标记零故事事件。
- 结局率继续上升（都市 81.5%、西幻 61.5%、都市项目 87.0%），本次统计未分离各因素的影响；修仙未接入，100 回合重复率 76.7%，如需同标准需另立文本库。
- 验证：`npm test` 453/453、`npm run build` 通过、8/8 存读抽查通过；测试数 452→453 为五波随机组合链专项。

### 五波实际玩满 100 回合的局

运行 `npm test` 后执行 `node scripts/story-coverage.mjs --stories --turns=100`。每组使用种子 1–200，看海自动选择。上表统计所有局，下表的 `fullLength` 仅统计第 100 回合已结算的局，包括恰在这回合结束的局。逐局统计同一 ID 第二次及以后的出现次数，再跨局求和，除以这些局的非间奏事件总数。

| 配置 | 满百局数 / 200 | 重复次数 / 非间奏事件 | ID 重复率 |
|---|---:|---:|---:|
| 都市 | 38 | 656 / 3800 | 17.26% |
| 西幻 | 77 | 684 / 7193 | 9.51% |
| 都市项目 | 29 | 553 / 2900 | 19.07% |
| 修仙对照 | 31 | 2573 / 3100 | 83.00% |

三组涌现配置中，仅西幻满百局的汇总值低于 10%。满百局受选择路线和结局条件影响，不代表手动玩家的分布。后续应同时对照满百局数、重复率和间奏率，避免因流程缩短或间奏变多而高估改善。

**六波（已接入，每世界再 +16 主 +16 回访 = 32 个，针对玩满百回合的长局补强）**
- 12 组 minRealm 0 独立事件补强早期池 + 4 组 `turnGte`（40/50/60/70）按回合解锁事件，ID 续号 `story-urban-125..140` / `story-fantasy-125..140`，回访同挂 `-return`；
- `minTurn` 经 condition `turnGte` 实现：不依赖职级，玩到指定回合即解锁，解决「职级不升的长局后期无新内容」问题；
- 全池累计 140 主 + 140 回访/世界（280 个 story-* 事件）。

### 六波 100 回合基线（200 种子，`--turns=100`，storyEvents 开）

| 配置 | ID / 正文重复率 | 玩满 100 回合局数 | 长局 ID/正文重复率 | 结局率 | story 覆盖 |
|---|---|---|---|---|---|
| urban-life | 1.1467% | 12 | **3.0833%** | 94.5% | 190 / 280 |
| fantasy-adventure | 0.8282% | 38 | **1.7119%** | 82.5% | 186 / 280 |
| urban-project | 1.1304% | 12 | **3.2500%** | 94.0% | 190 / 280 |
| cultivation（对照） | 76.7287% | 31 | 83.0% | 85.0% | 0（未接入） |

- Cinnamon fullLength 口径下，五波长局重复率都市 17.26%、都市项目 19.07% 超线；六波后全部 <10%（都市 3.08%、都市项目 3.25%、西幻 1.71%），全量口径重复率约 1%。
- 结局率进一步上升（都市 94.5%、西幻 82.5%、都市项目 94.0%），玩满百回合的局相应减少；长局与结局节奏如何权衡，仍由制作人验收时定夺。
- 验证：`npm test` 454/454（新增六波 turnGte 准入专项）、`npm run build` 通过、8/8 存读抽查通过。
