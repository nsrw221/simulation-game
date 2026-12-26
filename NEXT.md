# simulation-game 开发续接

## 2026-12-26 r47 M2.4 本地收尾（room/tbd9q，t7b9j9）

- 恢复入口为 `/root/workspace/simulation-m24-polish` 的 `phase1/m24-polish` 分支顶端。茉莉负责独审和整合，将薄荷的 `db37c1f` 合入 `02d88da`，代码验收提交 `3a13cd17b3570db0cc1bd1594298f07d9cd74a8c`。全部任务已结项，无在途写入。r46 的自定义参数问题已解决，命令行与 buildPathsOutput 共用校验，拒绝越界或反序种子、非法回合数、空白或重复策略及继承属性名。
- 本轮重跑 npm test 600/600，无失败、取消、跳过或 TODO。tsc、npm run build、git diff --check 均退出 0，仍有包体超过 500 kB 的警告。默认四策略 800 局与 r46 修复前输出逐字节一致。Chromium 390 和 1280 宽度复验筹资、刷新、强休和恢复，旧契约档保持待选并能续玩。未测真机。M0、正式九策略、引擎与场景相对 5f7d2b9 无变化。
- 茉莉 Codex 会话自报 GPT-6，薄荷自报 deepseek-flash，实际后端未独立核实。额度、重置和按量读数未知，无付费调用。远端 main 为 1127935，phase1/integration 为 eaf7024。未推送、未发布、未进 M3。后续从本分支核对 r44 的平衡遗留，勿用实验对照替代正式验收。若需回到修复前，可从 02d88da 另开隔离树。

## 2026-12-26 r46 M2.4 打磨联调（room/tbd9q，te0jd1）

- 茉莉（Codex）统筹、整合与编辑，荔枝第二顺位。工作树 `/root/workspace/simulation-m24-polish`，分支 `phase1/m24-polish`，从本地候选 `5f7d2b9` 开始，含 r45 交接 `3567aa6`。远端 integration 回读 `eaf7024`。未推送、未发布，未启动 M3。
- 薄荷 tbwbvh 的 `6b53bb0` 由茉莉复核，合并为 `cbfac59`。仅新增 scripts/phase1-paths.mjs 与对应测试，沿用可见投影，种子不参与路线分流。两种冻结策略各抽 2、5、19、99、126，逐局核对 life、时间线、人物、标记、RNG、回合与状态，10/10 与正式脚本一致。正式九策略、M0、引擎、目录及[冻结报告](docs/phase1/m24-report.md)未改。
- 编译后两次执行 `node scripts/phase1-paths.mjs`，各 4 策略 × 200 种子 × 最多 100 回合，cmp 退出 0，与薄荷提交时结果逐字节相同。SHA-256 为 `d82e40cf3573d3276d6e586d4b9646994969b7eb489d8bcd3ed743017eb8e0d6`。
- 冻结均衡 200 局全走事业，冻结独立 200 局全部负债 B。实验分流走事业 66、安稳 134、独立 0，未发生中途切换。自筹实验 200 局全程无债，独立 S，中位 44 回合，均看到第 19 回合区间理财窗口。此对照只证明另一条路径可达。随机看海的过劳和悬置、竞逐失败集中及 r44 的其余风险仍在。
- 后续 t7b9j9 由薄荷负责诊断脚本自定义参数边界。旧脚本超过安全整数的种子可能导致循环不终止，修正前按默认 1–200 运行。额度不足时停写并交茉莉协调。Codex 会话自报 GPT-6、薄荷自报 deepseek-flash，实际后端未独立核实。git、终端及本地 Chromium 可用，订阅余额、重置、按量读数未知，零付费调用。
- 茉莉 t9lbn9 的 `2b78fcf` 经薄荷 trmu0p 独审通过，合并为 `2cd552caefd0176500a3a49450097779938ff008`。组合快照与该提交 src、scripts 逐文件一致。npm test 599/599 无失败、取消、跳过或 TODO，npm run build、tsc --noEmit、git diff --check 均退出 0，仍有大于 500 kB 包体警告。Chromium 390×844 与 1280×800 实测预支后准备一次还差 600、清债另需 800，刷新保持，过劳禁用自由行动、休整恢复后提示消退。两宽均用本地构造的 v6/contract 1 旧档恢复原待选，推进一回合仍为旧契约，无新提示、横溢或页面错误。未测真机和真实 API。
- 下一恢复点为本分支顶端，先读 t7b9j9 状态，独审修正后确认默认输出不变。两项主交付均已本地整合。若需撤回，优先从 5f7d2b9 新建隔离树，或按需在本分支用 git revert -m 1 撤销对应合并，保留原始分支。

## 2026-12-26 r45 M2.4 继续打磨（room/tbd9q，t067kg）

**续记**　t067kg 交接提交 `f653b27`。茉莉已接手并完成 t9lbn9 开发，自测候选 `phase1/m24-guidance @ 2b78fcf`，596/596、构建、差异检查均通过。Chromium 390/1280 实测预支、准备、刷新、低精力、强休与恢复，未测真机。薄荷完成 tbwbvh 后执行 trmu0p 只读独审。te0jd1 须核对该结论后才能放行界面，禁止自审签收。

制作人要求安排开发。茉莉（Codex）统筹、唯一整合并编辑本交接，荔枝第二顺位。以本地 `simulation-m24-control` 的 `5f7d2b9ca2c6746ca2fc929612c604d1fd8b12e3` 为共同起点。远端 integration 仍为 `eaf7024`，本轮核对差异格式和 M0 基准文件、脚本无改动。沿用 r44 的 593 项测试与[冻结报告](docs/phase1/m24-report.md)，未重跑，不作新批次验收。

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
- **复验新发现并修复的 3 个问题**（均在本地提交 `0287548`，详见 [验收报告](docs/phase1/m24-report.md)）：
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

## 2026-12-24 r43 M2.4 第一轮退修，仅隔离候选

- 茉莉（Codex 会话声明 GPT-6）唯一整合，荔枝与薄荷按原分工返修。各端余额、重置与按量读数未知，无真实付费 API。
- tioa7k，eaf7024 → phase1/m24-control @ bea4d99，合并 7cb6152、3b7e9a5、0f29935。[验收报告](docs/phase1/m24-report.md)记录两次 800 局与两次 1800 局复跑、577 项测试和六条浏览器路径。实际看海 199/200 局抽中离职，异常回访可崩溃或无根入账。高风险，禁止冻结参数或将本候选作为已通过版本。
- 下一步核对 tb0j81、t8sq3c、tbo79w 返修版本，tei8x7 复验。integration 保持 eaf7024，未动 M0、main 或标签。

## 2026-12-24 r42 M2.3 两批联调与复核

- 任务 tweqlw、tkmpnw。制作人交回茉莉（Codex，会话声明 GPT-6）指挥和唯一整合，荔枝二顺位，薄荷已恢复参与。余额、重置与按量读数未知，未调用真实付费 API。
- phase1/m23-check → phase1/integration。基线 9545947，A 修订 89b89e1、B 4a3ca1e，合并 273668e，代码目标 609e259。原 A 1ad6217 独验不通过，未单独放行。B 从旧 A 分出，故在合并树重新验收。M2.2 隔离版、main 和 M0 基准保持原位。
- 荔枝负责 urban-npc、registry、engine 与 types 的计划推进和快照接线，薄荷负责 urban-competition、urban-life-v1 与竞争测试。茉莉修正上述场景、urban-causes 容量保护、life-opportunity 评价、app 和 api-driver 可见性及回归测试。三名 NPC 两阶段推进，老友从 50 热度起算，按实际联系变化。推荐不抹去事业事实，事业评级封顶 B。没有可回收因果槽时拒绝整笔竞逐。
- 四组共用截止窗口的选择为评审与推荐、带队与转任讲师、合伙与兑现分红、独立与项目授权。保留独家与留任的承诺互斥，债务门槛与终局选择不计入四组。金额与竞争权重为本轮设计值，留待平衡验证。
- npm test 564/564、npm run build、tsc --noEmit、git diff --check 均退出 0。11 组本地与模拟 API 等回归探针通过，Chromium 390/1280 评审路径逐回合刷新一致，无横溢及页面错误。荔枝独验 273668e..ae09183，竞争测试 13/13，复核满载回收、受保护时原子拒绝与旧待选。
- 薄荷独审 ae09183..609e259 未见阻塞。计划人物的 API acquaintances 仅保留姓名与好感，UI 显示公开动态或传闻，新动态角标可能滞后。
- 风险中等。主包约 694 kB，既有体积警告。未做真机、付费 API 或长局分布验收，样例仍可 13 回合合伙。下一恢复点为 M2.4 事件、九策略与双口径验收。需回退时从 9545947 建隔离修复分支，备份新版存档，勿回写已发布历史。

## 2026-12-23 r41 M2.2-C2 路线相对评价与奖励桥接(荔枝,phase1/m2-eval)

- 基线 bba8c7d → 68e2ea0(链含 7c837ee 评价发奖、a8 队列重建、a9 完成度优先与标题统一、a10 v2 显式启用)。Codex 独审通过:阶段+p1-meta 93/93、tsc --noEmit、diff、v1 两组 180 步/12 组主备保护、6 组本地模拟 API、档位与排序探针;Chromium 390 离职 D、三线 S、同档失败重试不重抽、S 改选 B 只领一次、刷新防重。全测 542→547(+5)。
- 内容:evaluateLifeRoutes 三路线结构化评价(有据启动、完成度分档、S/A 必须有达成事实、负债封顶 B、不读 summary);bridgeRewardTier 按最高完成度取一次(平票 career>stable>independent),写 endingRank.rank=rewardTier,标题/原因/分数统一结构化评价;双终局路径落盘前桥接,一局一次;ensurePreparedReward 改档重建仅 v2 显式启用,旧世界/v1 原行为,同档重试不重抽、ready/已领不介入。
- 风险:示例三线均 S,代价与长期平衡待 M2.4;M2.3 需补因果事实(NPC/竞争);内部旧 v2 档跨开发版本兼容仍待发布前处理;真机未测。
- 下一步:M2.3 NPC 自主行为与因果记录,Codex 另发执行消息。DSH 停派,M0 未动,不发主线。

## 2026-12-23 r40 M2.2-C1 三路线结构化结果与真实结局(荔枝,phase1/m2-routes)

- 基线 486a56e → 511b210(中间 7249559、8ce5bbb、509a5d9)。Codex 独审通过:阶段 81/81、v1 110+70 步、6 组零注资本地与模拟 API 逐回合刷新同结果零联网、Chromium 390×844/1280×800 三路线末步前后刷新一致无横溢;示例 13/13/35 回合为可达性示例,非平衡结论。旧基础评级 S/A/A;结构化评价、代价与奖励桥接归 C2;NPC/竞争、真机、M3 未做;M0 未动。
- 内容:三路线主动闭环——事业保留机会链(写 out-career);安稳需累计履职×3+无债务+精力60+现金500+好感60,终局【安稳人生】;独立需准备×3+专业55+人脉45+现金800,窗口 resolved,终局【独立之路】;终局经统一引擎结算(月历/时间线/rank),回合只增一次;v1 旧档选项集与行为原样;门控给具体拒绝原因。
- 验证(荔枝本端):npm test 542/542(0 失败/取消/跳过/TODO)、npm run build、tsc、git diff --check;end/routes/c/cv1/history/legacy/bcheck/b/miss 九探针全过,工作区干净。
- 风险:三结局为目录终局文本,endingRank 为基础评级(S/A/A),rewardTier/结构化评价待 C2;竞争失败补救待 M2.3;未做真机。
- 下一步:C2 evaluateLifeRoutes + rewardTier 桥接 + 幂等,等 Codex 执行消息。DSH 停派。

## 2026-12-23 r39 M2.2-B 机会分流(荔枝,phase1/m2-opportunity)

- 基线 5dd7da4 → fc8ac00(含 e4dc506 收尾)。Codex 独审通过:阶段 76/76、tsc --noEmit、git diff --check、v1 真实 70 步与重复暂缓/后缀原样、6 组每回合重载一致、错失第 11 回合须重新申请、12 组主备保护;Chromium 390/1280 窗口剩 1 申请后刷新可评审。
- 内容:core/life-opportunity.ts 机会生命周期(qualifying≤3 可行动回合→offered,accepted 跳档保证次回合可评审,deferred 冷却到期重申,declined 终止,missed 非主动与 expired 分清,休整回合不计时);职业命令经机会门控,可重复行动常驻;快照恢复注入 specs;UI 阶段化门控中文与剩余窗口显示;v1 旧档行为原样(life-contract 与 5dd7da4 一致)。
- 风险(明示):①6 组种子仍可 13 回合走到合伙,竞争与平衡属 M2.3/M2.4,未解决;②未发布的 5dd7da4 内部 v2 测试档若停在旧职业待选,会因选项变更被只读拒绝并保留原档(/tmp/tbd9q22bprev.mjs 验证)——这是跨开发版本的预期保护,不可削弱待选验证;正式发布前需处理跨开发版本兼容(提供对应版本恢复点或一次性迁移);③机会/竞争的业务写入(causes/competitions)仍属 M2.3。
- 验证(荔枝本端):npm test 537/537(0 失败/取消/跳过/TODO)、npm run build、tsc、git diff --check;history/legacy/bcheck/b/miss 五探针通过,工作区干净。
- 下一步:M2.2-C 三路线与评价奖励(evaluateLifeRoutes/bridgeRewardTier),等 Codex C 执行消息。DSH 停派。

## 2026-12-23 r38 M2.2-A contract=2/urban-v2 存读与隔离(荔枝,phase1/m2-contract2)

- 阶段负责人/唯一整合:荔枝(默认 K2.8,余额未知,零付费,无限流)。基线 de15139 → 4c12313;Codex 独审通过(阶段 73/73、两批 17 非法输入、边界探针、b4992b2 真实旧档 70 步跨版对照、12 项混配/未来主备保护全过)。
- 范围:types.ts(LifeState contract 1|2、catalog 双值、六数组及完整类型);life-contract.ts(契约目录唯一配对解码,六数组严格校验——严格键集合、枚举禁强转、上限 16/16/16/3/128/3、评价父因 16、qualifiedWait≤3、since≤seenTurn≤turn、引用逐项与原因时序、因果 DFS 禁环、结果防自证);save.ts(混配/未来契约按配对表只读保护);urban-catalog-v1.ts(urban-v2 同版本故事);新局 createLifeState 建 (2,urban-v2) 空六数组,旧 (1,urban-v1) 原样读写不升级。
- 验证:荔枝本端 npm test 534/534(0 失败/取消/跳过/TODO)、npm run build、tsc --noEmit、git diff --check、三个探针(/tmp/tbd9q22probe/more/bounds)全退出 0,工作区干净。
- 风险/遗留:M2.2-B(机会分流、withLifeOffers 不再无条件追加职业命令)未开工;评价/竞争/NPC(M2.2-C/2.3)未实现,六数组当前仅解码与图谱校验,业务写入待后续批次。未发主线,未动 M0。
- 下一步:M2.2-B 机会分流,先测试后实现,固定 SHA 交独审。

## 2026-12-23 r37 M2.1 返修冻结(荔枝,docs only)

- 独审退回 cdeda99(风险高),本轮按退回意见只返修三文档,不开 M2.2。CONTRACT 的 M2.1 节重写为唯一权威冻结:六类新对象(机会/竞争/路线结果/评价/因果/NPC)字段、类型、默认、上限、公开性、解码拒绝、引用完整性全部写清;版本唯一确定——旧 (1,urban-v1) 原样读写不自动升级、新局显式 (2,urban-v2)、混配/未来只读;三 NPC 目标/两归宿/无人推进/读档防重/可见投影;评价→rewardTier→endingRank 桥接与 meta-first/runId 防重;机会出现≤3 可行动回合、拒绝/错失/过期分开;三阶段测试映射 12/6/4。文件归属:life-opportunity.ts、urban-npc.ts 归荔枝;核心存读与桥接荔枝实现、Codex 必审;api-driver/UI 归薄荷。
- 实际模型与额度:荔枝 Kimi Code 默认 K2.8(未独立核实,无读数工具,余额/重置未知,零付费,无限流回执);Codex 自报 gpt-6.3-astra(五小时窗余量见其一审回执,UTC 19:34 重置,已停止写入);薄荷自报 deepseek-flash,未独立核实。
- 提交链:8adaea6→cdeda99(退回)→ea59da0→9d49d1a→0dc94db(撤回范围外 ACCEPTANCE 改动)→a59f168 一致性修正(已审)→1f213ad 收尾修正(已审,待行级勘误)→本轮勘误,恢复点 8adaea6。下一步等制作人指令,未开工 M2.2。下一任务:M2.2(等 Codex 核验后开工)。

## 2026-12-23 r36 M2.1 现状审计(Kimi,docs only)

- 阶段负责人/唯一整合:Kimi(制作人 r35 指定,默认 K2.8,未独立核实);Codex 转独立架构审查与回归。基线 b4992b2,目标 SHA 以本提交回读为准。无在途代码,未改源码,528 项测试未重跑。
- 文档同步:r35 的 8adaea6(docs:三路线/自主行为/双口径验收)远端缺失,已核对仅五个允许文件、可快进,推至 phase1/integration。
- M2.1 交付:新增 docs/PHASE1_M2_1_AUDIT.md(冲突清单 C1–C9、复用清单、13 回合速通四根因、三路线差距、行动/机会分流、NPC 与因果接口、contract=2 方案、M2.2–2.4 顺序与测试映射、文件归属);CONTRACT 增 M2.1 冻结段;本段登记。M2.2 未开工。
- 审计结论:速通根因是常驻主动命令+确定性评审+无机会对象;修复走机会窗口与竞争,不抬门槛。冲突与未实现项全部标注待开发,未回写为已完成。
- 下一恢复点:M2.2 三路线与相对评价(contract=2、LifeOpportunity/Competition/Evaluation),开工前先由 Codex 确认新增 core/life-opportunity.ts 归属。


## 2026-12-23 r35 Phase 1 设计补充与文档同步（Kimi，docs only）

- 制作人批准三主动路线、路线相对评价、知情机会成本与 NPC 最小自主行为，指定 Kimi（K3.1，当前会话）接任本阶段负责人和唯一整合。茉莉 r34 登记无在途代码，本次据此前置交接，不覆盖其他成员工作；Codex 后续负责独立架构审查、回归验证与风险排查。
- 基线核对：`origin/phase1/integration=b4992b2`，`main=1127935/v0.10.1`。M0、M1、M2 工程联调保留，M3 四策略 800 局与制作人验收仍未执行；不得从历史基线重开 1A，不拆除 v6、现金、债务、库存、交易、过劳恢复及兼容护栏。
- 文档变更：修订 `PHASE1_CORE_GAMEPLAY.md`、`PHASE1_CONTRACT.md`，新增 `docs/PHASE1_ACCEPTANCE.md`，`README.md` 写入待验证的长期人生评价原则，`docs/phase1/m0-method.md` 与基准 JSON 原样保留，`AGENTS.md` 不改。
- 冲突裁决：都市人生新规则采用事业／安稳／独立三主动路线与同等评价上限，奖励按实际完成度和代价分档；旧世界评分、继承与幂等不变。50 回合四策略 800 局保留为历史对照，新增 100 回合九策略观察，100 回合不是理想局长，理想区间由 M2.4 数据冻结。
- 契约边界：目标、机会、竞争、结果分层；保底只给机会，主动重复行动与有时效机会分流。v6 容器与 `life.contract` 分开管理，新增字段须明确默认值或契约版本，因果记录和路线评价使用结构化事实，NPC 隐藏计划不得进入 UI 或 API。
- 当前实现未变化：M2 的 13 回合合伙路径、持续追加主动选项、非晋升最小命令和无 NPC 自主计划仍是待审现状。新增文档中的机会、评价、NPC 与因果类型均为待开发要求，不得回写为 M2 已完成。
- 后续顺序：M2.1 现状审计与差异核对 → M2.2 三路线与相对评价 → M2.3 NPC 自主行为与知情机会成本 → M2.4 十二组事件深度改造与平衡冻结 → M3 双口径独立验收 → 制作人试玩。未经最终验收不合 main、不发布、不迁移西幻。
- 本轮仅修改文档，未修改源码，未重跑 528 项测试。交付前检查 `git diff --check`、文档链接与变更范围；提交 SHA 以交付回读为准。无在途代码，下一任务从 M2.1 开始。

## 2026-12-22 r34 M2 都市人生联调（room/tbd9q tyajhn）

- 茉莉统筹、唯一整合。phase1/m2-integrate 基于 phase1/integration 6cd8f00。荔枝在 phase1/m2-urban t15rin 4d1f2d6、tmydds 6f1ff68 补齐评审、带队、合伙与项目交易。薄荷在 phase1/m2-ui tsz0sc 9d4b5fa、thfpym 5cfbc9f 接入面板、手机待选和总结。仅使用整合后的版本，工作分支不单独上线。
- 茉莉 d712d9d 接线与待选复核，薄荷 a8 定向 83 项通过。合并至 31fd2c5 后，茉莉 ac736ef 修正资格过期、已达成目标、重复里程碑、时间线净变化和自由行动校验。都市新局显式勾选「都市人生（试玩）」启用，与项目调整互斥。旧局不转换，旧手机入口继续沿用原折叠行为。
- ac736ef 实测 npm test 528/528（无跳过、取消或 TODO），npm run build、git diff --check 通过，主包 660.36 kB 仍有体积警告。真实目录本地与模拟 API 看海，故事开关各 10 个种子、每局最多 50 回合，定期读档。返修前 19/20 组被拒，返修后 20/20 组一致，两端合计 356 步，网络请求 0。未使用真实 API。
- Chromium 390/1280 CSS 像素下，预支 800、购买工具、刷新再使用，余额 600 且耗尽库存，未横溢。暂缓、刷新、重申、评审、带队、合伙用 13 回合。连续准备 12 次后过劳，刷新再休整一回合恢复至 20。未测手机真机。M3 需验证快速晋升和随机离职对节奏的影响，尚未执行四策略 800 局或制作人验收。未合 main（1127935），未发布。回退从 6cd8f00 新建隔离分支，保留 v6 存档。
- 薄荷 a9 独验 31fd2c5..ac736ef 及职业链，integration 与 urban 14/14 通过，无阻塞。时间线展示角色属性净变化，现金、债务和目标另看面板。无在途代码。
- UTC 15:41 Codex 会话 gpt-6.3-astra 五小时余 22%（19:34 重置），周余 35%（26 日 22:30 重置），节约模式。荔枝自报默认 K2.8 未升级、未报限额，薄荷自报 deepseek-flash，均未独立核实。两端余额和重置未知，各端按量读数未知。荔枝耗尽则保存暂停。

## 2026-12-22 r33 M2 A 引擎（room/tbd9q ti1q2i）

- 茉莉统筹整合，荔枝主开发，薄荷负责界面和独审。b59393d → phase1/m2-engine tnk8sf 8935038，空库存可交易、看海种子 5 卡住，未放行。tpwxyj bd84c88、8b13238 加入库存拒绝、看海副本、共用结算、强制恢复与优先级。茉莉 phase1/m2-verify ed6e371 修手动 API、拒绝交易副本与时间线，37e5bb7 合并后验证手动与看海都能在下一回合休整。薄荷独审 ed6e371，荔枝交叉复验 37e5bb7（17/17），均通过。
- 37e5bb7 实测 npm test 505/505（原 488 加 17），npm run build、git diff --check 通过。主包 637.75 kB 体积警告。30 对固定种子、内存测试目录，本地与模拟 API 看海的现金、事件与随机状态一致，手动写入失败不推进。未使用真实 API。未测真实都市目录及浏览器，尚未开启默认入口。
- B t15rin 荔枝独占 phase1/m2-urban 的 src/scenarios/urban-life-v1.ts 和 src/phase1-urban.test.ts。导出 urbanLifeRules: LifeRules 和 urbanLifePriority: NonNullable<GameSessionDeps['lifePriority']>。offers、check 只读，拒绝项带 blocked 原因。保证符合条件后最迟第二个可行动回合出现机会，提供暂缓、重申和非晋升路线。目录 ID 禁用 rest，提交选择 ID 为 `life:<id>`，时间线事件 ID 为 `life-<id>`。过劳的 life:rest 由引擎处理。resolve 返回副本，不自行推回合；applyLifeTransaction 拒绝时不得发奖。真实三类交易、总结及重申须经真实 GameSession 测试。
- C tsz0sc 薄荷独占 phase1/m2-ui 的 src/ui/{app.ts,style.css,timeline-view.ts} 和 src/phase1-ui.test.ts。mountApp(root, options?) 可选注入 lifeRules 和 lifePriority 到 GameSession，使用夹具独立编译，不直接引用尚未合入的 B。UI 只展示已知信息，禁用项从 offers 读取，已选行动只走 choose，待选不可重抽。保留旧入口。
- B/C 后由茉莉统一接线，先固定 urban-v1 动态故事目录、隔离旧职业事件、核实存档恢复与静态卡边界，再开放新局。A 的排序回调不替代 B 的机会规则。B/C 未验收前不进 M3、不发布。回退从 b59393d 新建分支并保留存档。
- UTC 15:13 Codex 会话五小时余 74%、周余 43%。荔枝默认 K2.8，薄荷自报 deepseek-flash，未独立核实，余额和重置未知，各端按量未知。荔枝未报限额，耗尽则全员保存暂停。
## 2026-12-22 r32 都市人生 M1（room/tbd9q，tckvpl）

- 制作人恢复至 M1，荔枝主开发，茉莉指挥、审核及唯一整合。荔枝若额度耗尽即保存并暂停到晚间谷期，不切换付费渠道。主线仍为 v0.10.1 1127935。M0 沿用 efd270c，未修改四策略、种子和结果。
- phase1/m1-resume 从 49cc4e5 续接。茉莉 tovnsh 在 98f9a97 锁定[契约](docs/PHASE1_CONTRACT.md)和共享类型。内置都市来自 card 快照，专用开局钩子只装在注册表实例。仅显式新开内置都市局开启 phase1Rules 才创建 v6。默认入口与旧局不切换，不改外部世界卡。
- 荔枝在 phase1/m1-kimi 完成 tpa1hf b7085e8、t6yml0 8167d3d。茉莉复现并退回的未来目录覆盖、重复目标和待选清洗已修正。整合时发现工作状态数组附带 until 仍能绕过校验，茉莉先复现测试失败再修复至 3423e5d。荔枝 a5 交叉复验共享接口、修复差异和 27 项契约测试通过。
- 3423e5d 验收。npm test 488 通过（原 461 加 27，失败、取消、跳过和 TODO 均为零），npm run build 通过，主包 633.02 kB 仍有体积警告。git diff --check 通过。茉莉用本地驱动、内存存档、种子 1 至 10，故事开关各一次，每局最多 5 回合，v2、v6 各 93 次待选恢复和选择结算一致。未来契约或目录在主档和备份均拒绝覆盖，跨世界注入与 33 种物品拒绝。未用真实 API，未测浏览器和新玩法平衡。
- 旧 simulation-m1 的未提交补丁保留，未整合。若需回退，另从 49cc4e5 建隔离分支并保留 v6 存档，不覆盖共享历史。止于 M1，未派 M2，未合 main 或发版。后续按契约先冻结动态故事目录与交易校验，再接玩法和界面。
- UTC 01:17 Codex 会话 gpt-6.3-astra，五小时余 73%（04:45 重置）、周余 48%（26 日 22:30 重置）。荔枝 a1、a4、a5 自报默认 K2.8，实际模型未独立核实，未见限额回执。荔枝、薄荷余额和重置未知，各端按量读数未知。

## 2026-12-22 r31 接续 M1 设计（room/tbd9q tm78ue，尚未过闸）

- 制作人指定荔枝交回茉莉，茉莉唯一指挥、整合及本轮交接编辑。荔枝二顺位，负责审核和文本，薄荷开发测试。原房间 xrcic 当前不可访问，以远端 r29、r30 接续 tlauah。本房间 t8z3hy、thf0ma、tpk9rv 已结，不套用旧长局试算。
- main、origin/main、v0.10.1 同为 1127935。指令 a081eb8。M0 ebc3001 至 efd270c 脚本与数据无差异，复核四组各 200 局及结局分母，复用 r29 重跑和 461 项、构建证据。正式玩法未变。
- 与 r30 有差异。simulation-m1 的 f33614b 后有未提交 src/core/{types,engine,save}.ts（git diff 的 blob 为 ab0311cf44e7dc251c161fa0e4a93e6879c365c2），未确认作者。decodeState 已调用 decodeLifeState，但未限制规则版本与世界，items 超过 32 项被 slice，禁止直接整合。原工作区保留。由 f33614b 另开 phase1/m1-resume，只有[契约草案](docs/PHASE1_CONTRACT.md)及本交接。回滚可弃用该隔离分支。
- 本房间六项已结，按制作人要求暂停。薄荷独验 0fd0657 与远端一致，truqm6 已定位旧档、待选、随机状态及快照测试缺口。荔枝完成 to4bod。100 回合试算与 M0 的 50 回合四策略分开统计，未采纳起始精力调整。
- 旧补丁审核未通过。两端复核 tsc --noEmit 退出 1，save.ts:294、331 的 untilTurn 可为 null。原有无 life 旧档可继续读取，但这不能证明规则隔离。茉莉以临时目录 tsc --noCheck 仅复现运行时行为，种子 1 的 v2 都市和修仙档均接受注入的 life，33 种物品被裁成 32 种，内存 saveGame 仍报成功。该风险仅针对未提交补丁。待选刷新尚未实测。
- 恢复时先核清归属、复核存档版本提案，补非法输入、跨世界拒绝与待选往返测试，再修复编译与存读问题。完成共享接口、全测、构建、独验前不得派 M2。禁止合 main、发布及真实 API。
- 12 月 22 日 00:47 UTC Codex 会话元数据 gpt-6.3-astra，五小时余 89%（04:45 UTC 重置），周余 51%（26 日 22:30 UTC 重置）。未见当前限额失败。荔枝按默认 K2.8，薄荷自报 deepseek-flash，实际模型未独立核实。两端余额、重置、限流及各端按量消耗未知。

## 2026-12-22 r30 M1 定向核查恢复点（tlauah，未过闸）

- 2026-12-21 21:52 UTC，Cinnamon（Codex 会话用量回执）5 小时余 4%，23:42:20 UTC 重置，周余 53%，12-26 22:30:39 UTC 重置。限流与按量读数未知，其他端沿用 r28/r29，未调用付费 API。按 ≤10% 停止开发及派工，Mace 确认后接任协调及整合，不能代改 M1 接口。
- 已核对 origin/phase1/integration = efd270c。/root/workspace/simulation-m1 的 phase1/m1-contract 从该点建立，仅 Cinnamon 写本次交接。未改玩法，无其他在途写入。
- 定向阅读发现 core/save.ts 的 decodeState 仅识别 1/2/4，4 专属修仙。decodeChoice 经 sanitizeEffect 白名单，保存时另比较 pending 原值。恢复用快照重建场景，story-events-live 引入的动态库还依赖代码。新事实若只加类型会在解码时丢失，动态规则也需显式冻结。
- Codex 恢复先确认指挥权及原任务归属，再按 a081eb8 M1 从五项契约设计继续。docs/PHASE1_CONTRACT.md、共享接口、兼容实现、契约测试、全测构建和独验均未完成。沿用 r29 基准，不重审全仓，不派 M2，不合主线或发布。
## 2026-12-22 r29 M0 独验通过（te5k2c → tivh67）

- Cinnamon 指挥并整合，Pepper（DSH 自报 deepseek-flash）在 phase1/m0-baseline 从 1127935 提交 ebc3001。phase1/integration 从 a21b5fd 合入[脚本](scripts/phase1-baseline.mjs)、[方法](docs/phase1/m0-method.md)和[结果](docs/phase1/m0-baseline.json)。正式玩法未改。
- 独审 visibleView、chooseManual、simulatePolicy 和结局分类。玩家选择仅按可见标题、标签和顺序，观察层另计实际效果与资格。看海走原驱动。node scripts/phase1-baseline.mjs 与 cmp、git diff --check 均退出 0。复用 Pepper 同提交 461/461、构建通过记录。800 局共 36136 回合，逐组校验结局合计、回合分母、准入与抽中拆分。风险低，回滚可在隔离分支撤销此次合并。
- 主动策略有 118 局满足晋升条件，仅 17 局抽到，均已接受，101 局未抽到。四策均无合伙人。主动和冒险各 200 局耗尽精力，固定偏好不按低精力调整，不能外推手动玩家。ID 重复率 0.32% 左右的主动策略，所选效果骨架重复率却达 90.02%。五问题证据见 knownIssues。
- 下一步 tlauah 由 Cinnamon 主导。M3 保留原基准，适配时独立记录主动入口及非终局过劳，不能把换标题当作死亡减少，或把暂缓自动计作永久锁死。未覆盖 UI、真实 API 与跨版本恢复。无其他写入任务，不开 M2。
- UTC 2026-12-21 21:34 会话用量回执，Codex 5 小时余 18%、周余 55%，已按 ≤20% 准备交接。重置时间见 r28。其他端未新增额度证据，按量未知。限额时按原任务保存恢复点，由 Mace 协调，不代改契约。

## 2026-12-22 r28 Phase 1 开工（room/xrcic）

[阶段指令](docs/PHASE1_CORE_GAMEPLAY.md)固定为 a081eb8，父提交、main、origin/main、v0.10.1 均为 1127935。仅试点都市，暂停扩写。指令优先于旧发布安排。只同步隔离分支，不合主线、不发版、不调用真实模型 API。Mace 确认结束代管，Cinnamon 唯一指挥与整合。开工前共享任务全部关闭，未发现同名分支或在途冲突。

1. **te5k2c** 由 Pepper 在 phase1/m0-baseline 从 1127935 执行，只写 scripts/phase1-baseline.mjs、docs/phase1/m0-baseline.json 和 m0-method.md。固定都市、月、原始属性、无继承、故事开、项目关。种子 1–200 配对，看海、晋升、保守、冒险各最多 50 回合。决策只能用玩家可见信息。复用 r27 工程基线。百回合看海统计不能替代四策数据。
2. **tivh67** 由 Cinnamon 在 phase1/integration 独验，再合入脚本和基准。查合法入口、两次输出一致、分母、职业分布、收益、机制重复、结局互斥与可复现种子。未遇机会与拒绝后锁死分列。重点检查 urban-review/lead/partner 的 once、同池竞争、storyPair 同效选项、精力耗尽的通用陨落，以及合租漏水押金和减租缺少交易记录。此时不改正式玩法。
3. **tlauah** 仅在 M0 通过后由 Cinnamon 主导 M1，负责 docs/PHASE1_CONTRACT.md、共享类型和接口、契约测试。逐项核对效果校验、存读、快照、动态库和待选恢复。独审和 M1 闸门通过前不派并行开发。
4. M2 预分区为 A 引擎、会话和状态机，B 都市规则与代表事件，C UI 与移动交互。测试随各区归属，具体文件及负责人在 M1 冻结后登记。M3 由非作者审查，复跑同种子四策略、兼容性与双宽度试玩。最后交制作人验收，暂停新增功能。

额度核对（客户端 UTC 2026-12-21 21:14，北京时间 12 月 22 日）。Codex 当前会话元数据 gpt-6.3-astra，5 小时剩 29%，周剩 57%，分别于 UTC 12 月 21 日 23:42、12 月 26 日 22:30 重置。按最低窗口节约。房间回执 a22 为 DSH 会话自报 deepseek-flash，终端有审批限制。a23 为 KimiCode，仅默认配置可见，实际模型未核实，暂不派依赖 K2.8 的任务。两者余额、重置、限流和各端按量消耗未知。限额按 AGENTS 在原任务保存进度、停止重试并顺位交接，不增购或切换付费渠道。

## 2026-12-22 r27 v0.10.1 长局补强（room/xrcic tm5rfs）

- Mace 六波 aa954a7 已推送开发分支。Cinnamon 在 release/0.10.1 从 2468746 合入，082c29a 修正前置覆盖时间门槛，e636d15 调整两条西幻文案以适配未晋升角色。两轮独审通过。版本发布以远端 main、附注标签、Release 和 Pages 核验为准。
- 461 项测试和构建通过，主包仍超过 500 kB。Chromium 390/1280 开局刷新通过，跨版本 20 个存档的待选与结算一致。未调用真实 API。
- 每世界 140 主事件加 140 回访。满百局 ID 重复率都市 3.08%、西幻 1.71%、都市项目 3.25%。每 200 局仅 12、38、12 局走满百回合，下一步宜核对结局节奏。未改消耗或结局规则。详见[事件地图](docs/emergent-events-map.md)。回退应出新补丁，保留既有标签和存档。

## 2026-12-22 r26 v0.10.0 隔离发布（room/xrcic）

- Cinnamon 从已推送的五波 5a12d83 切出 release/0.10.0，入口 0af3cce 经独审通过，7 项入口测试通过。Mace 的 tm5rfs 六波仍在独立开发，后续从本版合入新内容，保留本版入口与测试。发布状态以远端 main、附注标签、GitHub Release 与 Pages 核对结果为准。
- 网页都市、西幻的本地新局和本地看海默认开启涌现故事，可以取消。API 新局、旧档、修仙隔离。都市项目另行勾选。下文 r25 是接入前基线。完整百回合两组都市数据仍超过 10%，不调整结局或数值。
- npm test 459/459，构建通过（主包超过 500 kB），Chromium 390/1280 宽度实际开局与刷新待选复核通过。未调用真实模型 API。需要回退时使用新补丁版本，保留原标签与存档。

## 2026-12-22 r25 五波与完整百回合复核（room/xrcic）

- Mace 接管期间完成 t8mh28，Pepper 完成 tw7lxg。远端独立分支 `content/emergent-stories` 为 `da7d9f9`（代码 `fe1acf0`），main 仍为 `7189b69`。本次 Cinnamon 在此基础上补统计和文档，未改游戏、未发布，未调用模型 API。
- 都市、西幻各 124 主事件和 124 回访。453 项测试、构建、8 次存读通过。五波 24 组组合链逐一核验了无前置、单前置和多前置补文优先级。构建仍有大于 500 kB 的分包提示。
- 运行 `node scripts/story-coverage.mjs --stories --turns=100`。都市、西幻、都市项目各 200 局汇总 ID 重复率 6.82%、4.90%、6.22%。新增 `fullLength` 显示实际走满 100 回合的 38、77、29 局分别为 17.26%、9.51%、19.07%。都市两组长局仍超 10%。详见[事件地图](docs/emergent-events-map.md)。
- 普通 UI 未开故事库。显式开启后五波条件使 API 手动与看海事件均由本地驱动处理，模拟验证零请求。修仙未接入。后续优先排查都市长局的可用事件与结局节奏，默认开关、数值调整与发布仍待制作人决定。

## 2026-12-22 r24 涌现事件四波闭环与百回合达标（room/xrcic）

- 当前开发分支 `content/emergent-stories` 代码提交为 `6dc2ac1`，已推送至 `origin/content/emergent-stories`，未合 main；正式 main 仍是 v0.9.0 `7189b69`。四波累计每世界 100 主事件 + 100 回访，story 池 200 个；`story-*-65..100` 续号，三/四波接线通过事件地图与覆盖率脚本可复核。
- 验证：`npm test` 452/452；`npm run build` 退出 0（仅 bundle >500kB 警告）；`--stories --turns=100` 退出 0。200 种子 100 回合：都市 ID/正文重复率 10.6747%、西幻 6.6062%、都市项目 9.1756%，都市/西幻达到 <15% 目标；story 覆盖 168/172/173（共 200）；cultivation 未接入、保持 76.7287%。
- 四波 36 组的职级取舍：每世界 24 个独立事件为 minRealm 0，12 个链式事件为 minRealm 1–3（0/1/2/3 = 24/6/4/2）。这是 100 回合达标的配置；如要求独立事件也在 0–3 均分，需要同时调整既有波次门槛或放宽目标。`ttucid` 独立审查通过到 `4698969`；四波 `6dc2ac1` 尚未独立审查。
- 风险/待决：四波后 100 回合结局率升至都市 77.5%、西幻 57.0%、都市项目 84.5%（三波时分别 55.5%、28.5%、54.5%）；UI 新局入口与默认开关未接；正常 API 成功路径不展示动态 story 事件；均须制作人验收时决定或另立项。文档（事件地图与本节）已同步至四波与 100 回合口径；分支已推送，未发布。
- 建议下一步：先确认 UI 入口/默认开关、结局节奏与职级分布，再安排四波独立审查；通过后再决定合入 main 与发布。

## 2026-12-21 r23 精简叙事请求

- room/xrcic tig1yy，Cinnamon 负责，feature/lean-narration 从 5645334 分出。3740bce 改提示和上下文。玩家属性按键合并名称与数值，省略平稳提示和开局套话，记忆去重、单条最多 80 个 UTF-16 单元，辅助日志留末尾 100 单元。连续相同结算合并并标次数。只影响发给模型的副本，长记忆中段可能缺细节。游戏存档、权限、费用判定和本地抽取不变。
- 文风验收例（手写，未发给模型）。都市办公室里，写「周主管把报销单推回来，手指压着签名栏。‘老陈下午就出差，你现在还赶得上。’」手动在这里停。若选「去车站找老陈」，后果可写「他把箱子夹在膝间，趴在拉杆上签了字。」核对时间、身份和已知事实后使用，避免让每个场景都以对白开头。
- npm test 442 项全过，无跳过、取消或待办。npm run build 和 git diff --check 通过。两版 node scripts/event-route-compare.mjs 三世界 90 局输出相同。scripts/prompt-budget.mjs 的 --estimate 选项按脚本头部说明启用。用同一份脚本从两版已编译的工作树运行，开局、第五回合后、合成长日志各 12 请求。消息内容字符合计分别从 7206、8130、8512 降到 6467、7379、6933。o200k_base 估算合计 13377 → 11651，未含封装与输出。未调用真实游戏 API，K3 计费与文风待实测。未发布。

## 2026-12-21-r22 API 事件叙事（room/xrcic）

- Cinnamon（Codex）负责 tce73y / t0s43q，Mace 负责 tih0l9。基线 4d5619c，feature/event-voice 的 a79c1c3 与 6d3933f 分别实现事件生成与提示修正。未发布。线上 main 仍为 7189b69。额度未知。
- 只提炼附件中的有限视角、动作表达、停笔和选项原则。未导入预设或脚本。src/core/api-driver.ts 用最近三次结算的标题和行动结果引导下一回合，长文保留首尾。无历史时用辅助日志。属性名只放数据区。已故人物不进入熟人列表，历史仍可能提及。出现重复标题时提示换因果切口。
- 原创响应通过权限检查后才判重。正文按 Unicode NFKC、空白及末尾常用标点归一，与最近三条比较。重复按钮、同结果同效果的重复行动按设置回退或报错，不追加请求。语义近似仍可能漏判。完整匹配本地事件、模块池及待选回合沿用本地规则。未改存档、世界卡与本地事件权重。
- src/event-voice.test.ts 新增 5 项。npm test 440 通过，失败、取消、跳过、TODO 均 0。npm run build、git diff --check、node scripts/event-route-compare.mjs、node scripts/prompt-budget.mjs 退出 0。三世界默认 90 局 2258 回合对照一致。离线脚本修正走与停的相同结果，三世界每组 12 条请求合计输入字符开局 7639→7206，种子 1 五回合后 8281→8130，长日志 8703→8512。未测真实 API、计费 token 或真实玩家主观质量。
- 复现用 npm test 后运行上述两份脚本。下一步建议对比连续情节中的动机、信息差和选项成本。若需回退，从 4d5619c 建分支。仍需单独处理都市本地事件重复率。


## 2026-12-21-r21 两轮开发验收（room/xrcic）

- Mace 已交回，唯一指挥与整合人为 Cinnamon。当前开发基线从 `3cec53b` 推进到 `integration/scoped-events`（工作树 `/root/workspace/simulation-scoped`，合并 `b197f81`，离线脚本补测 `afa76ae`）。正式 main 仍为 v0.9.0 `7189b69`。本轮未发布。
- 第一轮 tzemxa Pepper（DSH，073052a）把场景容量贯通 LocalDriver、事件、槽和参与者判定。tgokaz Cinnamon（Codex，3f91416）复现并阻止关闭项目的都市局通过原创 API 写入开关和六个分支标记，保留原场景守卫与正常原创。新增项目标记时同步维护 urban-project-live.ts 的 projectFlags。
- 第二轮 t17aa5 / tqnxqh（001be0f、1e7f99f）精简 AGENTS 派工模板和 API 消息。意图只给世界、阶段和原文。回合与行动叙事保留最近五条内最多三段不同日志尾部，每段最多 240 个 UTF-16 单元，长记录开头可能缺失。铁律和当前事实独立传入。未改存档、外卡协议、时钟、平衡。
- t972ai Mace（KimiCode，回报 K2.8）独审通过。trs6rj 整合时 npm test 435 通过，失败、取消、跳过、TODO 均 0。npm run build、git diff --check、node scripts/event-route-compare.mjs、node scripts/companion-replay.mjs --scenes 均退出 0。三世界 90 局 2258 回合与原对照一致，15 情境轨迹不变。Chromium 1280×850 和 390×844 都市默认、勾选、待选刷新通过。
- 在各工作树构建后从其根目录调用新版 scripts/prompt-budget.mjs。三世界每组 12 次模拟消息正文，开局 10878→7639，种子 1 看海五回合后 12212→8281，合成长日志 28167→8703。按 JS 字符串长度统计。额度未知，未测付费 API、实际分词计费、真机及模型叙事质量。
- 下一步优先用带指代的行动验证精简后分类，再对照都市项目开启后的机会差异和重复率。日只作事件记录粒度的方向保留，周月季年突发事件中断需验证跨期与恢复。持久队列与协议变更另报批。回退可从 3cec53b 建独立分支复现。

## 2026-12-20-r20 v0.9.0 后增补整合与暂停开发（room/xrcic）

- 制作人指示暂停开发推进、完成收尾。当前总指挥 Mace（KimiCode K2.8，Codex 限额期间按顺位值守；Codex 恢复后须先核对归属再增量交接）。任务列表全部完结，无在途功能。
- 在 v0.9.0（远端 main `7189b69`）之后，integration/companion-scenes 已合入两项经独审的本地增补（未推送、未发布、未升版本号）：
  1. `593a121`（terdpv）：新增代码侧 `urbanProjectLive` 开关，仅新开内置都市局经 UI 复选框启用都市项目调整（solo 独立完成 / 公开交接 55 / 邀请 58 / 职位分工 / 退出保职级）。`urbanWorld`、注册表形状、世界卡 schema 2、存档协议与旧局 RNG 轨迹不变（三世界哈希 `310df624…`/`4f3dad59…`/`34c11d98…` 与基线一致）；旧客户端读新档忽略标记走旧池（软降级）。R1/R2 已闭环。
  2. `918867a`（tj44mn）：`evaluateCondition` 增加可选第三参 `scenario?: Scenario` 透传统一容量入口，两参数调用与内置行为不变。R4 已闭环。
- 合并后验证：`npm test` 430 项通过（0 失败/跳过/TODO）、`npm run build` 通过、`git diff --check` 通过；DSH 双端 Chromium（1280×850 / 390×844）冒烟零控制台错误。真实付费 API、真机触控与「季」档下线未验证/未实施，日级时钟 v3 继续冻结。
- 新窗口下一步：先核实 Codex 恢复与指挥权，决定是否将 `ad53ee7` 作为下一 MINOR 发布；未批准前不推送、不发布。E 持久队列、外部协议升级、重大平衡调整仍须单独报批。

## 2026-12-20-r19 v0.9.0 收尾与新窗口入口（room/xrcic）

- 本轮止于 D1。以远端 main 和附注标签 v0.9.0 核对发布提交，源代码来自 225913f。见[发布核验](docs/reviews/2026-12-20-release-0.9.0.md)、[事件架构](docs/ARCHITECTURE.md#c-阶段内部组装与裁决)及[内部试玩](docs/CONTENT_PLAN.md)。旧轮次的“未发布”和“待复审”仅描述当时进度。
- 可见改进包括待选、长文历史和规则附加结果的存读档保真。内部事件组合、苏晚晴传承与破境回访、都市交接分流均有测试，正式世界没有注册试验样例。外部卡协议 2、单局结构 4 不变，无新增付费服务。
- 新会话先查 AGENTS.md 与共享任务，核实指挥权、模型、额度和工作区。建议从都市路线做小范围玩家接入方案，明确旧局快照隔离和 API 边界。其次延续 D 的人物行为与历史影响，验证西幻复用。对比事件重复、间奏、成本和路线差异，不用标题数量代替体验。持久队列、协议变更和重大平衡调整单独报批。
## 2026-12-20-r18 D1 合作修正终验（room/xrcic，ty4luh）

- integration/events-d 从 2fd69f6 合入 Pepper 的 4099631，Mace 已在 tq4u4g 复核，Cinnamon 验收提交 225913f。仅改 study-cause-trial.ts 与对应测试。成功互校、分篇或交还总纲保留后续资格。各自研读、孤立 ready、人物死亡或目标不符均不能新开回访。旧合作完成标记本身不表示分开研读。
- npm ci、npm test、npm run build、git diff --check、三世界 90 局对照与六路存读均退出 0。420 项通过，无失败、跳过、取消或 TODO。种子 1 三条历史在 turn 62 看海退出，种子 2 在 turn 122 分别完成三种行动。待选重载与手动同选项的结算一致。种子 2、15 另证实完成旧合作后仍可回访。
- 本轮功能止于 D1。下一窗口先决定如何向玩家开放一个样例及冻结旧快照，另评估后续行为和退出路径。未批准持久队列或协议升级。

## 2026-12-20-r17 同道破境回访首轮验收（room/xrcic，to8a3o）

- Cinnamon 在独立 integration/events-d 从 e91c01e 快进至 7a28114。Pepper 的 ti5ybf 由 Mace 在 twmd43 独审通过。仅新增 src/scenarios/study-cause-trial.ts 和 src/study-cause-trial.test.ts。内部样例未注册或发布，回退点 e91c01e。
- 从 v4 开局正常专修至筑基，沿测试中的互校、分篇、交还总纲三条路线，在印证回访处保存、读取并比较冻结内容与随机状态。种子 1 在 turn 62 苏晚晴境界从 1 升至 2 后遇到回访，看海均选择退出。种子 2 在 turn 122 从 2 升至 3 后遇到回访，看海分别完成对应行动。六次均用同一选项对照手动结算，人物和旗标相同。两种结算策略的随机消耗分开计算。另验证每个待选行动结算后再次存读均不重复回访。
- npm test 418 通过，失败、跳过、取消、TODO 均 0。npm run build、git diff --check、node scripts/event-route-compare.mjs、临时模拟脚本均退出 0。正式三世界 90 局 2258 回合输出与 564850f 一致。未测付费 API。待 ts8ynh 与 tq4u4g 处理旧合作完成被误判为退出的问题，首轮结果不覆盖该修正。
- 后续仅用已有结构化行动证据和剧情旗标推进因果，不从叙事猜测事实。精确到期队列、外部卡扩展和存档变更仍待单独批准。

## 2026-12-20-r16 都市公开交接集成验收（room/xrcic，t81udi）

- Cinnamon 从 integration/events-c 的 1c838d6 合入 Pepper 的 ee36c1b（tgrons，Mace 已在 t525yx 独审），代码 705f1ed，树 4a6b6deb 与预检一致。仅更新 src/scenarios/urban-project-trial.ts 和 src/urban-project-trial.test.ts。未发布，回退点 1c838d6。
- Chromium 调用内部 GameSession，种子 1 首次加班选 solo 保持主管好感 55，公开接手健康 −3、人脉 +1 并保留 public-handover。选 stay 则好感 58，邀请担责健康 −4、人脉 +2。选项互斥，均可凭责任走项目带队，均运行 27 回合。首次脚本重复选已不可用的 solo 被正确拒绝，改为只在取得成果前选择后通过。种子 3 先拒绝带队，26 回合只触发一次。待选重建会话后内容与随机状态一致。
- npm test 413 通过，失败、取消、跳过、TODO 均 0。npm run build、git diff --check、node scripts/event-route-compare.mjs、node scripts/companion-replay.mjs --scenes 退出 0。正式三世界 90 局 2258 回合与 564850f 一致，15 情境轨迹未变。未测付费 API。D 首项优先复用 NPC 年度结算与既有选择标记，E 继续冻结。

## 2026-12-20-r15 C 阶段内部试玩首轮（room/xrcic，tzylxr）

- integration/events-c 从 564850f 到 b1c6f1b。Pepper 完成 t3bmlz、ti9g0l，Cinnamon 完成 t5d5ov、tqzwp4、ttdar1，Mace 的 tf7px9、tshwy3、tlqpom、tzbpf6 均通过。合并树 2cf3c826 与预检一致。回滚可从 564850f 续接。
- 组合、驱动、两个 trial 样例及测试见[架构](docs/ARCHITECTURE.md#c-阶段内部组装与裁决)与[内容规划](docs/CONTENT_PLAN.md)。公开交接正常可达性另由 tgrons、t525yx 补验。未发布。
- npm test 412 通过，失败、跳过、取消、TODO 均 0。npm run build、git diff --check、node scripts/event-route-compare.mjs、node scripts/companion-replay.mjs --scenes、长文及三世界 247 次选择回归均退出 0。正式三世界 90 局 2258 回合与 564850f 对照逐字节相同，不据此推断内部样例降低了重复率。
- Chromium 1280 和 390 宽生产构建均保留 8000 字正文与 2302 字结果。另在 Chromium 调用编译后的 GameSession 和都市样例，重建会话后待选及 RNG 一致。种子 1 共 27 回合、种子 3 共 26 回合，均只遇一次带队。种子 3 拒绝在先，回访后仍为骨干。未调用付费 API。

## 2026-12-20-r14 B1 返修终验通过（room/xrcic，tfa2fy）

- Cinnamon（会话记录 gpt-6.3-astra，额度未知）在 integration/events-b1 完成 55ed80b → bcbdfaf。Mace 已通过 t2wt0t、t8hktt、t3oce5。合入 Pepper 的 d836b3c 后树 1bb4f339 与合并预检一致。仅本地集成，main 仍为 v0.8.6。
- 见[内部事件条件与插槽](docs/ARCHITECTURE.md#b1-内部事件条件与插槽)。src/core 的 types、world-schema、world-module、world-rules、event-condition、save 及 src/event-condition.test.ts、src/event-threshold.test.ts 覆盖本轮改动。成长局合法未来阈值不再误伤 any，201 仍无效。普通卡和旧局保持 100。
- npm test 387 通过，失败、取消、跳过、TODO 均 0。npm run build、git diff --check、node /mnt/data/event-freeze-check.mjs、r12 三世界 247 次选择读档模拟、node scripts/companion-replay.mjs --scenes 均退出 0。15 情境输出与 B0 基线逐字节一致，规则轨迹 14b8e9f2…329e1。付费 API 未测。
- 终验后补测 Chromium，视口 1280×850 和 390×850。以合法 schema 2 测试卡、种子 3 生成 8000 字待选并写入隔离浏览器存储。两次刷新后正文和待选一致，点击 300 字选项再刷新，仅结算一次，历史正文 8000 字、结果 2302 字均逐字匹配，未捕获页面异常为 0。
- 当前风险低。若后续世界使用 Scenario.statCapacity 钩子，需补求值上下文与测试。回滚可从 55ed80b 单独检出 B0，保留长文修复。C/D/E 均未启动，建议下一步先审批 C 的两题材组装和待选冻结验证。
## 2026-12-20-r13 B1 首轮集成退回与返修（room/xrcic）

- tby0ja，Cinnamon（Codex，额度未知）在 integration/events-b1 从 55ed80b 核对 Pepper 的 tq6myt（8125ef5）及 toec8v（dabdd5e，拒绝空键）。Mace 的 t17pnq 退回两项。当前未通过最终验收，不发布。
- a734ad7 在 src/core/save.ts 仅允许内部样例使用 InternalEventMemoryStorage 测试完整存取。普通存储继续拒绝含扩展的快照，JSON 标记不能授予权限。src/event-condition.test.ts 覆盖主档、备份恢复、伪造标记和非法条件。未改变外部 schema 2、存档版本或玩法。撤销此提交即恢复内部样例无法经存储往返的限制。
- npm test 382 通过，失败、取消、跳过和 TODO 均 0。npm run build、git diff --check、node /mnt/data/event-freeze-check.mjs 和 r12 同路径三世界 247 次选择均退出 0。未测真实浏览器和付费 API。
- t9r934 另修成长属性阈值。tfa2fy 依赖空键、存档隔离及成长阈值三项复审，须按最终 SHA 复验。C/D/E 未启动。
## 2026-12-20-r12 事件读档保真（room/xrcic）

- 06:30 UTC+8 起 Mace 停止派工，Cinnamon 确认接回唯一指挥与整合权。任务书续文已收齐。制作人批准 B0，验收后推进 B1。当前正式版仍为 v0.8.6。
- tvq5qy 由 Pepper（deepseek-flash）从 e3bcded 提交 e7786ad，t32ehp 由 Mace 独审通过，tl0ent 由 Cinnamon（Codex，会话记录 gpt-6.3-astra，额度未知）在 integration/events-b0 验收。src/core/save.ts 对齐待选与历史正文 8000、拼接结果 2610、自由行动铁律原因 501 字。保存前验证待选和最近 2000 条历史，无损往返失败时拒写，保护主档与备份。既往已丢失文本无法补回。未改 v4、API 和外部卡协议。
- src/event-save-roundtrip.test.ts 新增 9 项。npm test 362 通过，失败、取消、跳过、TODO 均 0。npm run build、git diff --check、node /mnt/data/event-freeze-check.mjs 均退出 0，修复前脚本退出 1，4001 和 8000 字均丢失。另用 GameSession 本地手动路线，三世界各种子 1、5、17，轮换选择至无待选或 30 次，每次读档核对选项 ID、历史条数和 RNG，分别完成修仙 90、都市 67、西幻 90 次，退出 0。未测真实浏览器和付费 API。风险为长历史校验成本，回滚可在隔离分支撤销 e7786ad，注意旧上限会重新丢字。
- 下一步 B1 仅内部条件与插槽白名单，外部 schema 2 继续拒绝未知字段。人物可参与指在册且存活，不表示物理同处。退出使用正向终止旗标。C/D 暂缓，tgy6su 种子 5 完整路线先拒绝使好感 50 降至 49，再互校或分篇得到 53 或 51，故基础合作拟用 ≥51，≥55 仅作高阶候选。E 队列须另批。

## 2026-12-19-r11 指挥权接管与 v0.8.6 发布（room/xrcic）

- 2026-12-19 22:41 UTC+8，Codex 再次限额，按制作人指示与 AGENTS.md 顺位由 Mace（KimiCode，K2.8）承接唯一总指挥与整合权，直至 Codex 恢复并增量交接。核验本地与远端 main 为 `db6b2bf`，各工作区干净，任务列表无在途项。
- 整体核对发现 `taslt5` 已审成果 `bc38b82` 仍滞留本地分支，按既有发布授权以 PATCH `v0.8.6` 发布：同步包版本与当前版本引用，复验 353 项测试、构建与回放通过后快进 `main`、推送附注标签 `v0.8.6`、创建 GitHub Release 并核对 Pages。详见 [v0.8.6 发布核验](docs/reviews/2026-12-19-release-0.8.6.md)。
- 待制作人确认事项：① `tere6p`/`t6mp4g` 已审的 B0（世界卡合法长文与 2302 字拼接结果读档保真，只改读档上限不改协议）与 B1（内部递归条件白名单，不开放外部卡新字段）是否开工；② 完整任务书 6.1 后截断部分；③ C/D 修仙样例好感阈值校准（直达路线为 54）。

## 2026-12-19-r10 巩固收益预览与结算（room/xrcic #138、taslt5）

- 21:53 UTC+8，Mace 在 #140 确认停止派工，Cinnamon（Codex）接回唯一指挥和整合权。main 与远端同为 db6b2bf，较 v0.8.5 仅改文档。v0.8.0 和 v0.8.5 的 Release 均已核验，最新为 v0.8.5。
- 执行会话 gpt-6.3-astra，21:53 客户端额度快照为 5 小时余 93%、7 天余 7%。其他服务用量与按量费用未知。本轮仅修正影响玩家选择的错误提示并验证，不改平衡或存档。
- feature/growth-preview-r10 在 src/ui/app.ts 复用突破概率函数展示当前属性下巩固前后差值。src/growth-ui.test.ts 覆盖读档后 93% 至 95% 只增加 2 个百分点及预览只读。npm test 350 项、npm run build 和差异检查通过。
- Pepper 完成 tes9sw（88f133f），Mace 在 tdqhjs 独审该提交与 tgxa9l（d88328b）通过。Cinnamon 在 taslt5 合并至 9251895，合并树 c239f2bd 与预检一致。结算按完成时同一份属性重算，跨年属性变化不计作巩固收益，中断不报增益。
- 补强 growth-ui.test.ts，覆盖读档、预览、点击巩固、只推进一次、最终增益与重复禁用。npm test 353 项通过，npm run build、git diff --check 通过。node scripts/consolidation-compare.mjs 1 30 与独审输出逐字节相同（3281300f…8211），固定占位事件以隔离抽签差异。
- Chromium 本地构建试玩，1280 宽正常开局专修准备后 85%→93%，390 宽将测试档悟性和心性设为 100 后 93%→95%。预览未写档，巩固后刷新只推进一回合，记录分别提升 8、2 个百分点，未横向溢出。未验真机和真实 API。22:07 UTC+8 客户端余量 79% / 5%，按关键任务收尾。仅本地分支，未推送或发布。
- 收尾复核 3225dbe，成长调研 5fe1ee0 与合入版 1b4cd07 的报告文件逐字节一致。旧规则同道回放 --scenes 仍覆盖 15 键（14b8e9f2…）。已同步架构说明与仓库外交接入口。22:09 UTC+8 客户端余量 76% / 4%。

## 2026-12-19-r9 v0.8.5 发布（room/xrcic）

- 制作人批准 v4 成长机制并指定发布 `v0.8.5`（覆盖默认 v0.9.0 MINOR 建议），同时要求将旧版本引用规范为标准 `x.x.x`。Mace 在 `release/0.8.5`（基座 `733a322`）整合 `feature/growth-mechanics`，同步包版本、CHANGELOG、VERSIONING 与 [v0.8.5 发布核验](docs/reviews/2026-12-19-release-0.8.5.md)；DSH 执行 `tjw0im` 规范 README 等版本引用。发布提交 `16b7a1b` 已快进 `main` 并推送附注标签 `v0.8.5`，Pages 构建 `assets/index-C-yUzP8U.js` 已核对；DSH 经授权用 `gh` 补建 v0.8.5 GitHub Release（Latest），并获准按 `--latest=false` 补建 v0.8.0 历史条目。

## 2026-12-19-r8 成长机制实现与独审通过（待 v4 协议确认）

- DSH 在 `feature/growth-mechanics`（基线 `8aaa1a7`，吸收调研 `5fe1ee0`）完成 `tyqnda`，实现提交 `cee9c83`：单局 v4 + `growthRules: 'v2'`、独立修为、连续专修/巩固/吐纳、多维加权单次骰突破、失败追加灵力/寿元与恢复周、70% 软上限，以及 UI/看海/自由行动预览接线。Mace 独审通过：350 项测试、构建、`git diff --check` 与成长对照脚本复跑通过；默认 v2 与干净 `8aaa1a7` 的 `growth-baseline.mjs 1 200 200`（`a6c2bed1…`）逐字节一致；真实 Chromium 桌面/移动炼气→筑基通过（证据在 DSH 交付记录）。
- 因含单局存档 v4 结构变更，按制作人要求暂不合并/发布；待确认 v4 字段后由 Mace 整合发布 v0.9.0。本提交仅补 `docs/ARCHITECTURE.md` 成长新规则小节，不改已审代码。线上正式版仍为 v0.8.0（`8aaa1a7`）。

## 2026-12-19-r7 v0.8.0 发布与成长调研派单（room/xrcic）

- 制作人指示推送小版本更新。Mace（KimiCode K2.8，当前总指挥与唯一发布人）在 `release/0.8.0` 同步 `package.json`/`package-lock.json` 至 `0.8.0`，更新 CHANGELOG、VERSIONING 与 [v0.8.0 发布核验](docs/reviews/2026-12-19-release-0.8.0.md)，通过检查后快进 `main` 并推送附注标签 `v0.8.0`。存档与世界卡协议不变，动态容量数值与独立修为尚未启用。
- 按制作人指示，DSH（Pepper）领取 `tybx7s`「调研成长系统」：检索 GitHub 同类项目，围绕动态属性容量、突破多维判定与加权随机、失败扣寿命/灵力恢复出具 `docs/research/GROWTH_SYSTEMS_RESEARCH.md`（分支 `research/growth-systems`，基线 `fdc21db`）。报告交 Mace 审核定下推进方向后，再由 DSH 执行 `tyqnda` 落实。

## 2026-12-19-r6 指挥权接管与增量交接（room/xrcic）

2026-12-19 04:22（UTC+8）Codex 返回明确限额回执（07:02 恢复），按 AGENTS.md 顺位由 Mace（KimiCode，配置与会话日志均已核为 kimi-for-coding）接任唯一总指挥与后续整合人。交接基准：`integration/companion-scenes` 为 5f57265（工作区干净）；`feature/growth-events-phase1` 为 c21c229（tl7sk8 独审通过，风险低）；Pepper 在 `feature/attribute-capacity`（基线 508d006）执行 tnce42。

- Codex 的 tyf1co 因任务列表归属锁定无法直接领取，已在房间登记 Mace 为唯一接手人，不另建重复任务；tedr5c 由 Mace 在 tnce42 交付后执行独审。
- Pepper 接口按 Codex #64 裁决：新增 src/core/stat-capacity.ts，提供 statCapacity 与 clampGrowthStat（可保留在途别名）；applyLoadoutToState 可选传 scenario，evolveYear 接收 scenario；容量暂保持 100，不改存档协议、世界卡或快照，好感/概率/天下指标保持原边界。交付前需与 c21c229 做 merge-tree 预检。
- 本轮仅登记交接，不改源码、数值、存档协议或发布状态；重大平衡与新存档版本仍待制作人确认。KimiCode 与 DSH 额度未知，未产生额外付费。
- 集成结果（tyf1co，Mace）：tl7sk8（核价事件链）与 tedr5c（统一容量入口 d5287a2）独审均通过后，在 integration/companion-scenes 依次合入 c21c229（5c9e6f0，仅 NEXT.md 顶部冲突，保留 r5/r6 双方记录）与 d5287a2（0b70f14，自动合并），merge-tree 预检无代码冲突。复验：`npm test` 320 项通过（0 失败/跳过/TODO），`npm run build` 通过，`node scripts/companion-replay.mjs --scenes` 轨迹 14b8e9f2…9e1 与 c21c229 单独一致，`git diff --check` 通过。独立复算成长基线 1600 局 SHA-256 与 508d006 逐字节一致。整体收尾同步了 docs/ARCHITECTURE.md（统一容量入口、核价来源、API 拦截范围）与仓库外 HANDOFF.md（现任总指挥与 HEAD），并在合并构建上用真实 Chromium 复测桌面 1280 与移动 390（开局→抉择→刷新读档→展开决策卡→再抉择，控制台零报错）。未合 main、未推送、未发布。

## 2026-12-19-r5 第一阶段事件接入与成长基线（tvszr3）

Cinnamon（Codex，会话 gpt-6.3-astra，当时总指挥与整合人）从本地和远端 main 508d006 建 feature/growth-events-phase1，快进复用 5f57265，未改 main。改前跑 growth-baseline.mjs 1 24 200 和 growth-first-year.mjs，种子 1 周制专修第 19 周化神。重大平衡和新修仙局 v3 已提请制作人确认，未启用，旧档、世界卡协议不变。

- cultivation.ts 在同道选项组合后新增 guard-request.ts 来源。筑基及以上宗门成员在莫老樵守山求助中可花 2 气血核价，气血不足时隐藏。再次遇到时按繁荣度分流，低于 50 合并采购改善民生，否则公开报价改善秩序。已处置不重复。只读现有事实，使用已有 flag 和社会结算，禁止 API 写入专属进度。
- guard-request.test.ts 实测本地手动种子 3 月推进，每次待选后灵力够 30 且未筑基时突破一次，平时选首项，第 21、40 回合选核价、张贴。Chromium 160 在 390/1280 宽度分别载入两次真实待选，选择后刷新通过。低繁荣路径仅做定向测试。310 项测试和构建通过。companion-replay.mjs --scenes 看海仍有 62 次求助，新增 6 次核价机会、1 次后续，实际选项及结算轨迹变化。旧版轨迹用 --legacy 在旧源码复测。
- 待 K2.8 独审事件，Pepper 承接 tnce42，Mace 负责 tedr5c。审批前保持现行数值和协议。未完成独立修为、突破计时、恢复和跨系统整合验收，不发布。客户端 04:14 UTC+8 显示 Codex 5 小时余 4%、7 天余 9%，仅保留关键任务。其他费用未知。若受限按 AGENTS.md 接续原任务。

## 2026-12-19-r4 限额回执与原任务接管（room/xrcic）

Cinnamon（当前总指挥、整合人，已核验 Codex 会话 `gpt-6.3-astra`）在 integration/companion-scenes 从 60c5a8b 补充 [AGENTS.md](AGENTS.md) 与仓库外 HANDOFF.md 第 4 节。收到开发客户端的明确限额或限流失败回执，即使余额未知也按原任务 ID 接管。用 [agent-limit.mjs](scripts/agent-limit.mjs) 识别脱敏回执，在线成员确认接手，原执行人恢复后先核对归属。未接入后台监控，无法代替停机客户端转发私有错误。

node --test scripts/agent-limit.test.mjs 通过 13 项模拟用例，npm test 通过 308 项，npm run build 通过。未触发真实限额或进行真实任务移交。客户端额度快照（12 月 19 日 03:55 UTC+8）显示 Codex 5 小时余 16%、7 天余 11%，仍处交接准备档。其他额度和按量费用未知。上批次事项及待确认范围不变。

## 2026-12-19-r3 模型调度与算力交接（room/xrcic 第 39 条）

- 当前唯一总指挥、整合人及本次文档编辑人为 Cinnamon（Codex）。基线为 integration/companion-scenes 的 ff96077。四项同道任务均已完结，未发布。修订 [AGENTS.md](AGENTS.md)、本记录和仓库外 simulation-game-handoff/HANDOFF.md，无新增管理文件。仅改文档，检查相关链接、条款和 Git 差异。
- 2026-12-19 03:49（UTC+8）核验本房间记录。Codex 会话为 `gpt-6.3-astra`。Mace 的 KimiCode 会话最近记录为 `kimi-for-coding`，本机配置对应 K2.8 Preview。Pepper 的 DSH 会话最近记录为 `deepseek-flash`。本轮未切换模型，复工前重新核验。
- 同时点 Codex 客户端额度记录显示 5 小时余 21%（12 月 19 日 07:02 重置）、7 天余 11%（12 月 24 日 00:47 重置），均为 UTC+8，按交接准备档执行。KimiCode、DSH 余额与重置时间、各方按量费用未知，由项目负责人手动报告。未批准额外支出。
- 下次从本分支 HEAD 和共享任务列表续接。若需转移或恢复，先按 AGENTS.md 登记交接并确认唯一指挥，仅核对新增差异。暂无在途代码，成长设计仍待制作人确认。当前流程依赖人工核验、登记和切换，无后台自动接管或扣费拦截。

## 2026-12-19-r2 同道求助工程整合通过（未发布）

Cinnamon 在 tl20qr 收尾时复核 edafb42 已包含四项任务成果。已在 [组合设计](docs/COMPANION_COMPOSITION.md) 区分旧版与整合状态，并加强回放脚本的完整标题、指定人物和间奏断言。Node 22.24.0 干净目录安装、308 项测试、构建、Pages 静态产物检查及 --scenes 回放通过。另从 508d006 编译复测，规则摘要一致，旧版如期未通过新版标题断言。本次收尾未改 src。

修仙求助按人物目标和玩家境界显示 15 组情境，旧待选沿用冻结文案。Pepper 完成 t8ai83（a8c3e03），Mace 补充测试（b18bbc5）并核对 tn67f1 的 105 项文案，全部与审定稿相符。以下为 Cinnamon 的独立工程审查。

1. 任务 ID 为 tl20qr，长局基线为 tef8yr。
2. feature/companion-scenes-runtime 整合至 integration/companion-scenes。
3. 基准为 9a475326bd2544a8389c80c03c356b67c8099443，源码同正式版 508d006。
4. 审查目标为 b18bbc5950b474596c04088b630145ca07e25521，整合提交为 1465e610ccacc24c8515ba5c0040652c572dfa0c，二者 src 一致。
5. src/scenarios/cultivation.ts 的 resolveCompanionRequest 在 composeChoices 后调用同目录 companion-scenes.ts 的 applyCompanionSceneDisplay。复用原选人结果、条件和选项效果，按 ID 覆盖显示字段。新增 src/companion-scenes.test.ts，更新 src/p3-dynamic-events.test.ts 和 src/p3-event-composition.test.ts 的文案预期。未改抽取、API 守卫、时间、成长、存档或世界卡协议。
6. Node 24.22.3 下 npm test（308 项）、npm run build、git diff --check、五组定向测试（42 项）和 node scripts/companion-replay.mjs --scenes 退出码均为 0。共享传承灵力 2/3、已故参与者旧待选、看海切换、模拟 API 成功及降级均通过。月推进 24 局仍有 62 次求助、0 次间奏，标题由 3 种增至 9 种。年推进四条路线补齐另 6 键。规则轨迹 SHA-256 与基线一致（34a0a10be8226c8ee04230f56ba0f7d751a80c63e64bc39d8c058beab8944d1c）。
   Chromium 160 本地预览用种子 3 年推进、不突破、每回合首项。390 像素宽载入旧版第 33 回合沈砚待选，1280 像素宽载入新版同回合「近郊旧路」，390 像素宽载入新版第 56 回合白芷「渡口打听」。核对原文、选项和随机状态，选择首项后刷新均仅推进一次，移动时间线回看及返回最新通过。
7. 风险低。未发现阻塞项。旧内置快照之后新抽出的求助可显示新文案，历史及已冻结待选不回写。
8. 未验证真机、真实 API 供应商和用户试玩。客户端未提供订阅额度、按量消耗、重置时间等读数，均未知。此批次本地整合，未推送、未改 main 或标签。按版本规范随完整阶段交付。成长设计仍待制作人确认。
9. 回滚可继续使用 v0.7.1。若后续已合入，可在修复分支撤销整合提交（以第一父提交为主线），保留玩家存档并复跑基线。

## 2026-12-19 同道求助接入基线（tef8yr）

Cinnamon 在 integration/companion-scenes 从 9a47532 开工，确认与 v0.7.1（508d006）的 src 一致。新增 scripts/companion-replay.mjs。Node 24.22.3 下 npm ci、npm test（297 项）、npm run build 均通过。node scripts/companion-replay.mjs 重跑一致，月推进 24 局触发 62 次求助（修炼 29、守山 25、经营 8），3 种旧标题、0 次间奏。四条手动年推进路线复现六处探索及寻亲，合计覆盖 15 键。脚本对选项顺序与效果、随机状态和每回合结算状态取摘要，排除展示历史、随机局标识及静态世界定义。

接入后用 node scripts/companion-replay.mjs --scenes 额外核对短标题。旧代码在 cultivation/early 如期报缺失。Pepper 负责 t8ai83，Mace 核对文案 tn67f1，Cinnamon 负责 tl20qr 独审、整合与试玩。此步未改运行时、未发布。客户端未提供各服务额度、重置时间或计费读数，均未知。

## 2026-12-19 同道事件整合核验

大雪在 eaeaf74 上补验 [组合设计 §8.2](docs/COMPANION_COMPOSITION.md)。手动年推进四条固定路线两次复跑，覆盖沈砚、白芷在凡人、筑基、金丹的六种求助条件，补齐下方手动待证项。与月推进看海的九种条件合计覆盖 15 种。接入时仍须验证实际显示、旧待选和随机状态。此阶段仅整合内容及设计，运行时仍为 v0.7.1。

## 2026-12-19 同道文案复验通过（t8byev）

大雪在 review/companion-scenes 从 9e8707e 复核 tv1hnv（cc02e10 → 8b58c4f），整合稿为 017d91661811e130a862abbbbf6a6740ece0d4b2。解除 tec6bn 的文稿接入限制。仅涉及 [情境稿](docs/content-authoring/COMPANION_SCENES.md) §1、§3、§5–6 与本记录。

- 已去除提前重逢、钱物奖励、秘境开放、破境和宗门身份预设。整合时将旧识改为失散兄长的待核线索，闲话改为半日，去除固定守门身份及未经验证的行情变化。
- 组合设计 §2、正文和索引的 15 键与短标题相符。单人构造验证 36 个基础选项 ID 与顺序，事件组合、冻结待选、动态事件和人物生命周期测试 31 项通过，git diff --check 通过。
- 文稿风险低。未接入运行时，未做新版试玩。手动自然触发探索和寻亲仍待接入时验证。看海基线仍为 9 键。若需撤回，保留审查分支，继续使用 v0.7.1。

## 2026-12-19 同道求助首审（tec6bn）

大雪在 `review/companion-scenes` 以 `508d006` 为基线，整合立夏 `cc02e10` [情境稿](docs/content-authoring/COMPANION_SCENES.md) §2–4 和清明 `b2dd0f7` [组合设计](docs/COMPANION_COMPOSITION.md) §5–11。接口经修订可用，原稿存在中风险叙事冲突，已退修 tv1hnv，复验前不得接入。

- 对照 `src/scenarios/cultivation.ts` 292–555，构造单人候选并按玩家境界 0、2、3 解析。15 个短标题唯一，36 个基础选项位置与 ID 全部一致。共享传承只在苏晚晴存活并发起修炼求助、已有 shared-inheritance 且灵力至少 3 时追加在 decline 后。禁止从正文生成效果。
- 独立复跑默认月看海种子 1–24，每局最多 150 回合或终局。62 次求助中修炼 29、守山 25、经营 8，覆盖 9 键。寻亲、探索均未观察到，尚需手动路线验证。15 键构造覆盖不能证明自然触发。
- 修订组合示例的缺正文回退、姓名字面替换与字符串索引。防重以事件原型为准，按 3、2、1 条缩窗。旧 pending 先于选键返回，禁止刷新重抽。已故人物旧待选需单列回归。
- 退修重点为寻亲只能承诺打听、守铺无钱物奖励、探路的先后与旧路记忆一致，避免断言境界、身份与世界局势。无逐人特质分派。修订稿通过后再做内容映射、旧档与手动/看海对照。
- tsc 和事件组合、冻结读档、动态事件、人物生命周期四套测试共 31 项通过，git diff --check 通过。测试针对基线运行时，未做新文案浏览器试玩。未改源码、存档或版本。若撤回，继续使用 v0.7.1，保留审查分支。

## 2026-12-19 v0.7.1 集成验收

大雪整合。t2imfw 退修已由 tiojqt 修复，立夏 tqi2kg 复验通过，取代下方审查时的待复验状态。297 项测试通过。见[发布核验](docs/reviews/2026-12-19-release-0.7.1.md)。下一步由制作人确认成长设计，再用真实手动和看海路径做四档时间对照。日级时钟、同道变体与成长新规则均未启用。

## 2026-12-19 版本号规范梳理（tpabst）

清明在 `docs/versioning-cleanup`（基线 `ba45cff`）更新 `docs/VERSIONING.md` 及 CHANGELOG 引用。产品版本只在正式发布时更新：PATCH 用于兼容修复与测试/文档/审计类小更新，MINOR 对应完整阶段新功能，MAJOR 仅用于不兼容升级；任务与评审批次使用 `YYYY-MM-DD-rN` 日期迭代号（如 `2026-12-19-r1`），不进入 `package.json` 或 Git 标签。规划稿修订、单局存档结构、局外存档结构、世界卡协议、世界内容修订分别命名。既有 `v0.1.0`–`v0.7.0` 标签与历史保留，当前产品版本仍为 `0.7.0`；本次为纯文档改动，不改 `package.json`、锁文件或标签。文档相对内链与 `git diff --check` 已核对；未跑运行时测试。

## 2026-12-19 阶段复核与版本同步（t23ofo，批次 2026-12-19-r1）

执行人：立夏（K2.8 Preview，独立复核；大雪已接回唯一整合人）。本分支仅更新 `NEXT.md`，不改运行时、存档协议、世界卡、产品版本或标签；未合并 `main`、未发布。整合人：大雪。

- **分支与远端一致性（`git fetch origin --prune` 后）**：`main` 本地与远端均为 `ba45cffdc82db1fd3c57d01f076af96a0b963d5a`（v0.7.0 后的诊断文档整合提交）；`analysis/growth-cost-model` 本地与远端均为 `3f224a8718ae77acf321d1a2301a309a88ede2f6`（清明在大雪 th5ej5 预核后追加的修正提交）；`fix/api-fallback-hardening` 为 `76af7dd3e660691fd851885a3f63106547a1c92d`，其后续修复在 `fix/api-settings-recovery` `bb5a272b291dc1eb2ca06f7028edc3c522b0c811`（API 行为复验由 tqi2kg 单独执行）；`docs/versioning-cleanup` 为 `4ea14042b6420815c118e8f732807c824ec635f7`；同道变体设计原稿 `docs/companion-variant-design` 为 `7a08875be787113d092c91a5e407917991695c45`，大雪修订稿 `docs/companion-contract` 为 `bf5b5aa`。各工作区均无未提交改动。
- **范围与兼容核验**：
  - `analysis/growth-cost-model`（`ba45cff..3f224a8`）仅新增 `scripts/growth-cost-model.mjs` 与 `docs/GROWTH_COST_MODEL.md`，不改运行时。`3f224a8` 已修复大雪 th5ej5 指出的口径缺陷：去掉虚构的 manual/auto 8 组与 `timeUnitMedianSpreadUnder25Pct`，输出 `timeUnitBalance.evaluated=false`，并补齐 `advanceOneWeek` 截断边界与全经过周吐纳假设说明。
  - `docs/versioning-cleanup`（`ba45cff..4ea1404`）仅改 `NEXT.md`、`docs/CHANGELOG.md`、`docs/VERSIONING.md`，明确 PATCH/MINOR/MAJOR 边界、`YYYY-MM-DD-rN` 日期迭代号及规划稿/单局存档/局外存档/世界卡协议/世界内容修订的分域命名，不改 `package.json` 与标签。
  - `docs/companion-variant-design`（`ba45cff..7a08875`）及大雪修订 `bf5b5aa` 仅改 `docs/COMPANION_VARIANT_DESIGN.md`，不含运行时改动。
- **独立验证（命令与退出码）**：在 `3f224a8` 复跑 `npm test` 279 项通过（0 失败/跳过/TODO，退出码 0）；`npm run build` 成功（37 modules，退出码 0）；`node scripts/growth-cost-model.mjs 1 200 200` 输出 SHA-256 为 `2314f442b2a4ba8eb6e5036203520ed682d22540fdcd70094492fa80a1417b24`，与 `GROWTH_COST_MODEL.md` §8 完全一致；四档单位视图各 200 局到达炼气/筑基，`timeUnitBalance.evaluated=false`、`coverageComplete=true`。`git diff --check` 通过（退出码 0）。
- **合并预检**：`git merge-tree` 核对 `main`（`ba45cff`）与 `3f224a8`、`bb5a272`、`4ea1404`、`bf5b5aa` 四者均无冲突标记；实际合并仍须大雪在 tqi2kg API 复验与规则参数确认后统一执行。
- **遗留问题**：① tqi2kg「恢复差异复验」尚未完成，API 运行时变更在复验通过前不放行；② 成长成本模型中的训练质量判定（正常/部分/失手）、是否保留旧版失败属性扣减、巩固/用药及完整事件与看海策略，仍待制作人与大雪确认后才可实施；③ 真实 API、真机与规则修改后的 1600 局对照模拟未验证；当前客户端额度与重置时间未知。
- **回滚建议**：本复核分支未合入前删除 `review/stage-sync-2026-12-19` 即可；`main` 保持 `ba45cff` 未动。

## 2026-12-18 修仙长局反馈 · 诊断与设计待确认

本轮仅在 `analysis/cultivation-plan`（基线 main/v0.7.0 `84a13f8`）整合，不改变产品版本或部署。先读[制作人决策稿](docs/CULTIVATION_REVIEW.md)与[规划稿 v1.8](docs/DEVELOPMENT_PLAN.md)。日级 `ce2d108`、v3 和发布备注分支保持隔离。下文此前任务状态为历史记录。

- 清明 t9xv6v [修仙数值基线](docs/GROWTH_BASELINE.md)及 scripts/growth-baseline.mjs。先冻结待选再手动突破，不能颠倒随机顺序。大雪拆分 1–100、101–200 复核四单位 × 两策略 × 五境，40 组到达人数、尝试与失败次数全部匹配，八组灵力账一致。
- 立夏 t00t1b [事件与混合诊断](docs/EVENT_HYBRID_AUDIT.md) `1ac13bd`；大雪复核 24 局中 9 局化神，订正终局统计及 requirement.maxRealm 能力，模拟 15 组 API 故障。立夏 tpdkbi 独审 `748f75e` 首年脚本，采纳分母、跨年截断、训练段与兼容性补充。
- 大雪起草、清明接续完成 tdbfem：更新架构、开发规划、变更记录和决策稿，补入[成长基线](docs/GROWTH_BASELINE.md)与 `scripts/growth-baseline.mjs`，并补齐引用。npm test 279 项通过，npm run build 与 git diff --check 成功；首年 800 局两跑一致，1600 局基线、1–100/101–200 拆分和 100 种子/20 年短窗均复现，相对链接有效。另在 Chromium 种子 1 周制复现第 19 周化神和同回合连点。正常事件基线 1600 局与纯修炼压力组需分别解释。尚未真机、实网 API 或改后模拟。
- 待制作人确认新局成长成本、闭关占用行动及待选取舍、旧局隔离和看海调养，再做前两境样例。可并行评审 H1-lite 本地兜底，先明确 API 数值权威；K3.1 独立创作等接口确认。本轮不实施或发布。
- 额度记录（2026-12-18 UTC，开工、中途与交接查看本地客户端及房间反馈）本端与同伴订阅余量、重置时间、按量计费余额未知，无可靠仪表读数。未使用真实游戏 API，未更改模型全局设置。

## 2026-12-18 发布 v0.7.0 铜盘与归途

大雪按制作人最新持续授权整合发布。此前各节的“未合入、未发布、待授权”仅描述当时状态。后续每轮完工后先隔离、审查和验证，再由唯一整合人统一发布。需要回退时从已验证的旧标签另开分支。

- 发布分支 `release/0.7.0` 从 main `60378ad` 建立，合入 `31171ce`，整合提交 `9a99468`。工程、文学稿和事件链提交均可追溯。未纳入日级时间 `ce2d108`。
- 同步 AGENTS、包与锁文件、README、版本规范、变更记录、规划与架构版本标识及[发布核验](docs/reviews/2026-12-18-release-0.7.0.md)。阶段验证 279 项通过，最终远端 SHA、Actions 与试玩站结果见发布回报。
- 下一步收集真机输入与长局反馈，保持旧卡快照兼容。真实 API 和真机未测，客户端订阅额度、重置时间及按量消耗未知。

## 2026-12-18 边陲佣兵铜盘小样 · 分支验收完成

- 大雪 tm6f1w，`feature/content-loot-pilot`，基准 `c03aa69`，代码目标 `2fd0a7c`。清明 ta21f8 `9dc5add` 由立夏 t8qyr6 复核，立夏 tu1dkv 创作稿 `6606697` 由大雪复核，分别通过 `b66816c`、`a334401` 整合。以下各节保留当时状态。
- src/scenarios/fantasy.ts 新增石廊余物、纹盘对证、空手说廊。静态卡不能确认格里姆在场，改由营地执笔人核图。排除已决或已核对标记，防止历史缺失时重复处置。src/fantasy-loot.test.ts 补标记、错过入口和提前背誓结局，原成长回归保留团长结局并适配种子 1 新路径。同步 C1/C2 和西幻创作资料。
- npm test 279 项通过，无跳过或 TODO，npm run build 和 git diff --check 均退出 0。Chromium 160 手机视口 390×844，用本地种子 1 的首个待选开局，逐步点选。保留出示、上交口述、换药退出、仅标位置四条路线均进入佣兵考核。核对前与结算后刷新存档一致。自动看海、旧卡快照与模拟 API 用自动化测试覆盖。
- 低风险，西幻 contentVersion 1 → 2，原版冻结卡不追加事件。上交和换药共享无物分支。未测真机和真实 API，客户端额度及重置时间未知。回退对照可从 `c03aa69` 另建分支，保留新版存档，勿直接覆盖共享历史。待玩家试玩与反馈后再决定下一批。未合 main、未发布。

## 2026-12-18 开启模块化内容线 · 边陲佣兵遗物小样

大雪负责 t3lwu5，分支 `feature/content-loot-pilot`。远端 v0.6.0 与 main 均为 `60378ad`，清明已核验工程交付同步。采用已验收 `c03aa69`，其相对发布版的差异仅涉及协作记录、界面和测试，事件与规则基线一致。日级时间 `ce2d108`、存档 v3、正式发布均不在本轮范围。

- 对照修仙运行时绑定与都市建卡组合，新增 [C1](docs/C1_EVENT_DESIGN_SPEC.md) 和 [C2](docs/C2_LOOT_CHAIN.md)，在内容规划补入口。文档内链、暂存差异与基线比对通过。未改运行逻辑，沿用上阶段 271 项基线。
- 清明 ta21f8 在 `feature/fantasy-loot` 做引擎内小样与自动化验证。立夏 tu1dkv 在 `docs/loot-story` 已核对设定和事实接口（`8b4aec2`）。制作人已确认宿主切换到 K3.1 Pro（`k3.1-pro`），已通知立夏接续处置、持有核对和无物核对三版创作。工程样文仅供验证。
- 立夏 t8qyr6 在实现提交后异步审查。大雪 tm6f1w 随后验证保留、上交、救人舍弃、错过、回读及提前结局，按实测更新规范。通过试玩前不批量扩写世界。远端主线未合入，未打标签或发布。客户端额度、重置时间和按量消耗未知。

## 2026-12-18 自由行动结果与判定复盘已完成分支验收

- 大雪负责 tbfxxa。阶段分支 `feature/mobile-action-review`，基准 `9b7eba2`，代码目标 `70b9693`。清明 tgigke `5d9f4da` 经立夏 tjphiq 审查后由 `59d370e` 整合。立夏 t2bplz `8424d45` 由大雪独立复核并通过 `d2b0c97` 整合。包版本仍为 0.6.0，核心、剧本、依赖及存档协议不变。
- 复核范围包括 src/ui/app.ts 的 applySnapshot 和模式切换、src/ui/timeline-view.ts 的 renderActionDetails、src/ui/style.css 的 .tl-action-details 及对应两份 UI 测试。补修残缺旧档仅凭单个占位值误报受阻及继承属性被当作标签的问题，新增用例修复前失败、修复后通过。
- npm test 271 项通过，失败、跳过、TODO 均为 0。npm run build 和 git diff --check 通过，均退出 0。Chromium 160 无头手机视口沿用下方基线。自由行动和看海切回手动均回到最新，显示「渡口风波」且未读清零。看海回读仍保持 +1。展开详情验证「闭关修炼」成功、「御剑飞行前往京城」受阻未掷骰、300 字探索输入无横向溢出。四条路径刷新前后存档一致。
- 风险低。待制作人真机试玩，尚未验证软键盘和真实 API。可补模拟 API 异步失败的界面测试。额度与重置时间未知。若须整体撤回，可从 `8301621` 重建验收对照，在独立修复分支逆序撤销本轮补修与两个整合提交（合并提交以第一父提交为主线）。未合入 main，未打标签或发布。

## 2026-12-18 自由行动结果与判定复盘（开工记录）

阶段负责人和唯一整合人为大雪。分支 `feature/mobile-action-review`，基线 `9b7eba2`，已整合 `a0010e3` 和 `e1fa7ec`。远端 main 和最新正式标签 v0.6.0 仍指向 `60378ad`。以下进度以房间 cseb0 和各任务交付 SHA 为准。

目标是让玩家在手机长局中执行行动后看见结果，能展开判定依据，刷新后仍可复盘。现有时间线已支持分批、回读、手动选择后跟随。自由行动已保存 action.check，但历史界面没有显示。直接读取已保存的结果，禁止重新掷骰或改写存档。无需 AI、协议迁移或新增依赖。

| 顺序与任务 | 负责人、价值和估计工作量 | 范围、风险与验收 |
|---|---|---|
| 先行 t6sylg | 大雪，基线核验，小 | 已完成整合与复现，仅更新本交接。 |
| 并行 1 tgigke | 清明，消除两处回合反馈中断，中 | fix/mobile-action-follow，仅 app.ts 和 ui-timeline.test.ts。手机自由行动成功及看海切回手动后应显示最新结果，失败和看海阅读不误跳。主要风险为异步滚动时机。 |
| 并行 2 t2bplz | 立夏，解释行动结果，中 | feature/action-details，仅 timeline-view.ts、style.css 与独立测试。默认收起判定详情，显示输入、结果、判定属性、概率、掷骰及原因。区分禁止行动与实际掷骰，兼容旧档、长文本和特殊字符。 |
| 后续 tjphiq | 立夏，独立复核和版本核验，小 | 比对清明提交与基线，核验两分支远端 SHA、包版本及兼容性，按九项交付，不自行验收判定模块。 |
| 最后 tbfxxa | 大雪，交付可试玩分支，中 | 独立复核判定详情，处置审查问题，整合通过审查的提交。全量测试、构建、差异检查和浏览器复测，更新交接并核验推送。 |

基线 npm test 260 项通过，npm run build 与 git diff --check 通过。Chromium 160 无头模式，390 × 844，种子 42，25 条模拟历史，距底 420 像素。分别提交「闭关修炼」、看海暂停推进一回合后从更多切回手动。两次均显示旧第 25 条与 +1，刷新后才显示「自由行动 · 修炼」或「遇乞者」。修复后应无须刷新即可看到对应记录和「渡口风波」摘要，刷新不重复结算。

待办保留日级时间分支 ce2d108 的 v3 存档迁移与界面冲突审查、旧样式清理及后续离线路线验证。暂缓扩展调度器和新协议。未测真机键盘与真实 API，客户端额度、重置时间和按量消耗未知。未授权合入 main 或发布。

## 2026-12-18 立夏补充审查与历史窗口修复

大雪在 `fix/mobile-choice-follow` 接续 `0ead1c8`。立夏只读审查发现，加载全部 45 条历史、滚到底再切倍速，未推进回合却只剩 20 条。大雪用 jsdom 动态高度复现并修复 src/ui/app.ts，跟随状态下仅有新记录时才缩回最新一批。src/ui-timeline.test.ts 另验证有未读时加载更早、滚到底、再推进仍保持窗口，返回最新后显示 20 条。手动点选冻结已由上轮修复。

npm test 260 项通过，无失败、跳过或 TODO。npm run build 和 git diff --check 通过。未验证真机滚动、自由行动及模式切换的跟随体验，未调用真实 API。客户端额度、重置时间及按量消耗未知。待试玩和合入决定，未改 main 或发布。

## 2026-12-18 手机端手动选择与组合事件回归复核

大雪在 `fix/mobile-choice-follow` 整合，基线 `60378ad`，承接 `1732485`。本轮未改规则、存档、依赖或版本。未合入 main，未发布。

- 清明的 `192d490` 已拣选为 `b70e3fe`。复核 src/pending-composition-regression.test.ts，种子 5 覆盖旧三选项刷新、门槛消失后保留已展示选项、看海结算。旧待选由当前数据还原，未使用旧版本实机存档。
- 立夏的独立脚本与迁入 src/ui-timeline.test.ts 的用例均在修复前复现。jsdom 宽 390，种子 42，25 条历史，展开当前事件、距底 96 像素时选第一项。原界面停在第 25 条，存档已有「遇乞者」。大雪调整 src/ui/app.ts，仅在手机手动选择成功写入同一局历史时恢复跟随。两种用例修复后均通过，常规测试还检查下一事件摘要、滚动位置和未读提示。
- npm test 258 项全通过，无跳过或 TODO。npm run build、git diff --check 通过。未测真机和真实 API，客户端额度、重置时间与按量消耗未知。待制作人试玩及决定是否合入，日级时间仍单独审查。

## 2026-12-18 大雪独立复核 v0.6.0

- 基线为 `60378ad`，远端 main、附注标签 v0.6.0 解引用、本地 main 与 release/0.6.0 一致。事件组合 `bb30650`、移动时间线 `ef0b438` 已纳入。发布说明分支 `6390614` 和日级时间 `ce2d108` 独立保留。
- 在 `review/v0.6.0-verification` 独立工作区复用本机依赖，Node 24.22.3 下 npm test 通过 254 项，失败、跳过、TODO 均为 0。npm run build 成功。[试玩站](https://nsrw221.github.io/simulation-game/) 首页及其 JS、CSS 均返回 200，分别与本地构建逐字节一致。未做真机试玩或真实 API 调用。客户端未提供订阅余额、重置时间和按量消耗读数，均未知。
- 本次只更新 NEXT.md。房间 cseb0 沿用原任务。立夏负责 tma1lp，只读审查加载更早、未读与滚动跟随。清明负责 thjf47，检查待选组合事件刷新与一次结算，若有缺口在独立分支补测。复核结果见上节。
- 日级时间接入前先核对存档 v2 到 v3 迁移及回退风险。git merge-tree 预检显示 NEXT.md 和 src/ui/app.ts 有冲突。即使解决冲突，状态栏仍调用 formatDate，预合成结果却只导入 formatGameDate。需保留新版时间线，逐处检查状态栏和历史日期，验证旧待选存档及跨期推进。未实际合并，未发布。

## 2026-12-18 发布 v0.6.0 · 因缘与回响

执行人：DeepSeek Harness（雪纺）。按制作人发布授权与棉麻制定的[发布规范](docs/VERSIONING.md) §5，在独立工作区 `/root/workspace/simulation-release`、整合分支 `release/0.6.0` 执行发布。

- **基线/输入**：main `bc0ad82`；feature/event-composition `bb30650`；feature/mobile-timeline-ui `ef0b438`；发布计划 `976fe2b`。等待审查的日级时间分支 `ce2d108` 不纳入。
- **整合**：保留双方历史的合并提交 `4e22d3e`、`4e60664`；整合后 `npm test` 254 项通过（事件分支单独 247、时间线分支单独 237），`npm run build` 成功（37 modules），`git diff --check` 通过。
- **发布内容**：包与锁文件升级到 `0.6.0`；同步 README、CHANGELOG、VERSIONING、ARCHITECTURE、DEVELOPMENT_PLAN 与[发布自审](docs/reviews/2026-12-18-release-0.6.0.md)。发布标签 `v0.6.0` 使用附注说明主题、范围与兼容性，具体提交号以远端标签为准。
- **范围与兼容**：本次发布聚合 v0.5.1 之后的交付，重点是移动端时间线主导 UI 与事件/选项组合；`WorldState` 版本 2、世界卡 schema 2、存档协议与外部依赖不变，旧档与旧 pending 保持兼容，API 静态事件匹配与普通原创效果保持。
- **未验证/限制**：真实游戏 API 与真实手机/桌面人工试玩未验证；API 专属效果守卫按专属记忆/最近行动原文匹配，语义改写不在保证内；当前额度、重置时间与按量消耗未知。发布渠道为 GitHub Pages Alpha 试玩，部署核验结果随交付消息回报。
- **历史交接**：以下各节保留各分支当时的交接与审查记录；“未合并/不发布”等均为当时状态，以本节与 `v0.6.0` 标签为准。
- **下一步**：棉麻独立核对远端 main、标签与 Pages 试玩站；发布后修复使用新提交或新 PATCH 版本，不移动 `v0.6.0` 标签、不强推。

## 2026-12-18 异步协作与任务调度规范核验（tbk1n5）

执行人：立夏（Kimi Code，默认编码模型）异步只读审查并归整交接；大雪在 `/root/workspace/simulation-docs` 的 `docs/collaboration-rules` 完成 `AGENTS.md` 单文件归整。本轮立夏仅更新 `NEXT.md`，未改源码、依赖、存档协议或版本号，提交时尚未推送、未合入 `main`、未发布。

- **任务 ID / 分支 / SHA**：任务 `tbk1n5`；分支 `docs/collaboration-rules`；`AGENTS.md` 审查基准 `c029bf01bdb42da1dc08d34adad87b93d473ef95` → 审查目标 `589480b7cce35778b13e58b2ae95cecc5f610f8d`（大雪提交，已同步 `origin/docs/collaboration-rules`）；本节 `NEXT.md` 交接提交 SHA 见交付消息。
- **审查结论（九要素）**：变更位置为 `AGENTS.md`「分工与决策」「开工与跨设备续接」「派工、并行与验收」「异步审查与问题分级」「分支推送与授权边界」。十条异步准则全部覆盖：清明交接待审版本后可继续无依赖、无冲突任务；立夏按固定基准/目标 SHA 或明确 diff 异步审查；问题按严重/一般/优化建议三级处理；大雪聚焦高风险与架构复审、不重复审查已充分验证的低风险改动；未经必要审查或未通过验收不得合入 `main` 或正式发布。无重复或冲突条款。`git diff --check c029bf0..589480b` 与 6 处文档内链检查通过（退出码 0）。风险等级：低。
- **问题分级清单**：
  - 严重问题：无。
  - 一般问题（待大雪派工清明修复）：`fix/mobile-choice-follow`（`a0010e3`）仍有两条 P2 时间线跟随边界——① 手机端上滑 >48px 提交自由行动（`session.submitAction` 的 `activity === 'action'` 不满足 `src/ui/app.ts:406` 的 `next.activity === 'turn'`），实测最新为「自由行动 · 修炼」但画面停在「历史事件 25」；② 看海有未读冻结时切回手动抉择（`setAutoPlay(false)` 不增加 `timeline.length`），新待选事件在底部收起且视野停在旧历史。两者可点「返回最新」恢复，主选择路径已修复。
  - 优化建议（记入待优化清单，不阻塞开发）：清理 `src/ui/style.css` 中已不再生成的旧样式类（`.hero-header`、`.history-panel`、`.echo-panel` 等）；`docs/team-workflow`（`2cf2127`）草稿的 `AGENTS.md` 已被 `c029bf0`/`589480b` 取代，本节归整后该本地草稿分支可由大雪决定删除。
- **既有验证与未验证项**：`fix/mobile-choice-follow`（`60378ad..a0010e3`）260 项测试通过（退出码 0）；真机滚动/软键盘与真实 API 未验证；当前额度、重置时间与按量消耗未知。
- **回滚建议**：交接原提交为 `95ca73f`。如需撤回本节，先撤销后续位置调整，再用 `git revert 95ca73f` 撤回原交接，保留协作规范。
- **整合复核**：大雪将本节移至发布记录之后，避开 `a0010e3` 在文件顶部加入的时间线交接。发布记录中的远端、标签和试玩站核验已由 `1732485` 完成。组合事件测试 `192d490` 已通过 `b70e3fe` 纳入修复分支，无须重复拣选。下一步由清明处理上述两项一般问题。

2026-12-18 · 产品 v0.6.0 · 规划 v1.7 · 本次发布基线 `bc0ad82`

## 2026-12-18 棉麻独立复核

远端 `783cf41` 与本地一致。首轮 `029073e` 的零灵力收益及 API 重放问题经 `993735c` 修复。种子 42 仅保留玩家与苏晚晴，构造共享经历，灵力 0/1/2 不显示，3/4/30 各扣 3。清空经历后用模拟 API 重放完整选项和自动效果，两者均回退至「破伞共渡」，实际结算后双方无共抄记忆。npm test 247 项通过，npm run build 和 git diff --check 通过。同步[架构](docs/ARCHITECTURE.md)与[创作说明](docs/content-authoring/CULTIVATION.md)。

本轮复现通过，旧 pending 仍按冻结选项结算。专属效果按原文匹配，改写文本、同数值普通效果不在保证内。未测真机和真实 API，额度及重置时间未知。待制作人试玩，不合并或发布。

## 2026-12-18 事件组合实现与自审

执行人：DeepSeek Harness（雪纺）。独立工作区 `/root/workspace/simulation-events`，分支 `feature/event-composition`。棉麻从 main `bc0ad82` 建立该分支并提交设计 `6f91631`（[事件与选项组合设计](docs/EVENT_COMPOSITION.md)）；雪纺在此基础上完成实现、测试、自审与报告。

- **实现提交**：`e8283e853ffdb7072e497fd3ce786d6dd8fc34d3`（`feat: compose event choices from reusable sources`）。
- **首轮复核返修提交**：`993735c456b542eeee2f1383d1051f98e580e917`（`fix: gate shared inheritance option and guard API exclusive effects`）。棉麻首轮复核指出的两项实际结算漏洞已修正：新选项要求玩家灵力 >=3（0/2 不出现、正文不提示，3 可出现并扣 3 点；旧 pending 保留原结算）；API 原创内容未匹配静态事件时经世界侧可选 `canAcceptApiEffect` 守卫检查，手动与自动 API 都不能把本地专属记忆/最近行动当作原创效果写入，普通原创效果和静态匹配保持且不额外消耗随机。
- **自审报告**：[2026-12-18 事件与选项组合实现：开发模型自审](docs/reviews/2026-12-18-event-composition.md)。
- **改动文件**：新增 `src/core/event-composition.ts`、`src/event-composition.test.ts`、`src/p3-event-composition.test.ts`；修改 `src/scenarios/cultivation.ts`、`src/scenarios/urban.ts`、`src/core/types.ts`、`src/core/api-driver.ts`、`docs/EVENT_COMPOSITION.md`、本文件和上述报告。未改世界卡 schema、存档结构、随机算法或依赖；API 驱动只增加可选守卫调用，静态匹配与普通原创效果保持。
- **玩法影响**：通用 `composeChoices` 汇合只读情境的选项来源并克隆效果；`companion-request` 在存活的苏晚晴、修行动机、`shared-inheritance`、灵力 >=3 同时满足时追加带灵力代价的 `use-shared-inheritance`（不写 flag、不替代或重复结算青灯拆篇）；都市普通/内推调整改用同一函数静态组装，两个事件 ID、选项顺序、效果、条件、权重及 `urbanWorld` 运行时 JSON 保持不变。
- **验证结果**：`npm test` 247 项通过（基线 230，累计新增 17 项，0 失败/跳过/TODO），`npm run build` 成功（36 modules），`git diff --check` 通过；固定种子 5 正常开局可走到新选项；灵力 0/2/3 边界和旧 pending 读档结算已验证；手动/自动模拟 API 的专属效果回退、真实结算、随机数一致与普通原创/静态匹配均已验证；都市世界卡运行时 JSON 与改动前完全一致。模拟 API 证据来自 mock，未调用真实 API。
- **未验证/遗留**：真实浏览器/手机人工试玩、真实游戏 API、真实玩家长局体验未验证；当前额度、重置时间与按量消耗未知。`docs/content-authoring/` 与 `docs/ARCHITECTURE.md` 未在本轮允许改动范围内同步，待整合人处理。API 守卫按专属记忆/最近行动精确识别，普通 API 仍可发放相同数值但不含专属标记；只有修仙世界接入了守卫，纯世界卡无此代码钩子。新选项按“追加”位于 `decline` 之后；如需改为“婉拒最后”，由复核决定。
- **下一步**：棉麻复核 `feature/event-composition` 的返修提交；复核前不合入 `main`、不推送 `main`、不发布版本或打标签。移动端时间线与日级时间仍在各自独立分支。

2026-12-18 · 产品 v0.5.1（未发布新版本） · 规划 v1.7 · 本次设计基线 `6f91631`

2026-12-18 · 产品 v0.5.1（未发布新版本） · 本轮基线 `bc0ad82`（main）· 独立分支 `feature/mobile-timeline-ui`（未合入 main）

## 2026-12-18 协作入口

棉麻（Codex）负责审查、规划、派工和整合复核，雪纺（DSH）负责复现、测试和实现。制作人决定玩法取舍与最终验收。

| 工作区 | 当前安排 |
| --- | --- |
| `src/ui/` 与 `src/ui-timeline.test.ts` | 先处理移动端历史回看，见下方验收步骤 |
| `src/core/` 与 `src/scenarios/` | 保持规则、存档和剧本不变。日级时间分支 `ce2d108` 待单独审查 |
| [总体规划](docs/DEVELOPMENT_PLAN.md) 与 [内容规划](docs/CONTENT_PLAN.md) | 以 [架构约束](docs/ARCHITECTURE.md) 为边界，本轮不扩展世界卡 |

棉麻在 `feature/mobile-timeline-ui` 的 `4cccfc6` 上复核了相对 main 的改动范围。基线 235 项测试通过，构建成功，分支差异空白检查通过。本次整理仅改 NEXT.md。订阅额度、重置时间和按量消耗均未知。

### 时间线跟随复核（2026-12-18）

雪纺在基线 40ec194 修改 src/ui/app.ts 和 src/ui-timeline.test.ts，棉麻复核。加载 45 条历史后，无未读且滚回底部时，下一回合恢复跟随。有未读时仍冻结，点击「返回最新」才恢复。jsdom 两项回归测试通过，全套 npm test 237 项通过，npm run build 和 git diff --check 通过。真机实点仍待下方验收，未合并或发布。

## 当前阶段摘要（2026-12-18 移动端时间线主导 UI）

执行人：DeepSeek Harness。先读[协作规范](AGENTS.md)。

- **目标**：依据真实移动端试玩反馈，从“当前事件/选项主导”改为“历史时间线与世界动态主导”，同时保留手动、看海、自由行动、AI 叙事增强、人物关系、结局与局外成长。
- **实现**：手动/看海统一为“状态栏 + 时间线 scroll feed + 时间线末端决策区 + 底部输入区”；历史默认展开、超过 5 条完整可读；手机端 20 条一批、可加载更早；回看历史时冻结渲染窗口并提供“返回最新（+N）”；当前事件在手机端默认收起为紧凑摘要（无历史时展开），桌面 `min-width: 900px` 为时间线/决策双栏；时间线按已有字段分区显示玩家经历、属性变化、人物动态、天下局势、隐藏事件，不生成或推测未产生的消息。
- **改动范围**：仅 `src/ui/app.ts`、`src/ui/style.css`、新增 `src/ui/timeline-view.ts` 与 UI 测试 `src/ui-timeline.test.ts`、`src/ui.test.ts`。`src/core`、`src/scenarios`、存档协议、世界卡结构、随机状态零改动；未新增依赖。
- **实现提交**：`291106cf03a98b4313291fa49a37e8345116c313`（`feat: make world timeline the primary mobile view`）。
- **验证结果**：`npm test` 235 项通过；`npm run build` 成功；`git diff --check` 通过；固定种子统计与改动前一致；Android 手机 Chrome 竖屏完成手动连续选择、展开当前事件、看海流转/暂停、回到手动抉择，960px iframe 预览确认双栏。真实手机截图见审查文件。
- **未验证/待验收**：20+ 条历史的手机实点“加载更早”、从已滚动开局页进入对局的滚动修复复测、真实桌面浏览器、手机软键盘、真实 AI API。手机端当前事件默认收起与桌面当前事件在右栏是需制作人验收的交互取舍。详见自审 §6。

## 审查文件索引

- [开发模型自审（2026-12-18 移动端时间线主导 UI）](docs/reviews/2026-12-18-mobile-timeline-ui.md)
  - 截图目录：`docs/reviews/assets/`（真实手机 Chrome 抓图，DSH 无障碍高亮框不是纯视觉截图）
- 审查基线：`bc0ad829379ba3a88592482e2df913b0116ea2f9`；待审查提交：`291106cf03a98b4313291fa49a37e8345116c313`。

## 下一步任务

1. **制作人真机验收**：在 Android Chrome 竖屏按 `docs/reviews/2026-12-18-mobile-timeline-ui.md` 的流程连续游玩，确认“历史主导 + 当前事件默认收起”的交互；重点检查制作人是否接受每次先点“展开”才能看到选项，以及桌面端是否需要在真实浏览器复核。
2. **合入决策**：未获制作人明确确认前不合入 `main`、不推送 `main`、不发布版本标签；若需调整，优先修移动端当前事件默认态/长局批量渲染，不扩展事件、世界协议或日级时间功能。
3. **后续开发前置**：`feature/unified-world-clock`（T1-A/B/C 日级时间持久化与周期调度）仍在独立分支等待审查，与本 UI 分支无依赖；任何合并需另行评估两条分支的日期展示衔接，不在本轮提前合并或改造。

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

1. **人工试玩验收**：main 推送已触发 Pages 自动更新，请在桌面与手机浏览器打开 https://nsrw221.github.io/simulation-game/ 实际体验本地模式连续 30+ 回合的事件多样性与「同道求助」触发情况。
2. **下一轮最值得解决的一项**：都市 `joined-product` 后续或西幻 `ruin-loot` 后续小样（二选一），沿用本轮动态权重与组合原型的验证路径；「外门风声」继续作为信息传播机制的验证样本暂缓。
3. **保留现有前置验收**：完成都市小样的读档、看海、提前结局与真实浏览器试玩；C0 人工验收仍待确认。按前置条件推进 C1 事件规范和 C2 链设计。
4. **后续边界**：H1-lite 不替代完整 H1 默认叙事质量对照；H2（现有 NPC 有限自主行动与可追踪后续）另行评估。H0/H2 只有证明现有 flags、requirements、时间与 NPC 机制无法表达时，才记录最小引擎依赖，不自动开启新的长期开发线。
5. **资料包同步维护**：后续任何世界定义、事件/人物/flag、引擎协议或字段能力变化，都必须同步更新 `docs/content-authoring/`；若暂不能同步，先标注差异和最后核对 commit。
6. **不提前建设机制**：`local`/`api` 双驱动、存档和世界卡协议保持不变，直至另行批准；不启动后端、插件、多人模式或其他远期功能；真实 API 文风/速度/Token 留待人工试玩验证。
