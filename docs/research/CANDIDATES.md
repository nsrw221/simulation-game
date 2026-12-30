# 《汉祚》开源候选项目与初筛记录

第一阶段于 2026-12-31 形成 **100 个去重候选**。条目只代表进入核查，不代表功能、许可或可运行性已经确认；第二阶段逐项规定保留、降级或淘汰理由。

## 检索与去重口径

- 来源：GitHub 官方仓库搜索、公开网页索引和任务指定的 8 个项目。
- 关键词覆盖 Utility AI、GOAP、BDI、ABM、认知逻辑、政治与联盟、SFC 经济、传闻与信念、离散事件、程序化历史、Voronoi、后勤、WebGPU 与约束解码。
- 100 项中 88 项已通过 `git ls-remote --symref` 确认默认分支和 HEAD；其余由 GitHub 官方搜索结果确认。传输错误只记为核验方式受限，不写成仓库不存在。
- `projectmesa/mesa` 的现行项目主页核为 `mesa/mesa`；`eilab-gt/wopr` 在公开论文索引中出现，但 GitHub 官方搜索和匿名访问均无法确认公开仓库，未计入 100 项，仅保留为外部线索。
- 不按 Star 单一阈值筛选；低 Star 的确定性 TypeScript 项目和高 Star 的 LLM 项目都需经过同一套源码审查。

## P0／P1：人物决策与通用 ABM

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C001 | [freeorion/freeorion](https://github.com/freeorion/freeorion) | C++／4X | 战略 AI、经济、银河地图与长期规则积累 | 待审 |
| C002 | [ShiJbey/neighborly](https://github.com/ShiJbey/neighborly) | Python／生活模拟 | 人物、关系、职业、生活事件与叙事；仓库已归档 | 待审 |
| C003 | [mesa/mesa](https://github.com/mesa/mesa) | Python／ABM | 通用调度、空间、数据收集和示例生态 | 待审 |
| C004 | [caesuric/mountain-goap](https://github.com/caesuric/mountain-goap) | C#／GOAP | 可审查目标、动作、世界状态与规划器 | 待审 |
| C005 | [leekmny/echovale-game](https://github.com/leekmny/echovale-game) | TypeScript／游戏 | Utility AI、 episodic memory、传闻失真与侦探情境 | 待审 |
| C006 | [lijian168a/weijing](https://github.com/lijian168a/weijing) | TypeScript／ECS | 确定性生态、ECS、Utility AI 与行为树 | 待审 |
| C007 | [pirchh/considerate](https://github.com/pirchh/considerate) | Rust／Utility AI | 响应曲线、惯性、冷却和决策解释轨迹 | 待审 |
| C008 | [yusufgunay-esq/stuntdouble](https://github.com/yusufgunay-esq/stuntdouble) | TypeScript 等／GOAP | GOAP 与 Utility AI 混合、战斗接管和交还控制 | 待审 |
| C009 | [DarielAngel/ciudad-bdi](https://github.com/DarielAngel/ciudad-bdi) | JavaScript／城市 BDI | 300 个 BDI 人物、确定性更新与 A* | 待审 |
| C010 | [Mearman/motes](https://github.com/Mearman/motes) | TypeScript／ABM | 浏览器／离线 PWA、N 维主体与环境 | 待审 |
| C011 | [scottfr/simulation](https://github.com/scottfr/simulation) | JavaScript／模拟库 | 系统动力学、微分方程与 ABM 共用浏览器运行时 | 待审 |
| C012 | [prayasabhinav/AgentJS](https://github.com/prayasabhinav/AgentJS) | TypeScript／ABM | 浏览器与 Node、低代码模型构建 | 待审 |
| C013 | [kent-tokyo/abmseed](https://github.com/kent-tokyo/abmseed) | Rust／Python／WASM | ABM 与 WASM 绑定，直接对应浏览器迁移问题 | 待审 |
| C014 | [AlanEdward19/LivingWorld](https://github.com/AlanEdward19/LivingWorld) | C#／社会模拟 | 家族、职业、记忆、经济与确定性世界 | 待审 |
| C015 | [ReleMai/WORLDSEED](https://github.com/ReleMai/WORLDSEED) | Python／世界模拟 | 确定性 living-world 规则 | 待审 |

## P0：信息、信念与社会记忆

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C016 | [james-owen-ryan/talktown](https://github.com/james-owen-ryan/talktown) | Python／社会叙事 | 城镇人物、社会关系、生活史与会话生成 | 待审 |
| C017 | [Maddy824/Rumourtown](https://github.com/Maddy824/Rumourtown) | TypeScript／认知游戏 | 36 人小镇、信念引擎、传闻路径与确定性回放 | 待审 |
| C018 | [SOMBUDDHAASH/minemesis](https://github.com/SOMBUDDHAASH/minemesis) | Python／历史模拟 | 因果图、认知传播和程序化文化 | 待审 |
| C019 | [jrclogic/SMCDEL](https://github.com/jrclogic/SMCDEL) | Haskell／模型检查 | 动态认知逻辑的符号模型检查 | 待审 |
| C020 | [hovertiger/MCTK2](https://github.com/hovertiger/MCTK2) | 未标注／模型检查 | 多主体可观察变量与时序认知逻辑 | 待审 |
| C021 | [PragueSquare/PMAS](https://github.com/PragueSquare/PMAS) | C++／模型检查 | 多主体时序认知逻辑 | 待审 |
| C022 | [howardhayden/chorus](https://github.com/howardhayden/chorus) | Python／信息传播 | 虚假信息、算法放大与社会资本 | 待审 |
| C023 | [BryantZJQ/echo-town](https://github.com/BryantZJQ/echo-town) | TypeScript／侦探游戏 | 私有记忆、社会模拟和对照实验；含 DeepSeek 对话 | 待审 |
| C024 | [languel/seloai](https://github.com/languel/seloai) | TypeScript／社会模拟 | 社会互动与涌现叙事实验 | 待审 |
| C025 | [Luminousyyh/Sentifox](https://github.com/Luminousyyh/Sentifox) | Python／舆论 BDI | BDI、时序图、情绪传染与回音室 | 待审 |
| C026 | [aridhyajain/disaster-evacuation-planner](https://github.com/aridhyajain/disaster-evacuation-planner) | Python／多主体规划 | 噪声传感、贝叶斯信念与多种子对照 | 待审 |
| C027 | [aniarakelyan30-maker/posterior-market](https://github.com/aniarakelyan30-maker/posterior-market) | JavaScript／市场认知 | 异质主体、贝叶斯更新与零依赖浏览器实验 | 待审 |
| C028 | [debatelab/ada-simulation](https://github.com/debatelab/ada-simulation) | Python／信念动力学 | 多主体信念与论证模型；含语言模型路径 | 待审 |
| C029 | [mudrutom/Agents-BDI](https://github.com/mudrutom/Agents-BDI) | Java／BDI | 直接读取信念、愿望、意图实现的教学模型 | 待审 |
| C030 | [JunYanXuchina/habsburg-rumor-abm](https://github.com/JunYanXuchina/habsburg-rumor-abm) | Python／谣言 ABM | SIR 传播与数据库污染；LLM 部分单独降级审查 | 待审 |

## P0：政治、组织与权力

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C031 | [musurca/envoy](https://github.com/musurca/envoy) | 待核／政治模拟 | 指定候选；核查外交、信息、委托与权力实现 | 待审 |
| C032 | [schombert/Project-Alice](https://github.com/schombert/Project-Alice) | C++／大战略 | Victoria 2 兼容、人口、国家、经济与军事系统 | 待审 |
| C033 | [QuanKing20/Republic](https://github.com/QuanKing20/Republic) | JavaScript／政治游戏 | 美国政治规则与浏览器实现 | 待审 |
| C034 | [WJNCT55555/Liberty-Unquenched](https://github.com/WJNCT55555/Liberty-Unquenched) | TypeScript／历史政治 | 选举、派系、政府、社会运动与战争 | 待审 |
| C035 | [WJNCT55555/History-Simulator-Engine](https://github.com/WJNCT55555/History-Simulator-Engine) | TypeScript／引擎与编辑器 | 可复用历史政治引擎和内容编辑工作流 | 待审 |
| C036 | [eskalon/ProjektGG](https://github.com/eskalon/ProjektGG) | Java／中世纪模拟 | 经济与政治耦合的中世纪游戏 | 待审 |
| C037 | [COG-Dub/capital-dominion](https://github.com/COG-Dub/capital-dominion) | JavaScript／持续世界 | 持续经济与政治模拟 | 待审 |
| C038 | [Ben-McGrath-Dev/democracy-web](https://github.com/Ben-McGrath-Dev/democracy-web) | JavaScript／制度模拟 | 选举、政府、法律、委员会与无专用服务器运行 | 待审 |
| C039 | [euruswu/dynasty](https://github.com/euruswu/dynasty) | Python／古代社会 | 自主人物与虚构帝国；需重点排查 LLM 依赖 | 待审 |
| C040 | [Ganesh01110/socio-political-multiagent-swarm](https://github.com/Ganesh01110/socio-political-multiagent-swarm) | Python／政治 ABM | 公民、领导者、制度、腐败、宣传与资源分配 | 待审 |
| C041 | [CytrexSGR/abm2-digital-lab](https://github.com/CytrexSGR/abm2-digital-lab) | TypeScript／政治 ABM | 浏览器政治与社会生态系统实验 | 待审 |

## P0：社会经济与公共政策

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C042 | [salesforce/ai-economist](https://github.com/salesforce/ai-economist) | Python／经济模拟 | 主体、税收、政策与可训练经济环境 | 待审 |
| C043 | [AB-CE/abce](https://github.com/AB-CE/abce) | Python／经济 ABM | 市场、企业、家庭、交易和会计 | 待审 |
| C044 | [theodll/abeams-engine](https://github.com/theodll/abeams-engine) | C++／经济引擎 | 专用 Agent-Based Economics 引擎 | 待审 |
| C045 | [terna/ejmmp](https://github.com/terna/ejmmp) | Python／SFC-ABM | 微观主体与存量流量一致宏观模型 | 待审 |
| C046 | [matsuoka-GPT/MVNM-1000-ModelA](https://github.com/matsuoka-GPT/MVNM-1000-ModelA) | Python／SFC | 复式记账、制度与可复现政策比较 | 待审 |
| C047 | [hyperpolymath/oikonomia](https://github.com/hyperpolymath/oikonomia) | Rust／DSL | 类型化 SFC 模型与来源追踪 | 待审 |
| C048 | [sergiolmrivero/ABMEcoSim-K_S](https://github.com/sergiolmrivero/ABMEcoSim-K_S) | Python／SFC-ABM | K+S 主体经济与存量流量一致性 | 待审 |
| C049 | [sergiolmrivero/ABMEcoSim-benchmark-model](https://github.com/sergiolmrivero/ABMEcoSim-benchmark-model) | Python／SFC-ABM | Caiani 等模型基准和 EcoSimpy 实现 | 待审 |
| C050 | [andenick/macromodeling](https://github.com/andenick/macromodeling) | Python／模型库 | 多类宏观模型的共同校准与比较接口 | 待审 |
| C051 | [JohannesNaegele/Consistent.jl](https://github.com/JohannesNaegele/Consistent.jl) | Julia／SFC | 存量流量一致模型求解 | 待审 |
| C052 | [slevey087/SFCmodeler](https://github.com/slevey087/SFCmodeler) | Python／SFC | 轻量 Post-Keynesian SFC 求解器 | 待审 |
| C053 | [KarlNaumann/MacroStat](https://github.com/KarlNaumann/MacroStat) | Python／验证工具 | ABM／SFC 结果的统计处理与检验 | 待审 |
| C054 | [lebed2045/Stablecoin-Simulation](https://github.com/lebed2045/Stablecoin-Simulation) | R／不完全信息经济 | 完美／不完美信息与对手主体对照 | 待审 |
| C055 | [PolicyEngine/policyengine-us](https://github.com/PolicyEngine/policyengine-us) | Python／税收政策 | 规则化税收与福利计算，可审查参数和测试 | 待审 |
| C056 | [openfisca/openfisca-core](https://github.com/openfisca/openfisca-core) | Python／规则引擎 | 公共政策公式、参数、时间区间与测试 | 待审 |

## P1：军事、后勤与战略

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C057 | [Panopticon-AI-team/panopticon](https://github.com/Panopticon-AI-team/panopticon) | TypeScript／兵棋平台 | 浏览器兵棋、Gymnasium 接口和规则 AI | 待审 |
| C058 | [MasonWatts/cna-sim](https://github.com/MasonWatts/cna-sim) | Rust／后勤兵棋 | 北非战役高后勤强度规则与 Rust 实现 | 待审 |
| C059 | [clay-m-smith/stochastic-warfare](https://github.com/clay-m-smith/stochastic-warfare) | Python／TS／兵棋 | 确定性、多尺度、数据驱动与无头引擎 | 待审 |
| C060 | [pystrategylab/Gentactix](https://github.com/pystrategylab/Gentactix) | Python／战役裁决 | 位置、补给连通、包围和离线规则内核 | 待审 |
| C061 | [USArmyResearchLab/ARL_Battlespace](https://github.com/USArmyResearchLab/ARL_Battlespace) | Python／C2 兵棋 | 指挥控制决策研究环境 | 待审 |
| C062 | [ivansostarko/iron-meridian](https://github.com/ivansostarko/iron-meridian) | C#／作战模拟 | 后勤、战争迷雾、动态前线与真实地形 | 待审 |
| C063 | [vpipkt/lawstPost](https://github.com/vpipkt/lawstPost) | R／后勤分析 | LAWST 后勤兵棋结果后处理 | 待审 |
| C064 | [OpenRA/OpenRA](https://github.com/OpenRA/OpenRA) | C#／RTS 引擎 | 成熟开源实时战略、寻路和战争迷雾 | 待审 |
| C065 | [wesnoth/wesnoth](https://github.com/wesnoth/wesnoth) | C++／回合兵棋 | 长期维护的回合战术、AI 和地图规则 | 待审 |
| C066 | [yairm210/Unciv](https://github.com/yairm210/Unciv) | Kotlin／4X | 移动端 4X、战略 AI、地图和性能经验 | 待审 |

## P1：世界演化与离散事件

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C067 | [JacksonAHannan/world-history-simulator](https://github.com/JacksonAHannan/world-history-simulator) | Python／程序化历史 | 守恒检查、历史回放、检查点分支和地图导出 | 待审 |
| C068 | [terraceonhigh/Aeolia](https://github.com/terraceonhigh/Aeolia) | JavaScript／历史模拟 | 贸易网络、资源争夺和威慑 | 待审 |
| C069 | [SionAjun/living-world-engine](https://github.com/SionAjun/living-world-engine) | Python／叙事模拟 | 联盟／传闻网络、因果事件与 SQLite 故事筛选 | 待审 |
| C070 | [arashrasoulzadeh/zarvan](https://github.com/arashrasoulzadeh/zarvan) | Dart／世界引擎 | 主体观察、探索、交互和改变世界 | 待审 |
| C071 | [tm1992v-commits/animundi](https://github.com/tm1992v-commits/animundi) | GDScript／Godot | 确定性 living-world 与触屏运行 | 待审 |
| C072 | [NiloyBhattacharjee/surgesim](https://github.com/NiloyBhattacharjee/surgesim) | TypeScript／DES | 队列、工作池、重试与容量验证 | 待审 |
| C073 | [tylergibbs1/torvel](https://github.com/tylergibbs1/torvel) | TypeScript／DES 工作台 | 工厂／仓储离散事件和浏览器运行 | 待审 |
| C074 | [luckyneon21/net-sim](https://github.com/luckyneon21/net-sim) | TypeScript／DES | 确定性离散事件与协议状态机 | 待审 |
| C075 | [fvilhalva/abm-playground](https://github.com/fvilhalva/abm-playground) | C++／ABM | 可复用引擎和经典社会科学实验 | 待审 |
| C076 | [a11to1n3/AMBER](https://github.com/a11to1n3/AMBER) | Python／列式 ABM | 大规模列式数据、GPU／DuckDB 性能路线 | 待审 |

## P1：地理、图与地图

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C077 | [mesa/mesa-geo](https://github.com/mesa/mesa-geo) | Python／GIS ABM | 地理主体、空间数据与 Mesa 集成 | 待审 |
| C078 | [Azgaar/Fantasy-Map-Generator](https://github.com/Azgaar/Fantasy-Map-Generator) | JavaScript／地图生成 | 省域、河流、国家、路线和文化的浏览器生成 | 待审 |
| C079 | [mewo2/terrain](https://github.com/mewo2/terrain) | JavaScript／地形 | 地形、侵蚀、河流与渲染的基础算法 | 待审 |
| C080 | [mapbox/delaunator](https://github.com/mapbox/delaunator) | JavaScript／几何 | 快速 Delaunay 三角剖分 | 待审 |
| C081 | [d3/d3-delaunay](https://github.com/d3/d3-delaunay) | JavaScript／几何 | Voronoi／Delaunay 与邻接查询 | 待审 |
| C082 | [qiao/PathFinding.js](https://github.com/qiao/PathFinding.js) | JavaScript／寻路 | 多种网格寻路算法与浏览器示例 | 待审 |
| C083 | [Tal-Schlezinger/voronoi-map-generator](https://github.com/Tal-Schlezinger/voronoi-map-generator) | Python／地图生成 | 侵蚀、河流、海岸拓扑与战略分析 | 待审 |
| C084 | [zshebjtzs/tree-grow-game](https://github.com/zshebjtzs/tree-grow-game) | JavaScript／图策略 | 图拓扑与 Voronoi 区域控制 | 待审 |
| C085 | [uzairlovesM/sovereign-ash-and-crown](https://github.com/uzairlovesM/sovereign-ash-and-crown) | Dart／大战略 | 离线移动、Voronoi 地图与外交 | 待审 |

## P2：本地模型、推理与结构化输出

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C086 | [mlc-ai/web-llm](https://github.com/mlc-ai/web-llm) | TypeScript／WebGPU | 浏览器本地模型推理与 Web Worker 路径 | 待审 |
| C087 | [mlc-ai/mlc-llm](https://github.com/mlc-ai/mlc-llm) | C++／Python／部署 | 多端量化编译与 Android 部署 | 待审 |
| C088 | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | C/C++／推理 | 本地量化、服务端与多平台推理 | 待审 |
| C089 | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) | C++／推理运行时 | ONNX、Web／移动执行提供者和量化 | 待审 |
| C090 | [huggingface/transformers.js](https://github.com/huggingface/transformers.js) | JavaScript／推理 | 浏览器 Transformers、WASM／WebGPU 与模型生态 | 待审 |
| C091 | [mlc-ai/xgrammar](https://github.com/mlc-ai/xgrammar) | C++／Python／约束解码 | JSON／语法约束与推理引擎集成 | 待审 |
| C092 | [guidance-ai/llguidance](https://github.com/guidance-ai/llguidance) | Rust／约束解码 | 高速结构化输出与多后端接入 | 待审 |
| C093 | [outlines-dev/outlines](https://github.com/outlines-dev/outlines) | Python／结构化生成 | Schema 约束生成和多种本地后端 | 待审 |
| C094 | [anachiossi/callmemaybe](https://github.com/anachiossi/callmemaybe) | Python／小模型函数调用 | 小模型约束解码的直接教学实现 | 待审 |
| C095 | [analufretta/call_me_maybe](https://github.com/analufretta/call_me_maybe) | Python／小模型函数调用 | 0.6B、token 级 logit mask 和 Schema 验证 | 待审 |
| C096 | [krisyangdev/ChatLLM-Web](https://github.com/krisyangdev/ChatLLM-Web) | TypeScript／PWA | WebLLM 本地聊天和离线 PWA 部署 | 待审 |
| C097 | [mlc-ai/web-llm-chat](https://github.com/mlc-ai/web-llm-chat) | TypeScript／应用 | WebGPU 无服务器应用的工程参考 | 待审 |

## 补充科研平台

| ID | 项目 | 语言／类型（A） | 入池理由 | 初筛 |
|---|---|---|---|---|
| C098 | [gama-platform/gama](https://github.com/gama-platform/gama) | Java／ABM 平台 | BDI、GIS、社会模拟与科研模型生态 | 待审 |
| C099 | [NetLogo/NetLogo](https://github.com/NetLogo/NetLogo) | Scala／ABM 平台 | 成熟主体建模语义、示例和行为实验 | 待审 |
| C100 | [gsi-upm/soil](https://github.com/gsi-upm/soil) | Python／网络 ABM | 网络传播、主体模型和事件调度 | 待审 |

## 外部线索与排除记录

| 线索 | 处理 | 理由 |
|---|---|---|
| `eilab-gt/wopr` | 暂不计入候选池 | 公开论文索引宣称存在确定性规则、私密谈判与集体指挥；截至本次检索无法通过 GitHub 官方搜索或匿名访问确认公开仓库。保留名称，不写成功能已验证。 |
| 大量同名 `Call-Me-Maybe` 课程仓库 | 只保留 2 个代表 | 主题和代码高度重复；其余不逐项占用候选名额，第三阶段只在代表项目中比较实际实现。 |
| 纯生成式社会模拟搜索结果 | 第二阶段再判 | 若核心行动、关系或世界结果只能由 LLM 生成，则按任务纪律排除，不因 UI 或 Star 保留。 |

## 第二阶段输出要求

逐项补：README 功能、根目录、实际许可证、维护状态、非 LLM 能力、初筛去向。保留进入源码深审的项目须再固定 Commit SHA；未深审项目不得写成“已确认算法”。
