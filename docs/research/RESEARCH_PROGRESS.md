# 《汉祚》开源技术调研进度与接管点

最近更新：2026-12-31 04:07–04:23（Asia/Shanghai）。本文件是下一模型直接接管的唯一进度入口；结论以各专题报告和固定提交为准。

## 任务与边界

- 任务 ID：`hanzu-open-source-research`。
- 仓库：`nsrw221/simulation-game`。
- 分支：`research/hanzu-simulation`。
- 基线 SHA：`ebdc0d58293fdb167020cd0a1a6e88a93fc1f011`（当时 `main`）。
- 执行：Kimi K3.1；GitHub OAuth 用户 `nsrw221` 已核实；远端分支创建权限已核实。
- 允许：只写 `docs/research/` 和文档导航所需的最小改动；只读外部公开源码；隔离运行高价值项目。
- 禁止：修改 `main`、业务代码、生产依赖、存档、现有功能；不得向第三方项目暴露密钥、个人数据或项目凭据。
- 服务余额、重置时间与按量额度：未知；没有可读取数，不按调用次数推算。GitHub 检索若出现限流，保存恢复点并停止重复请求。

## 五阶段状态

| 阶段 | 目标 | 状态 | 保存位置 |
|---|---|---|---|
| 0. 基线与分支 | 核对仓库、架构、协作规范并建立恢复点 | 已完成 | 本文件、README |
| 1. 广泛检索 | 形成 50–100 个去重候选，覆盖 P0–P2 | 已完成：100 项 | CANDIDATES.md |
| 2. README／目录／许可初筛 | 排除空壳、纯 LLM、许可不明或方向不符项目 | 进行中 | CANDIDATES.md、LICENSE_MATRIX.md |
| 3. 源码深审 | 固定审查 10–20 个高价值项目 | 未开始 | INDEX.md、各专题目录 |
| 4. 隔离运行 | 验证 3–5 个关键项目，保留命令和结果 | 未开始 | 各专题报告、本文件 |
| 5. 综合评估 | Top 10、复用分类、架构、MVP、风险与技术空白 | 未开始 | REUSE_MATRIX.md、ARCHITECTURE_PROPOSAL.md、IMPLEMENTATION_ROADMAP.md |

## 已核实的本项目事实

- 当前版本为 `0.11.0`，TypeScript + Vite，核心规则不依赖 DOM、网络或具体浏览器存储。
- 已有可复现局内随机、版本化存档、备份恢复、世界卡冻结快照、事件组合和有限 NPC 年度行为。
- 当前没有人物已知事实／错误认知／传闻传播模型；普通世界卡 NPC 多为静态数据，尚无独立经济、组织和完整事件实例协议。
- 既有文档明确禁止在验证前建设完整调度器、事件实例协议、多层时间系统或 HybridDriver。本轮只提供调研建议，不绕过该批准边界。

## 检索记录

已执行 GitHub 官方仓库搜索，关键词覆盖：`utility AI`、`GOAP`、`BDI agent`、`agent based modeling`、`epistemic logic`、`social simulation`、`political simulation`、`agent based economics`、`stock flow consistent`、`rumor propagation`、`belief multi-agent`、`discrete event simulation TypeScript`、`procedural history`、`living world`、`Voronoi map`、`constrained decoding`、`supply network`、`wargame logistics`、`imperfect information`。指定核查项目加入独立清单，军事、本地推理和补充科研项目继续检索。

## 下一步

1. 对候选批量获取 README、根目录、许可证和默认分支 SHA，记录初筛理由，提交第二阶段。
2. 选择 10–20 项做定向源码审查；优先 `neighborly`、`talktown`、`envoy`、`Project-Alice`、`ai-economist`、`mesa`、`abce`、`Rumourtown`、`echovale-game`、`minemesis`，但最终名单由初筛决定。
3. 第三方代码运行前检查 manifest、安装脚本和依赖；只隔离运行 3–5 项，失败如实记录，不补写“通过”。

## 阶段提交与文档验证

- 阶段 0 远端提交：`0c89296405d85aabcdc7627d1b1de1d6881a5f79`。
- 阶段 1 候选池：100 个去重项目；88 个经 Git 默认分支核验，其余由 GitHub 官方搜索确认；`eilab-gt/wopr` 不可公开核实，未计入。
- `npm run docs:check`：退出码 0；检查 75 份 Markdown 的索引覆盖和行内相对路径。
- `git diff --cached --check`：退出码 0。
- 纯文档任务，未运行业务测试或构建。

## 审查交接要求

交给 Codex 二次技术审查时，应固定目标 SHA，逐项核查：证据等级是否越级、函数路径是否真实、许可证是否误判、运行结果是否有命令证据、架构建议是否违反项目边界。回滚只需删除本调研分支，不影响 `main`。
