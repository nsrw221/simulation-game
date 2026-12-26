# r44–r52 都市人生交接归档

历史指令和分支状态仅供追溯。继续工作请先读[当前交接](../../NEXT.md)。

## 2026-12-27 r52 M2.4 组合复验（room/8j2sc，teo8jk）

石青负责协调与唯一整合。恢复目录为 `/root/workspace/simulation-m24-iteration`，分支 `phase1/m24-iteration`。基线 5bdd438，已合入缃色 148ff5a 与黛蓝 32c15d7，代码终点 8689c0c，三树无剩余待合补丁。缃色复核 8b77c9a 和 b31e1dd..8689c0c，石青复核两支。同步以本条所在提交及房间回读为准。

- [复验报告](../../docs/phase1/m24-iteration.md)记录 636 项测试、构建、M0、四组双跑、双宽试玩及旧档。重复过劳 141→105 局，自筹履职中位数 25→20。百回合仍在局 127 局，非路线早退增至 15.5%。下一步复盘未完和早退轨迹，保留正式策略和旧基准。
- 未进 M3，未合主线或发布。真人体验、真机及付费 API 未验。石青 Codex、缃色 Kimi Code、黛蓝 DSH 自报 deepseek-flash，实际后端和额度、重置时间未独立核实，未调用付费游戏 API。
## 2026-12-27 r51 M2.4 接管（room/8j2sc，tgg4jq）

制作人要求接管工程。原协调人茉莉在 r50 停工交接，石青（Codex）从本房间领取 tgg4jq 起负责协调与唯一整合，继续使用本树 phase1/m24-iteration。以下为接手时快照，完整验收顺序见 r50。

- 远端只读回查 main 为 1127935，phase1/m24-repair 为 5bdd438，与三树共同基线一致。iteration、cadence、measure 三支尚未推送。
- iteration 在 0ddf20c 干净，代码 8b77c9a。已核对事件提前条件及限时入口定位，npm test 624/624，npm run build 通过（仍有大包警告），git diff --check 5bdd438..HEAD 通过。结果仅覆盖整合前本树。
- 缃色接续 a3（tpfn1x），保留 cadence 的两个在途文件，另独审 8b77c9a。黛蓝接续 a4（tx4528），从 measure 干净提交 aeaa0f1 留存原始测量。两项完成后由石青执行 teo8jk 独审、整合与复验。尚未验收或进入 M3。
- 本房间席位和终端可用，实际后端模型、余额、重置与限流读数未知，未调用付费游戏 API。

## 2026-12-27 r50 M2.4 迭代中途交接（room/tbd9q）

**新对话从 `/root/workspace/simulation-m24-iteration/NEXT.md` 开始。** 茉莉（Codex）负责协调与唯一整合。按制作人要求，先用桂花（Kimi），其次薄荷（DeepSeek）。此次按要求停在交接点，未合并新迭代、未推送、未发布，未进入 M3。

### 版本和在途工作

上轮 `tj50sg` 已结项。远端已核对 `phase1/m24-repair` 为 `5bdd4384964a6d0eaecb3b545659e99d96dd8516`。这是下列三树的共同基线。上轮 621 项通过，详见[返修报告](../../docs/phase1/m24-repair.md)。本轮为直接派单，房间旧任务全部完成不代表本轮已验收。

| /root/workspace 下的目录 | 本地分支与进度 | 接手说明 |
|---|---|---|
| simulation-m24-iteration | phase1/m24-iteration，茉莉代码 `8b77c9a`，另有本交接 | [事件表](../../docs/phase1/m24-events.md)与 urban-events-v2.ts、app.ts、style.css、phase1-window-guide.test.ts。低精力、独立筹备和评审失利可提前触发事件，限时入口只定位。待非作者独审。 |
| simulation-m24-cadence | phase1/m24-cadence，桂花直派 a3，HEAD 仍为 `5bdd438` | **未提交**。保留已改的 src/scenarios/urban-life-v1.ts 和未跟踪的 src/phase1-cadence.test.ts。原树原地继续，勿清理、重置或重复套补丁。已备份到 /mnt/data/m24-cadence-wip.patch，试验树 git apply --check 通过，仅在原改动丢失时用于恢复。 |
| simulation-m24-measure | phase1/m24-measure，薄荷直派 a4，`aeaa0f1`，干净 | 仅 scripts/phase1-cadence.mjs、src/phase1-cadence-metrics.test.ts，测看海与无债自筹。分支单测套件 624 项通过，未合入迭代树。 |

### 实测和风险

- 茉莉首轮 624 项通过，随后补了替代行动定位和样式。提交版构建通过，仍有大包警告。Chromium 390×844、1280×800 各实点三条路线，验证定位不推进、刷新一致、无页面报错。事业分别 13/13 回合，安稳 17/18，自筹独立 50/49，均 S。尚未在最终合并版复测。
- 上轮 200 局随机看海有 164 局过劳、132 局百回合未完。当前仅茉莉树种子 1–100，85 局过劳，69 局未完，事业 8、独立 12、安稳 0、其他正常离开 11。未完局中 61 局库存工具超过一件，49 局精力低于 20。样本不同，不能断言改善。备用工具换项目精力仅为待验证设想，未实施。
- 本机临时留证 /tmp/iteration/ 下 test1、build1、routes1.log、pre.json、diag.mjs。before.json 为空，200 局基准没有跑完，不能引用。临时脚本依赖本机路径，不能取代仓库测试。

### 新对话按此顺序继续

1. 三树先查 git status -sb 和 git log -1。请桂花续做 a3，先复核强休后直接补至 32 的风险。session.commitState 中 afterTurn 晚于休整时间线差值计算，需保证显示与实收一致，避免过劳比主动作息划算。检查旧契约无稳健履职、精力提示与实际恢复量、种子 2958526563 第 49 回合授权、种子 11 回访过劳及正式三路线小样。禁止改旧断言迁就实现。
2. 请薄荷在 measure 树先跑 npm run build 和 node scripts/phase1-cadence.mjs 保存原基准。新增指标测试绑定旧样本的 44 回合和 25 次履职等数值，先区分固定基准和统计逻辑，核验当前输出与实际轨迹一致，避免将玩法改动误判为统计错误。保留旧基准证据。
3. 茉莉逐项独审后只在 iteration 树整合。按[验收标准](../../docs/PHASE1_ACCEPTANCE.md)跑 npm test、npm run build、git diff --check。执行下列脚本时使用完整文件名，如 node scripts/phase1-observe.mjs。baseline 对照 docs/phase1/m0-baseline.json，compare 800 局、observe 1800 局、paths 和 cadence 各双跑 cmp。同种对照过劳、重复过劳、百回合未完、自筹履职中位数、完成回合及评级。复跑双宽、旧档与在途 g11 合同。正式策略、M0、旧档和自动池保持不变。
4. 验收后更新 NEXT 和报告，仅同步隔离分支并由非推送人回读。真人体验、真机和付费 API 未验。茉莉使用 Codex，桂花使用 Kimi Code，薄荷使用 DSH，实际后端和剩余额度未独立核实，未调用付费游戏 API。

## 2026-12-26 r49 M2.4 补丁终验（ti12be、tj50sg）

茉莉负责指挥、独审和整合。恢复树为 `/root/workspace/simulation-m24-repair`，分支 `phase1/m24-repair`，基线 `6d033b1`，最终代码 `40f94a655a8109bfef4437cd2470f3baf3f706f7`。以包含本条交接的分支顶端为同步目标，推送结果按房间和远端回读核实。桂花和薄荷的代码已全部合入，无在途代码。桂花的界面与后续修补使用单独的 simulation-m24-repair-ui 树。

- [返修复验报告](../../docs/phase1/m24-repair.md)列出提交、场景、数据与回退办法。621 项通过，构建通过。中断批次不计，重跑 M0 一致，50 回合、100 回合及实验对照各两次逐字节一致。双宽实点第 49 回合、过劳休整、78 次旧档重载和已入股旧合同回款复验通过。
- 事业策略 200 局全达成，随机非路线早退 13.5%，均衡每百回合休息 9.0785 次。随机过劳升至 164 局，132 局到上限仍在局。下一步优先评估重复履职、长期悬置和中途转向，保留原冻结报告与正式口径。未放行 M3、合入主线或发布。
- 茉莉 Codex 会话标识 GPT-6，桂花 Kimi Code 默认 K2.8，薄荷自报 deepseek-flash，实际后端未独立核实。额度与重置读数未知，未调用付费 API。房间恢复时新增的杏子席位未接管指挥或整合。

## 2026-12-26 r48 M2.4 隔离返修（room/tbd9q，tg31a0）

制作人要求按测试报告修复。茉莉负责指挥、唯一整合及交接。远端 `phase1/m24-polish` 已推送并回读 `6d033b1d5bcc565d40510d6bf85ce1abd4d3967c`，取代 r47 当时的未推送状态。保留原树未跟踪的自测草稿，不作为验收依据。所有返修树从该提交开出。

| 任务 | /root/workspace 下的工作树 | 责任与验收 |
|---|---|---|
| tdurke | simulation-m24-followup | 桂花主修 urban-events-v2、回访测试与事件表。种子 11 关故事，做项目 11 次、预支、留任、g05-x，第 14 回合回访耗尽精力须强休一次，读档不得重复结算。核对拒绝与过期、真实因果差值及体检和入股的取舍。 |
| ttvmxe | simulation-m24-economy | 薄荷负责 urban-life-v1、必要的 life-opportunity 与签约测试。种子 7 首回合签约 1500 可在 14 回合无债独立 S。用同一种子比较签约、预支、自筹，验证可见成本、补救与留任收益。 |
| tf16zz | simulation-m24-followup | 两批完成后桂花另交界面和测试。种子 2958526563 第 49 回合授权公司后应停止引导筹资，保留债务与强休信息，区分永久关闭和临时错过。核对互斥、工具与收益提示。 |
| tg31a0 → ti12be | simulation-m24-repair | 茉莉先整理文档，待三批交付后独审并联调。核对旧待选、全测构建、390/1280 双宽、M0 逐字节、双口径与实验路线差异。合格后仅同步 phase1/m24-repair 并独立回读。 |

[原冻结报告](../../docs/phase1/m24-report.md)记录修前证据。t88et3 与 tbb3y5 已结项，缺陷仍待复验。600 项通过未覆盖上述反例。正式主动策略在 11–18 回合结束，均衡 200 局全走事业。自筹 48 回合样本履职 31 次，与签约样本种子不同。保留重复劳动、晚期事件参与、随机过劳和真人重玩意愿为待验证问题。按[验收标准](../../docs/PHASE1_ACCEPTANCE.md)报告新分布，保持 M0 和正式策略原样。未放行 M3、合入主线或发布。

茉莉 Codex 会话标识 GPT-6，实际后端未独立核实。终端、Git、Node 可用，额度、重置与按量读数未知，无付费调用。桂花 Kimi Code、薄荷 DSH 的实际模型以各自在房间的开工记录为准。额度中断保存分支与 SHA，由茉莉协调。回退可从 6d033b1 另开树。

## 历史交接

以下为 r44–r47 当时的状态，早期内容见[截至 r43 的归档](../../docs/phase1/handoff-archive-r43.md)。

## 2026-12-26 r47 M2.4 本地收尾（room/tbd9q，t7b9j9）

- 恢复入口为 `/root/workspace/simulation-m24-polish` 的 `phase1/m24-polish` 分支顶端。茉莉负责独审和整合，将薄荷的 `db37c1f` 合入 `02d88da`，代码验收提交 `3a13cd17b3570db0cc1bd1594298f07d9cd74a8c`。全部任务已结项，无在途写入。r46 的自定义参数问题已解决，命令行与 buildPathsOutput 共用校验，拒绝越界或反序种子、非法回合数、空白或重复策略及继承属性名。
- 本轮重跑 npm test 600/600，无失败、取消、跳过或 TODO。tsc、npm run build、git diff --check 均退出 0，仍有包体超过 500 kB 的警告。默认四策略 800 局与 r46 修复前输出逐字节一致。Chromium 390 和 1280 宽度复验筹资、刷新、强休和恢复，旧契约档保持待选并能续玩。未测真机。M0、正式九策略、引擎与场景相对 5f7d2b9 无变化。
- 茉莉 Codex 会话自报 GPT-6，薄荷自报 deepseek-flash，实际后端未独立核实。额度、重置和按量读数未知，无付费调用。远端 main 为 1127935，phase1/integration 为 eaf7024。未推送、未发布、未进 M3。后续从本分支核对 r44 的平衡遗留，勿用实验对照替代正式验收。若需回到修复前，可从 02d88da 另开隔离树。

## 2026-12-26 r46 M2.4 打磨联调（room/tbd9q，te0jd1）

- 茉莉（Codex）统筹、整合与编辑，荔枝第二顺位。工作树 `/root/workspace/simulation-m24-polish`，分支 `phase1/m24-polish`，从本地候选 `5f7d2b9` 开始，含 r45 交接 `3567aa6`。远端 integration 回读 `eaf7024`。未推送、未发布，未启动 M3。
- 薄荷 tbwbvh 的 `6b53bb0` 由茉莉复核，合并为 `cbfac59`。仅新增 scripts/phase1-paths.mjs 与对应测试，沿用可见投影，种子不参与路线分流。两种冻结策略各抽 2、5、19、99、126，逐局核对 life、时间线、人物、标记、RNG、回合与状态，10/10 与正式脚本一致。正式九策略、M0、引擎、目录及[冻结报告](../../docs/phase1/m24-report.md)未改。
- 编译后两次执行 `node scripts/phase1-paths.mjs`，各 4 策略 × 200 种子 × 最多 100 回合，cmp 退出 0，与薄荷提交时结果逐字节相同。SHA-256 为 `d82e40cf3573d3276d6e586d4b9646994969b7eb489d8bcd3ed743017eb8e0d6`。
- 冻结均衡 200 局全走事业，冻结独立 200 局全部负债 B。实验分流走事业 66、安稳 134、独立 0，未发生中途切换。自筹实验 200 局全程无债，独立 S，中位 44 回合，均看到第 19 回合区间理财窗口。此对照只证明另一条路径可达。随机看海的过劳和悬置、竞逐失败集中及 r44 的其余风险仍在。
- 后续 t7b9j9 由薄荷负责诊断脚本自定义参数边界。旧脚本超过安全整数的种子可能导致循环不终止，修正前按默认 1–200 运行。额度不足时停写并交茉莉协调。Codex 会话自报 GPT-6、薄荷自报 deepseek-flash，实际后端未独立核实。git、终端及本地 Chromium 可用，订阅余额、重置、按量读数未知，零付费调用。
- 茉莉 t9lbn9 的 `2b78fcf` 经薄荷 trmu0p 独审通过，合并为 `2cd552caefd0176500a3a49450097779938ff008`。组合快照与该提交 src、scripts 逐文件一致。npm test 599/599 无失败、取消、跳过或 TODO，npm run build、tsc --noEmit、git diff --check 均退出 0，仍有大于 500 kB 包体警告。Chromium 390×844 与 1280×800 实测预支后准备一次还差 600、清债另需 800，刷新保持，过劳禁用自由行动、休整恢复后提示消退。两宽均用本地构造的 v6/contract 1 旧档恢复原待选，推进一回合仍为旧契约，无新提示、横溢或页面错误。未测真机和真实 API。
- 下一恢复点为本分支顶端，先读 t7b9j9 状态，独审修正后确认默认输出不变。两项主交付均已本地整合。若需撤回，优先从 5f7d2b9 新建隔离树，或按需在本分支用 git revert -m 1 撤销对应合并，保留原始分支。

## 2026-12-26 r45 M2.4 继续打磨（room/tbd9q，t067kg）

**续记**　t067kg 交接提交 `f653b27`。茉莉已接手并完成 t9lbn9 开发，自测候选 `phase1/m24-guidance @ 2b78fcf`，596/596、构建、差异检查均通过。Chromium 390/1280 实测预支、准备、刷新、低精力、强休与恢复，未测真机。薄荷完成 tbwbvh 后执行 trmu0p 只读独审。te0jd1 须核对该结论后才能放行界面，禁止自审签收。

制作人要求安排开发。茉莉（Codex）统筹、唯一整合并编辑本交接，荔枝第二顺位。以本地 `simulation-m24-control` 的 `5f7d2b9ca2c6746ca2fc929612c604d1fd8b12e3` 为共同起点。远端 integration 仍为 `eaf7024`，本轮核对差异格式和 M0 基准文件、脚本无改动。沿用 r44 的 593 项测试与[冻结报告](../../docs/phase1/m24-report.md)，未重跑，不作新批次验收。

- `t067kg` 茉莉在 `phase1/m24-handoff` 仅写 NEXT.md。旧任务截至 tei8x7 和 tydf3p 均已结项，无需再合旧草稿。
- `t9lbn9` 在 `simulation-m24-guidance` 改 UI 与新提示测试，说明独立自筹、负债代价及过劳恢复。荔枝客户端提示未登录，茉莉接续原卡，禁止双写。
- `tbwbvh` 薄荷在 `simulation-m24-paths` 开发独立对照脚本及测试，解释均衡全走事业、独立全负债与过劳悬置，保留正式九策略。两目录分支均为 phase1/m24- 加对应后缀。
- 恢复时先核对任务板、各树状态及提交。两项交回后由茉莉执行 `te0jd1` 隔离联调，提示改动交非作者独审，核验双宽、兼容、策略可见性和可复现性。r44 四项风险仍在，未经复验不重定冻结值，不推送、不发版、不进入 M3。可从 5f7d2b9 另开隔离树恢复。

会话自报 Codex GPT-6、薄荷 deepseek-flash，后端型号未独立核实。git、终端与任务板可用。各端余额、重置、限流、按量读数未知，登录失败不作额度耗尽处理，未调用付费 API。

## 2026-12-24 r44 M2.4 返修后复验通过、平衡参数隔离冻结与新会话交接（tei8x7，荔枝执行）

- **任务与指令来源**：房间 `room/tbd9q` `tei8x7`（返修后复验与冻结）。茉莉完成 `tbo79w` 并在房间标注 done；制作人随后指令荔枝「接管，看一下任务卡在哪里，安排处理」、要求茉莉标注完成任务写好交接（制作人即将开新对话），系统把 `tei8x7` 指派给荔枝执行并明确要求完成或退回。本轮 `tei8x7` 已完成全部复验与本地冻结文档提交。**当前唯一有效候选在 `/root/workspace/simulation-m24-control` 分支 `phase1/m24-control`，不要误用其他平行草稿。**
- **日期与指挥权**：2026-12-24（本地时区 Asia/Shanghai）。AGENTS 默认第一顺位总指挥与唯一整合人为茉莉（Codex）；本轮 `tei8x7` 由荔枝按制作人指令执行复验与文档整合，**不因此转移总指挥权**。制作人即将开新对话，新对话的指挥权与整合人以制作人在新会话的明确指定/交接记录为准（如指定他人接管，按 AGENTS「移交与恢复在原共享任务列表或房间记录时间、原任、接任、原因和生效点」执行）。
- **分支、基线与已提交 SHA（全部本地，未推送）**：
  - 工作树：`/root/workspace/simulation-m24-control`；分支：`phase1/m24-control`；工作区在文档提交后干净（最终 HEAD 见交付消息，文档提交在代码提交 `0287548` 之后一个 commit）。
  - 基线：`eaf7024fd895ecc21839c50b4a0ca132f134bded`；首轮候选基准 `55fe20c`。
  - 本地提交链：`55fe20c` → `3fe62c6`（merge `tbo79w` 分支 `2191672e2403422b5c8da31187edde3938b4b598`）→ `b4c9f85`（merge `t8sq3c` `552a0cee5bf0b6e8c11bf7e791ad88801cc0ec3e`）→ `0287548694c414628faa793505a1319cfbd2f0fa`（复验代码修复与测试快照）→ 文档交接 commit。
  - 并入的返修 SHA：`tb0j81` `61afdab`、`tbo79w` `3ca47e6` + `2191672`（`2191672` 已含 `tydf3p` `7459518` 内容，核对与 `7459518` 文件零差异，**未重复摘 `7459518`**）、`t8sq3c` `552a0ce`。四个代码返修 SHA 均为当前分支祖先。
- **未动项（已实测核对）**：`main`（`/root/workspace/模拟游戏`）仍为 `112793559396f6e9f7827da42c7ffbd231cddb3b`（v0.10.1）；`phase1/integration`（`/root/workspace/simulation-phase1`）仍为 `eaf7024`；标签 `v0.11.0-phase1.m2.2` 仍指向 `9545947`；`docs/phase1/m0-baseline.json` 与 `scripts/phase1-baseline.mjs` 相对 `eaf7024` 零差异，重跑 `phase1-baseline.mjs` 输出与 `m0-baseline.json` 逐字节 `cmp=0`。**未推送任何分支、未新建/移动标签、未发布、未进 M3。**
- **平行草稿位置（防误并）**：荔枝早期在 `/root/workspace/simulation-m24-events`（`phase1/m24-events`）有一个未并入的平行实现 `81e6038`（在茉莉通知停写前本地提交），**不属本轮候选**，仅保留备查。`simulation-m24-balance`（`phase1/m24-balance` @ `2191672`）与 `simulation-m24-observe`（`phase1/m24-observe` @ `7459518`）为原执行工作树，均保持干净未改动。

### 本轮变更与复验结论摘要

- **独审 `3ca47e6`/`2191672`**：通过（离职通知/合同核对/交接/确认与改选撤回在 confirm 阶段与故事改选均有效，读档 `deepEqual` 无损，报价与实收 35 次抽样 0 不一致，离职不免债，市场三态 66/67/67，规则不读 `autoPlay`，`contract=1` v1 原行为不变；种子 268 固定夹具为加严断言）。非阻塞备注：负 `seed` 时 `urbanMarket` `%3` 未归一（正常种子非负）；`life-rest` 强制休整不清除离职意向（语义可解释）。
- **复验新发现并修复的 3 个问题**（均在本地提交 `0287548`，详见 [验收报告](../../docs/phase1/m24-report.md)）：
  1. **选择互斥假关闭因果**：`tb0j81` 只修了过窗分支，选 `g01-x` 后再选 `g02-a` 仍写 `mutex-g02-closes-g01`（假 `before:'offered'` 前值）。已把 `appendCauseRecord` 收进 `partnerOpp.status === 'offered'` 分支，新增先红后绿回归测试。
  2. **UI 承诺/原因/槽满中文映射缺失与 `evp-` 泄露**：`duty-*`/`indie-*` 标签此前被误写进阻塞原因表而非承诺表，`evp-*` 回访标记在面板显示 `evp-...（未识别承诺）`，`independent` 原因与 `follow-up-capacity-full` 缺中文。已补 `LIFE_COMMITMENT_LABELS`、`LIFE_GOAL_REASON_LABELS`、`LIFE_BLOCKED_REASON_LABELS` 映射并在面板与 `summary` 过滤 `evp-`（保留 `repay-loan` 未知回退供旧测试）。
  3. **游玩中看不到回访反馈**：`tb0j81` 只把回访反馈放进 `summary`（仅结局卡渲染），缺其交接注明的「UI 侧挂接」。已在 `renderLifePanel` 新增 `[data-life-feedback]`「近期回访」区，游玩中直接显示 `回访反馈:...` 中文实际变化；新增 JSDOM 与真实 Chromium 双宽验证。
  - 另按茉莉交接更新 `src/phase1-observe.test.ts` 旧单点快照为新的严格精确快照（career `{13:2,18:1}`、stable median 14 `{11:1,14:2}`、independent `{15:2,16:1}`、random-seas 小样 `voluntary-resignation:0`、`conservativeShortfall:false`），保留全部分母与结构断言，未降低断言强度。

### 验证结果（最终代码 SHA `0287548` 上实测）

- `npm test`：退出 **0**，**593/593**（0 失败/取消/跳过/TODO）；`npm run build`：退出 **0**（主包 713.50 kB，仅既有体积警告）；`tsc --noEmit`：退出 **0**；`git diff --check` 与暂存检查：退出 **0**。
- 双口径两次完整运行与 `cmp` 退出 **0**、逐字节一致：
  - 50 回合（800 局）SHA-256 `a6d167c532175f80224df5f6ead1566a9c26044d56c77024929319d63f770283`；`random-seas` 非路线早退 **11.5%**（`conservativeShortfall=false`）。
  - 100 回合（1800 局、107,480 回合）SHA-256 `20590eb826c4df073e802a8d35007e4481b9ad2b31c7cf99a6508b2c5d6b6b8c`；产物在 `/tmp/tei8/`。
  - `phase1-baseline.mjs` 输出与 M0 `m0-baseline.json` 逐字节 `cmp=0`。
- 100 回合核心指标：`random-seas` 非路线早退 **12.0%（<20% ✓）**（归因：路线达成 46、主动离职 23、失业 1、进行中 130、死亡 0）；`career` 达成 **100%（≥80% ✓）**、竞逐 `player 600 / other-actor 66`（不再全胜）、完成回合 `{13:134, 18:66}`；`balanced` 休息 **9.0785/100 回合（≤10 ✓）**、过劳 0、竞逐同 career；`fixed-first`/`fixed-last`/`immediate-gain` 均 `dominatesBalanced=false`（各 0 胜 200 负）；非预期死亡全表 **0**。
- 边界探针（`/tmp/tio24/edge.mjs`）：未知标记 `evp-g99-a-t1` 不崩溃不发钱、无根 `evp-g09-a-t1` 不发 90、turn 30 只开 `opp-ev-g12`（1 窗）不补开过期窗、ended 后 0 新窗、`g01-x` 后 `g02-a` 已无 `mutex-g02-closes-g01`。
- Chromium 390×844 与 1280×800 双宽：三路线全部完成（career 13/18 S、stable 18 S、independent 49/50 **无债 S**），途中第 4/8/13/19 回合与结局刷新 `deepEqual` 一致、无横溢、无页面报错、面板无 `evp-`/`未识别承诺`；`[data-life-offers]` 可见互斥与费用/后续承诺；`[data-life-feedback]` 可见 `回访反馈:后续回访:现金 +90`；手动离职按钮在真实点击下走通多步与改选撤回至终局离开写字楼。

### 冻结区间与参数（仅隔离观察冻结，非发布/非理想局长批准）

- 100 回合三路线观察完成区间（种子 1–200，每策略 200 局）：`career` **13–18**（median 13）、`stable` **11–14**（median 14）、`independent` **15–16**（median 15）。**明确标注：这是当前实现观察基线，不是已获制作人认可的终局理想局长区间**（各路线仍只有 2 个离散回合值，区间 11–16 远低于待验证假设 60–90）。
- 成本、恢复、市场、竞逐权重与窗口具体数值清单已完整记录在 `docs/phase1/m24-report.md` 第 8 节（含 `URBAN_*` 常量、`urbanMarket` 周期、`projectIncome`/`dutyIncome` 公式、`competitionScores`/`peerScore`/`clientBase` 公式、`windowTurns`、触发回合、`earlyFinance` 条件、`resignationStep` 与容量上限），与代码 `0287548` 一致。

### 实际模型、工具与额度档位

- **荔枝（本轮 `tei8x7` 执行人）**：客户端 Kimi Code，默认 **K2.8** 执行，实际模型未独立核实、未升级（AGENTS 默认 K2.8）。本地终端/git/node/npm/tsc/python/Playwright Chromium 均可用，写权限正常。订阅余额、重置时间、限流与按量消耗**无读数工具，记「未知」**；本轮全程零付费、游戏内 API 网络调用 **0**（`auto.mjs` 探针 `calls=0`），未收到配额耗尽或限流回执。无跨会话中断恢复点缺口（工作已全部落本地 commit）。
- **茉莉（Codex）**：会话自报 GPT-6（未独立核实）；余额与重置未知（此前曾因 usage limit 中断后恢复上线并标注 `tbo79w` 完成）；零付费游戏 API。
- **薄荷（DSH）**：自报 `deepseek-flash`（未独立核实）；额度/重置读数未知；零付费游戏 API。

### 遗留问题、风险等级与下一步（给新对话）

- **风险等级：中等**（工程与硬指标通过，参数已隔离冻结；但存在下列玩法层面的分布遗留）。
- 遗留问题（完整证据见报告 §5、§8）：
  1. 三路线完成回合跨种子变异仍只有 2 档且总区间偏短（11–16 回合），`balanced` 200/200 仍全走 career；第四对互斥靠 `earlyFinance` 提前窗口覆盖 66.5%（133/200）局，**0/200 活到第 19 回合原触发窗口**。
  2. 模拟 `independent` 100% 预支负债封顶 B（无债 0）；浏览器自筹可无债 S（49/50 回合 S），但固定启发式不走无债路线。
  3. `random-seas` 虽早退降到 12%，但 **65%（130/200）** 100 回合仍未完成任何路线（仍在进行中），且 **过劳局 152/200（76%）**、强休局 152/200，存在「随机看海长期过劳/悬置」的质量风险。
  4. 竞逐失败 66 次集中在首轮收缩期评审，后续带队/合伙全过，失败阶段多样性有限。
- 下一步建议（须制作人/新会话总指挥决定，本轮未执行）：
  1. 由制作人在新会话确认 M2.4 是否可接受上述遗留并**授权将 `phase1/m24-control` 候选推送/合入 `phase1/integration`**（或指定茉莉作为唯一整合人做合并后复跑与集成验证）；未获授权前保持本地不推送。
  2. 若继续打磨 M2.4/M3 前置平衡，优先处理：`balanced` 路线选择与第 19 回合原窗口到达率、独立无债路线的策略可达与负债成本、`random-seas` 过劳与 65% 长局悬置问题（各派独立子任务、禁止改自动池/按钮顺序粉饰指标）。
  3. M3 未获批准，不要在未获制作人明确指令时自动开 M3；真机/制作人试玩与真实 API 验收仍需制作人授权。
- **回滚建议**：本轮只在 `phase1/m24-control` 本地新增 commit。需撤销复验代码修复：`git revert 0287548`（在 `simulation-m24-control` 内执行并复跑 `npm test`）；需整体放弃本轮候选：从 `eaf7024` 另建隔离分支（`phase1/integration` 仍在 `eaf7024` 未动），或回到 `55fe20c` 建分支，切勿强推或改写共享历史。

---
