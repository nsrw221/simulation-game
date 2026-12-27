# 工程文档导航

[试玩与安装](../README.md) · [当前交接](../NEXT.md) · [协作约定](../AGENTS.md) · [工程文档规范](DOCUMENTATION.md)

## 先看方向，再看当前工作

[工程总纲](DEVELOPMENT_PLAN.md)统一长期目标和推进顺序。[当前交接](../NEXT.md)记录本轮进度与下一步。历史排期只供追溯。

本轮先读[都市工作室审查与方案](STUDIO_PROPOSAL.md)，体验原则见[核心游戏设计纲领](GAME_DESIGN.md)。经营方向已批准，适用[十一项专项验收](STUDIO_ACCEPTANCE.md)。

## 按任务开始

| 我要做什么 | 建议阅读顺序 |
|---|---|
| 开发功能 | [工程规划](DEVELOPMENT_PLAN.md) → [架构与不变量](ARCHITECTURE.md) → 对应专题契约 |
| 验收都市人生 | [玩法目标](PHASE1_CORE_GAMEPLAY.md) → [数据与行为契约](PHASE1_CONTRACT.md) → [验收标准](PHASE1_ACCEPTANCE.md) → [最新复验](phase1/m24-iteration.md) |
| 编写剧情 | [内容规划](CONTENT_PLAN.md) → [创作规范](content-authoring/AUTHORING_SPEC.md) → [待办与候选链](content-authoring/CONTENT_BACKLOG.md) |
| 发布与恢复 | [版本与发布规则](VERSIONING.md) → [变更日志](CHANGELOG.md) → [v0.11.0 核验](reviews/2026-12-27-release-0.11.0.md) |

## 都市人生的依据与记录

- [百回合未完与提前退场复盘](phase1/tail-review.md)分开统计机会未出现、出现后仍未完成与非路线退场。

- 测量方法包括 [M0 历史四策略](phase1/m0-method.md)、[M2.4 九策略与双窗口](phase1/m24-method.md)。
- 设计与准备包括 [M2.1 审计](PHASE1_M2_1_AUDIT.md)、[代表事件](phase1/m24-events.md)、[事件与平衡验收准备](phase1/m24-gates.md)。
- 按时间对照[冻结报告](phase1/m24-report.md)、[返修复核](phase1/m24-repair.md)、[节律复验](phase1/m24-iteration.md)。前两份仅代表当时提交。

## 世界与内容创作

- 离线协作可取[项目上下文](content-authoring/PROJECT_CONTEXT.md)或[完整离线资料包](content-authoring/GEMINI_CONTEXT.md)。
- 世界资料包括[都市浮沉](content-authoring/URBAN.md)、[缥缈仙途](content-authoring/CULTIVATION.md)、[边陲佣兵](content-authoring/FANTASY.md)。
- 事件设计见 [C0 资产审计](C0_EVENT_LIBRARY_AUDIT.md)、[C1 设计与验收](C1_EVENT_DESIGN_SPEC.md)、[事件与选项组合](EVENT_COMPOSITION.md)、[v0.10.1 触发路径](emergent-events-map.md)。
- 同道求助见[内容组合](COMPANION_COMPOSITION.md)、[变体分层](COMPANION_VARIANT_DESIGN.md)、[情境文案矩阵](content-authoring/COMPANION_SCENES.md)。
- 西幻遗物见 [C2 营地核对](C2_LOOT_CHAIN.md)、[灰石镇设定与接口](content-authoring/FANTASY_LOOT.md)。

## 研究、审计与历史证据

这些材料按当时版本解读。当前操作与权限请回到页首入口。

- 旧规划原稿包括[工程 v1.8](archive/development-v1.8.md)、[内容 v1.7](archive/content-v1.7.md)、[都市试点启动清单](archive/phase1-start.md)。
- 综合研究包括 [P0 审计](AUDIT_REPORT.md)、[参考工程](REFERENCE_PROJECTS.md)、[成长系统调研](research/GROWTH_SYSTEMS_RESEARCH.md)。
- 修仙长局见[决策稿](CULTIVATION_REVIEW.md)、[事件重复诊断](EVENT_HYBRID_AUDIT.md)、[成长基线](GROWTH_BASELINE.md)、[成本模型](GROWTH_COST_MODEL.md)。
- P3.1 保护测试见 [A 依赖审计](P3_1_A_DEPENDENCY_AUDIT.md)、[B 特征测试](P3_1_B_TEST_REPORT.md)、[C 缺陷复现](P3_1_C_TEST_REPORT.md)。
- 专题审查包括[组合事件](reviews/2026-12-18-event-composition.md)与[移动端时间线](reviews/2026-12-18-mobile-timeline-ui.md)。
- 历史交接分为[截至 r43](phase1/handoff-archive-r43.md)、[r44–r52](phase1/handoff-archive-r52.md)、[r53 发布](archive/handoff-r53.md)。
- 历次独立发布核验见 [0.6.0](reviews/2026-12-18-release-0.6.0.md)、[0.7.0](reviews/2026-12-18-release-0.7.0.md)、[0.7.1](reviews/2026-12-19-release-0.7.1.md)、[0.8.0](reviews/2026-12-19-release-0.8.0.md)、[0.8.5](reviews/2026-12-19-release-0.8.5.md)、[0.8.6](reviews/2026-12-19-release-0.8.6.md)、[0.9.0](reviews/2026-12-20-release-0.9.0.md)。
