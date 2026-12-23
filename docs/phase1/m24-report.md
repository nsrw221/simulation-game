# M2.4 返修后复验与平衡冻结报告（tei8x7）

## 1. 任务、基准、目标与当前状态

- 任务：room/tbd9q `tei8x7`（返修后复验与冻结）。任务原指派茉莉，茉莉完成 `tbo79w` 后制作人指令荔枝接管 `tei8x7` 复验与交接。
- 仓库：`nsrw221/simulation-game`；工作树：`/root/workspace/simulation-m24-control`；分支：`phase1/m24-control`。
- 集成基线：`eaf7024fd895ecc21839c50b4a0ca132f134bded`；首轮隔离候选基准：`55fe20c`（含 `bea4d99` 合并 `0f29935` 与 `3b7e9a5`、`7cb6152`）。
- 并入的返修提交（均经 `git merge-base --is-ancestor` 核对）：
  - `tb0j81` 事件结算与回访返修 `61afdabdedf8cbad9bb1f889dc93661c090a61e3`（经 `2191672` 祖先链并入）；
  - `tbo79w` 离职与路线节奏返修 `3ca47e6` 与固定种子夹具 `2191672e2403422b5c8da31187edde3938b4b598`（分支 `phase1/m24-balance`，`2191672` 已含薄荷 `tydf3p` `7459518` 内容；核对 `src/phase1-urban.test.ts` 与 `7459518` 零差异，未重复摘 `7459518`）；
  - `t8sq3c` 策略可见性与归因返修 `552a0cee5bf0b6e8c11bf7e791ad88801cc0ec3e`。
- 本地合并链（未推送）：`55fe20c` → `3fe62c6`（merge `2191672`，无冲突）→ `b4c9f85`（merge `552a0ce`，无冲突）→ **`0287548694c414628faa793505a1319cfbd2f0fa`（复验修复与快照更新，本轮验收代码/构建基准 SHA）**。文档与交接提交在其后一个本地 commit，交付消息回读最终 HEAD。
- 边界：**未推送、未合入 `phase1/integration` 或 `main`、未新建/移动标签或 Release、未进 M3**。核对 `main` = `112793559396f6e9f7827da42c7ffbd231cddb3b` 未动，`phase1/integration` = `eaf7024` 未动，`v0.11.0-phase1.m2.2` 标签仍指向 `9545947`，M0 脚本与 `m0-baseline.json` 与 `eaf7024` 零差异。
- 另一平行分支说明：荔枝此前在 `/root/workspace/simulation-m24-events` 的本地草稿提交 `81e6038` **未并入**本候选，保留在原工作树作历史记录，不属本轮复验对象；本轮唯一候选为 `phase1/m24-control` 上述提交链。
- 结论：**工程验收与核心硬指标全部通过，M2.4 平衡参数按实测做隔离冻结（仅记录参数与观察区间，非发布、非 M3 授权）；仍存在 4 项玩法层面已知遗留风险，随冻结一并列出，是否放行 M3/集成由制作人与下一任总指挥决定。**

## 2. 变更文件及位置（相对首轮候选 `55fe20c` + 本次合并）

- 并入各返修批次：`src/scenarios/urban-events-v2.ts`、`src/scenarios/urban-life-v1.ts`、`src/scenarios/urban-competition.ts`、`src/scenarios/urban-causes.ts`、`src/ui/` 无额外 UI 规则改动（仅本次 `app.ts` 映射与回访区），`scripts/phase1-{strategies,observe,compare}.mjs`（`t8sq3c` 版本）、`docs/phase1/{m24-events,m24-method}.md`、`src/phase1-{events,urban,observe,balance}.test.ts`。
- 本次 `tei8x7` 复验直接修改（本地提交 `0287548`，共 6 文件，+160/-18 行）：
  1. `src/scenarios/urban-events-v2.ts`（`urbanV2EventResolve` 互斥分支）：首轮 `tioa7k` 反例「第 4 回合选 `g01-x` 退出后，下一回合选 `g02-a` 仍生成 `mutex-g02-closes-g01`」在并入 `tb0j81` 后**仍复现**（`tb0j81` 只给过窗分支加了伙伴 `offered` 判断，选择互斥分支漏加）。本次将 `appendCauseRecord` 移入 `partnerOpp.status === 'offered'` 分支内，伙伴已被 `x` 关闭时不再写 `before: 'offered'` 的假关闭因果；`closedFlag` 旗标同步逻辑不变。
  2. `src/phase1-events.test.ts`：新增测试 `[tei8x7复验] 伙伴已由 x 退出关闭后,选对方 A/B 不改其状态也不写假关闭因果`（含仍 `offered` 时写真实关闭因果的对照与真实前值断言），先红后绿。
  3. `src/ui/app.ts`（`LIFE_BLOCKED_REASON_LABELS`、`LIFE_COMMITMENT_LABELS`、`LIFE_GOAL_REASON_LABELS`、`renderLifePanel`）：
     - 核验发现此前 `duty-1`/`indie-step-*` 等文案被误写进阻塞原因表，`LIFE_COMMITMENT_LABELS` 与 `summary` 未收录，导致面板显示 `duty-1（未识别承诺）`；`evp-g09-a-t6` 回访调度标记直接显示为 `evp-g09-a-t6（未识别承诺）`；`goal.reason='independent'` 显示 `independent（未识别原因）`；`blocked='follow-up-capacity-full'` 显示英文代码。
     - 修复：把上述城市承诺补入 `LIFE_COMMITMENT_LABELS`（保留未知承诺 `lifeCodeFallback` 回退不变，以满足 `phase1-ui.test.ts` 对 `repay-loan（未识别承诺）` 的既有断言）；`LIFE_GOAL_REASON_LABELS` 增 `independent: '转向独立发展'`；`LIFE_BLOCKED_REASON_LABELS` 增 `follow-up-capacity-full: '待回访事项已满（4 项），请先完成现有回访'`。
     - `renderLifePanel` 承诺行过滤内部 `evp-` 调度标记；并在 `renderLifePanel` 内新增 `data-life-feedback`「近期回访」区，取注入 `lifeRules.summary` 中 `回访反馈:`/`后续回访:` 行经 `localizeLifeSummaryLine` 渲染——补齐 `tb0j81` 交接注明的「UI 侧接口渲染挂接待合并」缺口（此前 `summary` 仅在结局卡渲染，游玩中看不到回访反馈）。
  4. `src/scenarios/urban-life-v1.ts`（`summary` 的 `commitments` 映射）：补齐 `duty-*`/`indie-*`/`indie-ready`/`settled`/`independent` 中文标签，过滤 `evp-` 标记，避免 summary 出现笼统「其他承诺」。
  5. `src/phase1-ui.test.ts`：新增测试 `[tei8x7复验] UI 事件承诺与回访映射:中文成本/互斥/窗口/回访可见,内部 evp 标记不外泄`（先红后绿，红测实拍到 `承诺 duty-1（未识别承诺）、evp-g09-a-t6（未识别承诺）` 泄露原文）。
  6. `src/phase1-observe.test.ts`（`路线完成分布与退场直接归因` 测试）：按茉莉交接指示核对旧单点快照。保留所有分母、未完成归因、负债封顶与直方图严格 `deepEqual` 断言，将旧单点期望值更新为新实测精确值（career `{13:2, 18:1}`、stable median 14 `{11:1, 14:2}`、independent `{15:2, 16:1}`），并将 `random-seas` 小样（种子 1–3、20 回合内 3 局全部 `not-ended`、无早退）断言更新为精确 `categoryCounts`（`voluntary-resignation: 0`）及 `conservativeShortfall: false`（不再硬编码旧「必然提前退场」预期）。未降低任何断言强度。

## 3. 测试、类型、构建与双口径双跑

以下命令均在 `/root/workspace/simulation-m24-control`、最终代码 SHA `0287548` 上执行：

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npm test` | 0 | **593/593 通过**，0 失败 / 0 取消 / 0 跳过 / 0 TODO（日志 `/tmp/tei8/test-final.log`） |
| `./node_modules/.bin/tsc --noEmit` | 0 | 无类型错误 |
| `npm run build` | 0 | 成功；主包 `dist-web/assets/index-B9wq7uFt.js` **713.50 kB**（gzip 276.51 kB），CSS 25.35 kB；仅既有 >500 kB 体积警告 |
| `git diff --check` / 暂存检查 | 0 | 无空白错误 |
| `node scripts/phase1-baseline.mjs` 对照 `docs/phase1/m0-baseline.json` | 0 | **逐字节 `cmp=0` 一致**：原 M0 旧规则 800 局完全未变 |
| `node scripts/phase1-compare.mjs` 两次 | 均 0 | `cmp` 退出 0，逐字节一致；两次 SHA-256 均为 `a6d167c532175f80224df5f6ead1566a9c26044d56c77024929319d63f770283` |
| `node scripts/phase1-observe.mjs` 两次 | 均 0 | `cmp` 退出 0，逐字节一致；两次 SHA-256 均为 `20590eb826c4df073e802a8d35007e4481b9ad2b31c7cf99a6508b2c5d6b6b8c` |

双跑临时产物存于 `/tmp/tei8/{compare1,compare2,observe1,observe2}.json`（本机临时目录）。模拟脚本为 `t8sq3c` 版本，未改其策略逻辑、自动池或统计口径；模拟零网络请求、零付费 API。

## 4. 50 回合四策略对照（每策略 200 局，种子 1–200）

`m0Comparison.baseline.commit` = `112793559396f6e9f7827da42c7ffbd231cddb3b`。新规则下四策略分布（`outcomeCounts` 为 M0 四类口径，`route-achieved` 细分见括号）：

| 策略 | M0 原基线结果与平均回合 | 本轮新规则（50 回合）结果与平均回合 | 非路线早退率 | 休息/100 回合 |
| --- | --- | --- | ---: | ---: |
| random-seas | 200 进行中，50 | 四类：target-achieved 4 / normal-exit 32 / still-playing 164 / unexpected-death 0（细分：career 4、stable 1、independent 8、离职/其他非路线早退 23），44.045 回合 | **11.5%**（23/200，`shortfall=false`） | 7.9124 |
| active-promotion | 200 陨落，41.015 | 200 事业达成，14.65 回合 | 0% | 9.0785 |
| conservative | 200 进行中，50 | 200 安稳达成，12.995 回合 | 0% | 12.8126 |
| risk-seeking | 200 陨落，39.665 | 200 仍进行中，50 回合 | 0% | 20 |

50 回合 `random-seas` 直接归因：`route-achieved 13`、`voluntary-resignation 22`、`unemployment 1`、`unexpected-death 0`、`not-ended 164`，`conservativeShortfall = false`。相比首轮（196 离开写字楼、非路线早退 99%），随机早退已大幅消除。

## 5. 100 回合九策略结果（每策略 200 局，共 1,800 局、107,480 回合）

合计路线达成：`career-achieved` 422、`stable-achieved` 201、`independent-achieved` 223；其余 `normal-exit` 24、`still-playing` 930、`unexpected-death` **0**。

| 策略 | 路线达成与评级（债务分列） | 平均回合 | 非路线早退率 | 过劳局 / 强休局 | 休息/100回合 | 完成回合分布与中位数 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| random-seas | career 22（全 B）、stable 1、independent 23；离职 23、失业 1、进行中 130 | 79.77 | **12.0%** | 152 / 152 | 10.5303 | career 达成 22 局 median 62、16 个回合档（42–97） |
| career | 200 career S（debtFree 200 / debtCapped 0） | 14.65 | 0% | 0 / 0 | 9.0785 | **{13:134, 18:66}**，median 13 |
| stable | 200 stable S（debtFree 200） | 12.995 | 0% | 0 / 0 | 12.8126（>10，但验收 ≤10 仅约束 balanced） | **{11:67, 14:133}**，median 14 |
| independent | 200 independent B（debtCapped 200 / debtFree 0） | 15.335 | 0% | 0 / 0 | 8.7056 | **{15:133, 16:67}**，median 15 |
| fixed-first | 0 达成，200 进行中 | 100 | 0% | 200 / 200 | 4.94 | — |
| fixed-last | 0 达成，200 进行中 | 100 | 0% | 200 / 200 | 7 | — |
| immediate-gain | 0 达成，200 进行中 | 100 | 0% | 200 / 200 | 23 | — |
| energy-first | 0 达成，200 进行中 | 100 | 0% | 0 / 0 | 22 | — |
| balanced | 200 career S（debtFree 200） | 14.65 | 0% | 0 / 0 | **9.0785（≤10 ✓）** | **{13:134, 18:66}**，median 13 |

核心指标核对：
- `career` 100 回合合伙人达成率 **1.000 ≥ 0.80**（`targetShortfalls.career.shortfall = false`）；不再是 200 局全 13 单点（33% 种子首轮评审失败后在第 18 回合补救达成）。
- 竞逐不再全胜：`career`/`balanced` 保留竞逐记录合计 **`player` 600 / `other-actor` 66**（共 666 条，约 9.9% 失败，均有公开原因并补救成功；基线首轮为 600 全胜）。
- `random-seas` 非路线早退 **12.0% < 20%**（`conservativeShortfall = false`；首轮 99.5% 失败已解决）；意外死亡 0。
- `balanced` 每百回合休息 **9.0785 ≤ 10**；固定首位、末位、即时收益对 `balanced` 各 **0 胜 / 200 负 / 0 平**，`dominatesBalanced` 均为 `false`。
- 第 19 回合互斥：`balanced`/`career` 有 **133/200（66.5%）** 局的可见待选里出现 `ev-g07-*`/`ev-g08-*` 互斥选项（由 `3ca47e6` 新增的 `earlyFinance`：带队后点 `life-steady-work` 且现金 ≥60 时提前开启 `g07`/`g08` 窗口）；但 **0/200 局活到第 19 回合原触发窗口**（全部在第 13 或 18 回合结束）。即「第四对互斥完全遇不到」已部分解决（66.5% 提前遇到），但「活到第 19 回合原窗口」未实现。

## 6. 边界反例、因果、容量与兼容复验

茉莉首轮 `/tmp/tio24/edge.mjs` 全部复跑（退出 0），逐项实测结果：
- `evp-g99-a-t1`（未知回访标记）：`afterTurn` **不再抛异常**，现金不变（0），写入 `orphan-followup-dropped` 清理记录。
- `evp-g09-a-t1`（缺选择根因标记）：现金不变（0，**无根不发 90**），写入 `orphan-followup-g09` 记录。
- 第 30 回合晚入场推进：`late windows` = **1**，进一步核对唯一开启项为 `opp-ev-g12`（自身触发回合就是第 30 回合），**不再补开 12 个过期窗口**。
- `status='ended'` 后调用 `afterTurn`：新窗口 **0**。
- 第 4 回合选 `g01-x`、下一回合选 `g02-a`：本次修复后 `causes` 为 `window-open-g01, window-open-g02, ev-g01-x-chosen, ev-g01-followup-x, ev-g02-a-chosen`，**不再产生 `mutex-g02-closes-g01`**（`g01-x` 自身拒绝有延迟代价 `followup-x` 属设计内后果，非假关闭）；伙伴仍 `offered` 的正常互斥分支仍写唯一一条 `mutex-g02-closes-g01` 且 `before: 'offered' → after: 'declined'` 真实前值。
- `phase1-events.test.ts` 全部通过（含 `tb0j81` 的 16 机会/16 承诺/128 因果满载可存读、回访根因保护、回访原子、金额与文案一致（g07 定存 150 回 165、g08 借 120 回 138、g03 回精力不加钱））。
- `tbo79w` 只读独审（荔枝对 `3ca47e6`/`2191672` 在 `simulation-m24-balance/dist` 上跑只读探针，未改对方工作树）：**通过**。
  - 离职可撤回：离职按钮按处境走 `主动离职 →（核对离职合同，仅有义务时）→ 办理离职交接 → 确认离职`；在 `confirm` 阶段改点 `socialize` 后 `resignation-notice`/`handover-complete` 标记清空、回到 `主动离职` 且不离场；改点故事选项同样撤回；中途 `session` 重载读档 `deepEqual` 完全一致，重载后继续点确认可正常结束；确认离职/直接离职均保留未清债务（`debt=800` 不离场免债）。
  - 报价与实收一致：`project-work` 30 次、`steady-work` 5 次跨种子抽样 `offer.risks` 文案收入与真实现金增量 **0 不一致**；首单项目活固定 400，旧测试精确现金断言全部保持。
  - 市场竞争：`urbanMarket` 由 `(seed + floor(turn/6)) % 3` 决定（收缩/平稳/旺季），种子 1–200 第 0 回合分布为 收缩 66 / 平稳 67 / 旺季 67；收缩且林岚 `peerProgress>=25` 且未结束时，评审对手基准 `max(95 + floor(peerProgress/5), peerProgress)` 使裸准备首轮可败、补人脉后下一窗口可胜；不消耗 RNG、不读 `autoPlay`。
  - 旧待选与 v1：`contract=1`（强制对应 `catalog=urban-v1`，由 `life-contract.ts` 配对校验保证）离职仍为原 `主动离职` 直接可用、收入逻辑原样；固定种子夹具 `2191672`（种子 268，第 12 回合 `reviewTurn`）在全测中通过且比原断言更严（保留全部原断言，新增真实 `accept-review` 与回合断言，消除 `Date.now()` 抖动）。
  - 非阻塞备注：①`urbanMarket` 对人为构造的负数 `state.seed` 未做非负取模归一（正常 `createGame` 种子非负，不影响当前存档）；②强制休整 `life-rest` 不在 `afterTurn` 清除离职意向的排除列表内，即被迫休整后离职意向保留（玩家主动改选其他行动或故事选项均会撤回），语义可解释，记录备查。
- `t8sq3c` 可见性白名单、退场归因与 `GameSession` 固定种子交叉验证、fastClone/缓存等价测试均包含在 593/593 内通过。

## 7. Chromium 双宽试玩与 UI 事件承诺 / 回访映射实测

环境：Chromium（`chromium-1259` arm64，headless，Playwright 驱动），静态服务 `dist-web`（本轮最终 `npm run build` 产物，入口 bundle `index-B9wq7uFt.js`），本地 `127.0.0.1` 端口测试结束即关闭；零外网、零真实 API 调用。

- **三路线 × 两宽度（390×844、1280×800）全部通过**（脚本与结果 JSON：`/tmp/tei8/browser-verify.mjs`、`/tmp/tei8/browser-results.json`）：

| 宽度 | 路线 | 完成回合 | 结局 | 评级 | 终局现金 / 债务 | 途中与终局刷新一致 / 无横溢 / 无页面错误 |
| --- | --- | ---: | --- | --- | --- | --- |
| 390 | career | 13 | 【合伙人之路】 | S | 0 / 0 | 全部通过 |
| 1280 | career | 18 | 【合伙人之路】 | S | 0 / 0 | 全部通过 |
| 390 | stable | 18 | 【安稳人生】 | S | 410 / 0 | 全部通过 |
| 1280 | stable | 18 | 【安稳人生】 | S | 410 / 0 | 全部通过 |
| 390 | independent | 49 | 【独立之路】 | S | 135 / 0 | 全部通过（无 `laid-off`） |
| 1280 | independent | 50 | 【独立之路】 | S | 155 / 0 | 全部通过（无 `laid-off`） |

  - 每条路径均在第 4/8/13/19 回合（若尚在场）及结局页执行 `page.reload()` 并 `assert.deepEqual` 存档（含 `pending`）一致；`scrollWidth <= innerWidth`（实测 `[390,390]`/`[1280,1280]`）；面板 `innerText` 全程不含 `evp-`、`未识别承诺`、`未识别物品`；所有 6 条路径 `[data-life-offers]` 均实测看到 `互斥` 文案与含 `费用`/`后续` 的承诺详情；终局 `.life-evaluations` 存在。浏览器独立路径自筹现金（不预支）走到**无债 S**，证明模拟中全 B 是固定策略选择预支所致，非规则堵死无债 S。

- **UI 事件承诺与回访映射浏览器实测**（390 与 1280 双宽均通过）：
  - 事件承诺：使用引擎真实 `urbanLifeRules`/`LocalDriver` 生成的窗口状态（`g01/g02` 互斥对开放），按钮详情区可见 `互斥`、`窗口剩余`、`后续` 与 `费用` 文案；离职按钮多步中文文案正确。
  - 内部标记隔离：向真实存档写入含 `evp-g09-a-tN` 回访标记与 `duty-1` 的状态并刷新浏览器，`[data-life-panel]` **不含 `evp-`、不含 `未识别承诺`**。
  - 回访反馈可见：推进至 `g09-a` 回访结算（`ev-g09-followup` 写入一次）后刷新浏览器，游玩面板内新挂接的 `[data-life-feedback]` 直接可见中文实际变化：`近期回访 / 回访反馈:后续回访:现金 +90`，不含 `evp-`/`cause-ev`（无需等到结局才能看到回访反馈）。
  - 手动离职多步与改选撤回在真实按钮点击下走通：首步按钮 `主动离职` → 点击后变为 `办理离职交接` → 改点 `经营人脉` 后回到 `主动离职`（改选撤回生效）→ 连续确认至终局 `【离开写字楼】你带着自己的积蓄和经验离开公司…`，全程无 `pageerror`。

- 未验证边界：未做真机、触屏真机手感、制作人主观试玩、真实付费模型 API 或全部 12 组事件的浏览器穷举点击（12 组事件数值与文案一致性已由自动化测试覆盖）。

## 8. M2.4 平衡冻结内容与遗留风险（仅隔离冻结，非发布）

**冻结对象**：`phase1/m24-control` 本地代码 SHA `0287548694c414628faa793505a1319cfbd2f0fa`（及随后的文档/交接提交 SHA）。本次仅冻结当前实现作为 M2.4 阶段候选基准，**不冻结「理想局长已达成」结论，不授权推送、合入 `integration`/`main`、发布标签或进入 M3**。

冻结记录的核心成本、恢复、竞争与窗口参数（与代码一致）：
- 门槛/成本：专业申请 50、评审通过参考 60（收缩期竞逐按对手基准裁决）、带队 55、合伙专业 60 / 人脉 45；工具价 200；`prepare-skill` 精力 -6（专业 +4、写 `proven-skill`）、`socialize` 精力 -4（人脉 +4）、`project-work` 精力 -8、`maintain-health` 精力 +8 现金 -50、`steady-work` 精力 -2、`URBAN_RETURN_CAP` 500、`URBAN_REVIEW_COOLDOWN` 2。
- 收入与市场：市场周期 6 回合一档，`urbanMarket = (seed + floor(turn/6)) % 3 → [收缩, 平稳, 旺季]`；`projectIncome` 首单 400，续单 `{收缩:120, 平稳:240, 旺季:400}` + `tool-ready` 加成 100，封顶 400；`dutyIncome` `{收缩:50, 平稳:65, 旺季:80}`，`duty-3` 且周主管好感 ≥60 津贴 +10。
- 竞争评分与对手基准：`organization = realmIndex*20 + proven-skill 10 + promoted 20 + lead 20 + partner 20`；`resources = min(10, max(0, floor((spirit-35)/2))) + min(30, max(0, floor(mentorAffinity/2))) + (project-sponsor ? 5 : 0)`；`total = skill + organization + resources`；`peerScore = max(clientBase, peerProgress) + (partner 80 / lead 40 / review 0) + (peer.outcome==='achieved' ? 1 : 0)`，其中 `clientBase` 仅 `stage='review'` 且市场收缩且 `peerProgress≥25` 且对手未结束归宿时取 `95 + floor(peerProgress/5)`。
- 机会与窗口：资格等待 ≤3 可行动回合，`opp-review`/`opp-lead`/`opp-partner` `windowTurns=2`（评审申请后下一可行动回合可评，`tb0j81`/`2191672` 窗口保护），`opp-independent` `windowTurns=2`；12 组事件窗口 `windowTurns=3`、触发回合 2/4/8/13/17/19/24/30（组定义见 `m24-events.md`），同时开启上限 4、每回合最多 1 个开启单元；新增 `earlyFinance` 提前窗口条件（`lead` 旗标 + 最近行动 `life-steady-work` + 现金 ≥60 且未到第 19 回合）。
- 离职与延迟容量：多步离职 `resignationStep`（`notice → review（有债务/独家/留任义务时）→ handover → confirm`；首回合 `turn===0`、`opp-partner` 开放、刚完成 `life-project-return` 且债务为 0 时可直接离开；`departureFlags = resignation-notice, contract-reviewed, handover-complete`）；并发回访延迟槽上限 4、因果上限 128、机会上限 16、竞争记录上限 16（既有保护规则不变）。

按实测冻结的 **100 回合三路线观察完成区间**（种子 1–200、每策略 200 局，仅作当前实现的观察基线，**不等同于制作人认可的终局理想局长**）：
- `career`（事业）：**13–18 回合**（median 13；分布 `{13:134, 18:66}`），达成率 100%，S，全部无债。
- `stable`（安稳）：**11–14 回合**（median 14；分布 `{11:67, 14:133}`），达成率 100%，S，全部无债。
- `independent`（独立）：**15–16 回合**（median 15；分布 `{15:133, 16:67}`），达成率 100%，B（全部预支负债封顶）。

**冻结附带的已知风险 / 未达标观察（不粉饰、需下一对话或制作人明确决策）**：
1. **跨种子完成回合变异仍偏窄、`balanced` 仍全走事业**：三条主动策略各自达成率均为 100%，但每条路线的 200 局完成回合仍只落在 2 个离散值上（career 13/18、stable 11/14、independent 15/16），完成区间仅 11–16 回合（远低于验收文档中仅为待验证假设的 60–90 回合假设）；`balanced` 200/200 仍全选 `career`（安稳/独立 0），且 0/200 活到第 19 回合原触发窗口，第四对互斥只在 66.5% 局中通过 `earlyFinance` 提前出现。`tbo79w` 列出的「均衡面对第 19 回合互斥」只能算「提前窗口部分缓解」，未在原第 19 回合窗口实现。
2. **模拟独立路线全部负债封顶 B**：`independent` 200 局全部预支 800 未清偿即独立 → 100% 封顶 B（`debtFreeSuccessRuns=0`）；虽然浏览器自筹路径可无债 S（49/50 回合），但固定启发式下独立路线评价未展现无债 S 分布。
3. **随机看海长局质量单一化风险**：`random-seas` 非路线早退已降到 12%（达标），但仍有 **130/200（65%）** 在第 100 回合仍未完成任何路线（`still-playing`），且 **152/200（76%）** 进入过劳、152/200 触发强制休整（休息/100 回合 10.53）——「不再早死离职，但大量过劳或长期悬而未决」是下一轮必须继续处理的玩法问题。
4. **竞逐失败集中在首轮收缩期评审**：`career` 竞逐失败 66 次全部发生在首轮，补救后 100% 成功（后续带队/合伙竞逐全过），失败的阶段多样性有限。

**未获批准 / 未执行事项**：未推送、未合入 `integration` 或 `main`、未打标签或 Release、未进 M3、未调真实付费 API、未做真机与制作人试玩验收。进入上述任一步均需制作人明确指令。

## 9. 回滚建议与恢复点

- 本轮全部为 `phase1/m24-control` 本地提交，未推送、未触碰共享分支，回滚无外部影响：
  - 撤销本次复验修复与快照提交：`git revert 0287548694c414628faa793505a1319cfbd2f0fa`（保留两个 merge）。
  - 完整回到首轮隔离候选：回到 `55fe20c`（或继续在原分支新建 revert 提交，勿强推/改写历史）。
  - 回到线上未变的 Phase 1 集成分支：`phase1/integration` 仍是 `eaf7024fd895ecc21839c50b4a0ca132f134bded`；`main` 仍是 `112793559396f6e9f7827da42c7ffbd231cddb3b`。
- 荔枝此前的平行草稿 `81e6038` 仍在 `/root/workspace/simulation-m24-events`（分支 `phase1/m24-events`）本地未推送，不属本候选，可保留备查或经确认后清理，切勿误合入本候选。

---

## 附录：M2.4 第一轮合并验收与退修原始记录（tioa7k，当时未通过，保留备查）

## 1. 范围与结论

房间 tbd9q，任务 tioa7k，基线 eaf7024，候选 phase1/m24-control @ bea4d993ed9d76187474fe15adf228d8d68760b1。整合人茉莉，事件作者荔枝，模拟作者薄荷。已合并到隔离工作树，未放行到 integration、M3 或正式版。风险高，暂不冻结回合区间、成本、恢复和机会窗口。

- 7cb6152 登记[对照边界](m24-gates.md)。3b7e9a5 增加 urban-events-v2、urban-causes、urban-life-v1 事件接线、phase1-events.test 与[事件表](m24-events.md)。
- 0f29935 增加 scripts/phase1-{compare,observe,strategies}.mjs、phase1-observe.test 与[模拟方法](m24-method.md)。原 M0 数据、脚本和方法与基线一致。
- 判据见[验收标准](../PHASE1_ACCEPTANCE.md)。本轮结果仅适用于上述候选。模拟视图尚需收紧，不能将下列数字视作玩法通过。

## 2. 50 回合配对对照

每行 200 局，种子 1–200，新版共 17,081 回合。原 M0 输出已逐字节复现。新规则按策略意图适配主动入口，差异包含决策入口改变。

| 策略 | M0 结果及平均回合 | 候选结果及平均回合 |
| --- | --- | --- |
| random-seas | 200 进行中，50 | 196 离开写字楼，4 进行中，12.405 |
| active-promotion | 200 陨落，41.015 | 200 合伙，13 |
| conservative | 200 进行中，50 | 200 安稳，10 |
| risk-seeking | 200 陨落，39.665 | 200 进行中，50 |

## 3. 100 回合九策略

每行 200 局，共 1,800 局、92,710 回合。完成路线的策略另从 runSimulationSet 逐局汇总直方图，四行均只有一个完成回合值，表中同时是其中位数。主动休息和强休列为总次数，恢复为两者累计精力。

| 策略 | 结局与平均回合 | 过劳局 | 主动休息 | 强休 | 恢复 |
| --- | --- | ---: | ---: | ---: | ---: |
| random-seas | 199 离开写字楼，1 合伙，12.55 | 8 | 124 | 12 | 1220 |
| career | 200 事业 S，13 | 0 | 200 | 0 | 1600 |
| stable | 200 安稳 S，10 | 0 | 200 | 0 | 1600 |
| independent | 200 独立 B，15 | 0 | 400 | 0 | 3200 |
| fixed-first | 200 进行中，100 | 200 | 0 | 988 | 18772 |
| fixed-last | 200 进行中，100 | 200 | 0 | 1200 | 22800 |
| immediate-gain | 200 进行中，100 | 200 | 0 | 4600 | 87400 |
| energy-first | 200 进行中，100 | 0 | 4400 | 0 | 35200 |
| balanced | 200 事业 S，13 | 0 | 200 | 0 | 1600 |

事业达成 100%，均衡每百回合休息 7.6923 次。固定首位、末位和即时收益对均衡各 0 胜 200 负。事业 600 次竞争无一失败，三条主动策略在第 19 回合第四对机会之前均已结束。同一策略缺少跨种子变异，不能据此把 10–15 回合当作理想区间。

**看海退场阻塞**。脚本将 199 局归入正常离开，意外死亡为零。另以真实 GameSession.start('local', true, ...) 配置月推进、故事和人生规则，逐个设置 seed 和 rngState 为 1–200，调用 stepAuto 至终局或 100 回合，第 5 回合仍在场则从内存档恢复并核对 life。共 2,510 回合，199 次最后动作均为 life-resign，种子 5 首回合即离职，种子 67 第 64 回合合伙。按随机触发非路线提前退出计算为 99.5%，目标低于 20%。不能仅凭死亡数判通过。

## 4. 工程、浏览器与奖励

npm test 577/577，无失败、取消、跳过或 TODO。npm run build、tsc、git diff --check eaf7024 HEAD 均退出 0。主包 709.68 kB，保留体积警告。模拟 API 与本地固定种子 3，在故事开关两种状态下三路线逐回合刷新一致，网络调用 0。

Chromium 390×844 和 1280×800 两档各跑事业、安稳、独立。分别在 13、13、35 回合完成，均为 S，页面无横向溢出和脚本错误。途中第 4、8、13、19 回合（如尚在场）与结局刷新核对存档，评审路径第 4 回合可见集训。独立脚本种子 1 预支后欠款 800，15 回合完成度 100% 但奖励档 B；浏览器通过履职筹资，无债可得 S。未做真机、真实付费 API、制作人体验或全部事件的浏览器穷举。

在候选提交编译后，分别执行下列命令。四次脚本和两次显式文件名比较均退出 0。临时结果位于本机 /tmp/tio24，按需复跑即可。

```sh
for n in 1 2; do
  node scripts/phase1-compare.mjs > "/tmp/compare$n.json"
  node scripts/phase1-observe.mjs > "/tmp/observe$n.json"
done
cmp /tmp/compare1.json /tmp/compare2.json
cmp /tmp/observe1.json /tmp/observe2.json
```

50 回合输出 SHA-256 为 `527fad82ee29dc7c51f8f02e97221647ed6b1cee2935e2369ef242fb451dc052`，100 回合为 `3c9728e03901a6f1837e3732ee340e7e0324e50beb2e8f9cf42d7133e3997c1a`。

## 5. 因果、兼容与退回证据

事件表列 12 组，9 组含延迟，4 对同窗互斥。已有常规测试覆盖拒绝、过窗和刷新。下列定向反例说明数量达标仍有结算缺陷。可用都市契约二 seed 11，直接构造副本调用 urbanLifeRules.afterTurn 复现异常状态。

- 第 1 回合放入可解码承诺 evp-g99-a-t1，读取不存在的 options 抛异常。evp-g09-a-t1 缺少选择根因仍到账 90。第 30 回合首次推进补开 12 窗，第 4 回合已终局仍开 3 窗。
- 第 4 回合拒绝 g01，下一回合选择 g02-a，仍生成 mutex-g02-closes-g01。g07 定存扣 150、g08 借出 120，回访均只返 40，和本息表述不符。
- 三名 NPC 在随机观察中有多个归宿，主管 141 局尚未完成计划。策略视图复制全部承诺与机会，可能包含未公开的回访标记。未证明策略实际使用这些字段，需收紧输入后重跑。
- v1 指纹、既有存读和奖励防重用例随全测通过。新版异常标记、迟入旧局、满容量和终局回访仍需独立复验。

## 6. 交接与回滚

荔枝 tb0j81 修结算和反馈，随后 tbo79w 处理离职与路线节奏；薄荷 t8sq3c 修可见性、归因和分布。茉莉保留唯一整合权，tei8x7 在三份修订完成后按同一口径重跑。保留原始分母、按钮顺序和主备保护。回滚可直接继续使用未变的 eaf7024，不移动标签或回写旧档。
