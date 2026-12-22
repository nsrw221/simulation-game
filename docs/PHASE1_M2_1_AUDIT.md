# Phase 1 M2.1 现状审计

日期:2026-12-23。执行:Kimi(阶段负责人)。基线:`phase1/integration` `8adaea6`(文档),工程基线 `b4992b2`。范围:仅审计,不改源码。代码事实以 `src/core/{life-runtime,life-contract,types,save}.ts`、`src/scenarios/urban-life-v1.ts`、`src/ui/app.ts` 与 phase1 测试为准。

## 一、新旧要求冲突清单

| # | 新要求(r35) | 现状 | 裁决 |
|---|---|---|---|
| C1 | 机会有时效窗口,保底只给 offered,最迟 3 个可行动回合出现;申请后下一可行动回合才可评审 | `withLifeOffers` 每回合无条件追加全部 check 通过的命令,申请后下一可行动回合才可评审 | M2.2 引入 LifeOpportunity 生命周期 |
| C2 | 竞争有参与者与评价依据,失败须说明原因并给补救 | 评审确定性通过(专业≥60),无竞争者 | M2.3 引入竞争裁决 |
| C3 | 不得把机会/竞争状态堆入 LifeGoalStatus | pursuing/cooldown 复用 LifeGoal,`reason:'review-pending'` 表机会态 | M2.2 迁移到 opportunity.status |
| C4 | 留任≠安稳路线闭环,主动离职(laid-off)≠独立路线闭环 | 留任/离职只是承诺互斥与退场标记 | M2.2 建三路线结构化承诺与评价 |
| C5 | summary 不作评分来源 | 现状已符合(summary 只展示) | 保持 |
| C6 | 30–50 回合历史预期→60–90 待验证,理想区间 M2.4 冻结 | 当前 13 回合可速通 | 见根因分析,M2.2/2.4 修 |
| C7 | 事业路线在 100 回合观察窗完成率应 ≥80%;60–90 仅为待验证假设 | 当前无竞逐;但已有失败代价(评审未过扣精力 4、暂缓 2 回合) | M2.3 |
| C8 | 人生结局读取结构化结果 | 结局由引擎 hiddenBranches 与通用寿终(urban.ts lifespan)触发,正常结局路径齐全 | M2.2 增路线评价接口,结局读取结构化结果 |
| C9 | v6 容器与 life.contract 分开管理 | 已实现分离 | 保持,新增走 contract=2(见七) |
| C10 | contract=2 与目录版本配对 | phase1-contract.test.ts:353/378 已把 (2,urban-v1)、(1,urban-v2) 视为未来只读 | 冻结:新局仅允许 (2,urban-v2),混配保持保护,补未来 3 测试 |
| C11 | 路线评价须接入既有奖励 | engine evaluateEnding → app ensurePreparedReward 读 endingRank.rank | 冻结 rewardTier→endingRank 桥接接口,不改旧评分与继承 |
| C12 | 文档引用准确性 | 验收文档误引 M0 §8(实际适配在 §7,§8 为执行记录);阶段指令 §六旧启动顺序已由 §2.3/r35 替代 | 因范围限制 ACCEPTANCE 本轮未改(保持 8adaea6 字节一致),误引说明留本清单,待有权限轮次修正;旧启动顺序作废 |

## 二、现有机制复用清单

已实现:v6 容器、worldSnapshot(card 模块快照)、catalog 冻结(urban-v1)、现金/债务/库存/承诺、applyLifeTransaction 原子结算(余额/库存/承诺/目标/history 任一失败整笔拒绝)、LifeGoal 状态机、过劳与强制休整(life-rest 稳定 ID 待选,tickLifeWork 到期顺延)、待选恢复(唯一选项 ID、RNG 冻结、存读无损)、事实 summary(展示)、旧规则隔离(显式 phase1Rules + 注册表专属钩子,同名卡/旧局不可开启)、未来目录/契约 unsupported 只读保护、API 回退与本地同权。

部分实现(不等于新要求完成):职业目标与优先出现(urbanLifePriority 排序,但无窗口)、暂缓/重申(冷却 2 回合,可反复)、承诺互斥(独家/留任,非时间窗互斥)、非晋升命令(prepare/socialize)、读档不重抽。

待开发:LifeOpportunity、LifeCompetition、三路线闭环、LifeEvaluation、三名 NPC 自主计划、LifeCauseRecord、12 组事件深度改造、双口径(M0 50 回合四策略 + M2 新增 100 回合九策略)验收。

## 三、13 回合速通的机制根因

1. **主动命令捷径**:`withLifeOffers` 把全部合法职业命令每回合追加进待选,准备/人脉/申请/评审/带队/合伙各自条件满足时持续提供,世界不提供窗口。
2. **确定性晋升**:accept-review 只看专业≥60,无竞争者、无组织评价、无失败成本(未过仅 2 回合暂缓,可无限重申)。
3. **无机会对象**:无 offered/due/missed 语义,"保底"退化为"常驻"。
4. **无路线代价对照**:事业链无双路线机会成本,玩家每回合都做最优命令即可。注意:现有失败并非无代价——评审未过扣精力 4 并暂缓 2 回合,该代价保留。
修复方向是引入机会窗口与竞争(见五),不是提高属性门槛或加冷却。

## 四、三路线与相对评价差距

- 事业:有链,但无竞争、无窗口,速通(上述)。
- 安稳:仅 keep-job 承诺,无维持健康/稳定工作的结构化目标、无评价入口。
- 独立:resign 置 laid-off 走退场结局,与"积累后主动发展"相反,无独立项目/创业事实。
- 评价:无 LifeEvaluation;旧评分独立于新规则(符合 C5,但新规则侧没有结构化替代)。
差距结论:三路线均需从"命令"升级为"路线承诺 + 机会 + 评价"结构。

## 五、主动行动与机会分流方案

- **可重复行动**(不进机会层):学习/休息/经营关系/偿债,继续用 LifeOffer 常驻。
- **世界机会**:目录在条件满足时创建 LifeOpportunity(offered,最迟 3 个可行动回合内出现——出现窗口≠完成期限),主动暂缓 deferred、窗口内未接受记错失 missed(非主动拒绝)、条件消失或超窗记过期 expired;拒绝终止后不再推送;强制休整回合不计入可行动回合;窗口剩余数与合格等待状态持久化,读档不漂移。接受后进入竞争。
- **竞争裁决**:读取专业、组织评价、竞争者进度、部门资源与玩家行为,输出公开原因;失败→补救、下一窗口或路线转向,不可重复等待刷成功。
- **结果**:路线结果(事业/安稳/独立)写结构化 LifeOutcome,结局与 LifeEvaluation 读取 LifeOutcome 与事实,不直接读 competition.outcome。

## 六、NPC、因果记录与信息可见性

- 三名 NPC(直属领导/同事/老朋友)最小自主:目标、计划、进度、行为条件、两种以上不依赖玩家的归宿;固定种子按回合推进,读档从结构化状态恢复不重推;玩家介入改变结果但非唯一条件。
- 接口与三名 NPC 目标/归宿/推进/防重/投影已在 CONTRACT M2.1 节冻结,本节不再重复。
- 因果记录:`LifeCauseRecord {id, turn, eventId?, choiceId?, actorId?, kind, causeIds[], visibility:'public'|'rumor'|'hidden'}`;还原"选择→状态变化→NPC/环境响应→结果";history 继续只做里程碑防重,不扩成全量日志。
- 可见边界:UI/API 只得 public/rumor;hidden 不进玩家上下文;结算可核验全链。

## 七、life.contract 版本方案(已冻结,见 CONTRACT M2.1 节)

- WorldState.version=6(容器)与 life.contract(人生契约)分开管理,保持。
- **旧 (1,urban-v1) 档原样读写,不自动升级;仅显式新局创建 (2,urban-v2)**;混配与未来 contract≥3 只读保护(补 contract=3 测试);不改 contract=1 键语义;不动外部世界卡。
- 字段级冻结(名/型/默认/上限/公开性/解码拒绝)与函数签名、NPC 三人规格、rewardTier 桥接,以 CONTRACT「M2.1 审计冻结」节为唯一权威。

## 八、M2.2 / M2.3 / M2.4 顺序与测试映射

1. **M2.2 三路线与相对评价**:types.ts(LifeOpportunity/Competition/Evaluation/CauseRecord 类型)、life-contract.ts(contract=2 解码)、life-runtime.ts(机会→待选分流)、urban-life-v1.ts(三路线承诺)。测试:phase1-urban.test.ts 增事业/安稳/独立各一条原生新局链 + 评价档位;复用既有 v6 存读/拒绝测试。
2. **M2.3 NPC 与竞争、因果**:urban-life-v1.ts + 新 scenarios/urban-npc.ts(文件归属待茉莉确认)。测试:机会生命周期(offered/deferred/missed/不反复推送)、竞争失败与补救、NPC 离线推进与读档一致、visibility 边界。
3. **M2.4 十二组事件深度改造与平衡冻结**:薄荷主导事件改造,口径为 12 组事件中 ≥6 组含延迟后果、≥4 组含机会互斥;九策略 100 回合观察跑测,冻结理想完成区间。之后 M3 非作者双口径验收 → 制作人试玩。
三路线中期决策与失败补救(M2.2/M2.3 实现):事业线中期在深耕专业与经营人脉间取舍,评审失败可补救重申;安稳线中期在健康与工作强度间取舍,失败(过劳/停职)进入恢复期而非路线终结;独立线中期在积累资源与维持现职间取舍,主动离职须先达成独立条件,失败可回归安稳线。

每步交付:先测试后实现、npm test/build、git diff --check、非作者独审。

## 九、文件归属登记(本阶段)

- 阶段负责人/唯一整合:Kimi;独立架构审查:Codex。
- 延续:B 区 urban-life-v1.ts、phase1-urban.test.ts(荔枝);C 区 ui/*(薄荷)。
- 新增:core/life-opportunity.ts 与 scenarios/urban-npc.ts 归荔枝(Codex 已确认);types.ts 与本文档、CONTRACT、NEXT 由 Kimi 统稿。
