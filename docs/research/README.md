# 《汉祚》开放式社会权力推演：开源技术调研

本目录服务于 simulation-game 后续转型的技术储备，不代表相关产品或架构改动已经获批。调研只新增文档，固定外部项目提交，区分 README 宣称、源码确认、隔离运行验证和推测，不修改现有业务代码。

## 阅读入口

- [候选项目索引](INDEX.md)：重点项目、固定提交与证据等级。
- [全部候选与淘汰理由](CANDIDATES.md)：广搜池、初筛结论与保留原因。
- [许可证矩阵](LICENSE_MATRIX.md)：代码依赖、复制复用和仅参考原理的边界。
- [复用矩阵](REUSE_MATRIX.md)：四类复用清单和各模块最佳选型。
- [整体架构建议](ARCHITECTURE_PROPOSAL.md)：权威状态、认知、决策、组织与因果账本的组合方式。
- [MVP 路线](IMPLEMENTATION_ROADMAP.md)：最小验证、性能门槛和分阶段交付。
- [调研进度与接管点](RESEARCH_PROGRESS.md)：当前完成度、验证记录、额度与下一步。

## 专题报告

- [人物自主决策](npc/README.md)
- [信息有限性与认知](cognition/README.md)
- [政治与组织权力](politics/README.md)
- [社会经济](economy/README.md)
- [军事与后勤](military/README.md)
- [地理与地图](geography/README.md)
- [世界自主演化](simulation/README.md)
- [本地小模型与混合驱动](local-llm/README.md)

## 证据等级

| 标记 | 含义 |
|---|---|
| A | README、仓库元数据或项目文档宣称，尚未由源码核实。 |
| B | 已在固定 Commit SHA 阅读实际源码、目录、测试或许可证。 |
| C | 已在隔离环境构建或运行，记录命令、环境和结果。 |
| D | 设计推测、迁移判断或尚未验证事项，不写成事实。 |

同一项目可以同时具有 A/B/C 证据。Top 10 只依据与《汉祚》十二项设计原则的相关性、实现深度、可迁移性、性能和许可风险，不按 Star 排名。

## 既有研究衔接

早期 [R0 参考工程审计](../REFERENCE_PROJECTS.md) 已固定审查 thousand-lives、SillyTavern 和 cultivation-world-simulator；[成长系统调研](GROWTH_SYSTEMS_RESEARCH.md) 已覆盖 AeonVale 等项目。本轮不重复展开其旧结论，重点研究自主人物、有限认知、组织权力、社会经济、后勤和世界自主运行。
