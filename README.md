# 模拟游戏（Simulation Game）

参照 [rockbenben/thousand-lives](https://github.com/rockbenben/thousand-lives) 与 [4thfever/cultivation-world-simulator](https://github.com/4thfever/cultivation-world-simulator) 设计的文字模拟游戏骨架。

架构边界、存档协议与后续演进建议见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；阶段规划见 [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md)；P0 审计记录见 [docs/AUDIT_REPORT.md](docs/AUDIT_REPORT.md)；开发改动与版本快照见 [docs/CHANGELOG.md](docs/CHANGELOG.md)；产品版本号与发布规则见 [docs/VERSIONING.md](docs/VERSIONING.md)。

## 设计思路

- **规则内核（`src/core/`）**：与界面、网络完全解耦的纯 TypeScript 引擎。属性钳制、寿元、境界突破、结局判定都在规则层完成，避免 AI 幻觉破坏平衡。
- **同行者演化**：内置剧本含目标、好感与记忆各异的 NPC，每年自主修行、破境、相助或交恶，动态写入时间线。
- **时间推进**：开局可选择周 / 月 / 季 / 年四种推进单位（默认月）；每次选择或自由行动推进对应时间，跨年时长一岁，同行者演化与年度成长在跨年时发生。
- **同行者关系与涌现**：同行者之间有关系值，会随年份变化，达到结仇/至交阈值时写入动态；每年有机会遇到新人物加入同行者，最多 4 位涌现人物。
- **双模式驱动（`ModeDriver`）**：
  - `local`（本地随机）：参考《千世书》，按境界/标记过滤事件池、避开近期重复，免 API Key 即可完整游玩。
  - `api`（API 驱动）：接入 OpenAI 兼容接口，注入世界书与同行者上下文；地址强制 HTTPS（本机除外）、超时与中止支持，普通/自动回合失败自动回退本地并说明原因；设置窗可拉取 `/models` 并选择模型 ID、发送最小请求测试连接，HTTP 失败会保留服务端错误信息；自由行动的意图解析或叙述失败时保持当前状态并提示重试。
- **看海模式**：岁月自动流转，可暂停/倍速；手动回合的待抉择事件会持久化，刷新页面不会重抽剧情。
- **结局评级卡**：根据背景自动选择称号体系——修仙用道教仙神封号、王朝用帝王谥号、西幻用传奇称号、现代用人生评级；结局页展示 S/A/B/C/D 评级、称号与评分。
- **世界铁律与隐藏分支**：剧本可定义禁止行为（如凡人御空反噬）与前置条件隐藏分支，满足线索/境界/属性条件触发隐藏机缘或隐藏结局并影响评级。
- **世界卡协议与多世界**：世界卡使用 `schemaVersion` 与 `contentVersion` 区分协议和内容修订，支持属性定义、成长阶段、条件事件、条件结局、静态 NPC 与依赖列表；内置《缥缈仙途》《都市浮沉》《边陲佣兵》三个世界。自定义世界导入会先经过大小、必填、枚举、数值、引用、依赖、重复 ID 与版本校验，采用带备份的版本信封存储；开局冻结世界快照，后续编辑或删除世界卡不会改变进行中的对局。
- **自由行动**：手动模式可输入任意行动（最多 300 字），规则层根据行动类别、属性、世界铁律与种子掷骰裁定结果；AI 只负责理解意图和叙述，不能自行发奖励。行动写入时间线并保留判定过程。
- **社会层级与天下局势**：每个世界有秩序/民生指标，事件和自由行动声明社会影响基数，规则按玩家所处社会层级缩放（最高 10 倍、底层为 0）。低位者的决定不会撼动天下，皇帝、宗主或垄断巨头的决定会明显改变整个国家/世界。自定义世界可通过 `socialRanks` 设置层级名称。
- **叙事与回合余波**：内置 15 个带场景、感官细节与人物反应的修仙事件；选择结果不会立刻消失，下一回合会在“上回余波”里保留上一回合的剧情结果、属性变化与社会影响。自由行动本地叙述也提供多段散文式模板。
- **Roguelike 局外成长**：每局结束按评级生成天赋候选（S 八选三 / A 五选二 / B～D 三选一），可携带天赋与装备进入下一局；同类同星天赋概率合成升星（75%/50%/30%/15%，失败全损化为星尘），星尘可在商店兑换天赋与装备。奖励以稳定 `runId` 记入未领取队列，刷新不重抽、重复领取不重复发放，新局不会覆盖旧局未领奖励。
- **纯前端界面（`src/ui/` + Vite）**：无需后端即可运行，存档与 API Key 均保存在浏览器 `localStorage`。存档读取区分正常、空和损坏；主档损坏且无备份时会明确提示并允许重置，不再静默当成空档。

## 目录结构

```text
src/
├── core/            # 类型、随机数、规则引擎、本地与 API 驱动
├── scenarios/       # 内置世界与注册表（修仙、现实都市、西幻冒险）
├── ui/              # 浏览器界面与样式
├── main.ts          # 前端入口
└── index.ts         # 终端 CLI 演示入口
```

## 常用命令

```bash
npm install
npm run dev      # 启动前端开发服务器
npm test         # 编译并运行双模式单元测试
npm run build    # 类型检查并构建纯前端静态产物（dist-web/）
npm run cli      # 编译后运行一次终端演示
```

## 版本与 Git 约定

产品版本采用语义化版本 `MAJOR.MINOR.PATCH`，以 [package.json](./package.json) 的 `version` 为唯一来源，Git 发布标签使用 `vX.Y.Z`。当前版本为 `0.5.1`，完整规则与版本历史见 [docs/VERSIONING.md](./docs/VERSIONING.md)。

- `P0–P6`、`C0–C5`、`P3.1-A/B/C` 是开发阶段编号；规划文档里的 `v1.x` 是文档修订号；`schemaVersion`、`contentVersion` 等是数据或协议版本。它们都不是产品版本。
- 已推送的 `backup/YYYYMMDD-<主题>` 标签作为历史备份保留，不再新增；新快照使用版本标签或普通分支。
- 已推送的版本标签不移动、不复用；修复问题应发布新的 PATCH 版本。

发布新版本时，先更新 `package.json`、`package-lock.json` 和 [docs/CHANGELOG.md](./docs/CHANGELOG.md)，通过 `npm test` 与 `npm run build`，再提交并创建附注标签：

```bash
git tag -a vX.Y.Z -m "release: vX.Y.Z"
git push origin main vX.Y.Z
```

恢复旧版本时使用已发布标签，只读检出到新分支，不改写 `main` 历史：

```bash
git switch -c restore/v0.4.0 v0.4.0
```
