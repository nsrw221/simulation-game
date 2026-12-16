# 模拟游戏（Simulation Game）

参照 [rockbenben/thousand-lives](https://github.com/rockbenben/thousand-lives) 与 [4thfever/cultivation-world-simulator](https://github.com/4thfever/cultivation-world-simulator) 设计的文字模拟游戏骨架。

架构边界、存档协议与后续演进建议见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 设计思路

- **规则内核（`src/core/`）**：与界面、网络完全解耦的纯 TypeScript 引擎。属性钳制、寿元、境界突破、结局判定都在规则层完成，避免 AI 幻觉破坏平衡。
- **同行者演化**：内置剧本含目标、好感与记忆各异的 NPC，每年自主修行、破境、相助或交恶，动态写入时间线。
- **双模式驱动（`ModeDriver`）**：
  - `local`（本地随机）：参考《千世书》，按境界/标记过滤事件池、避开近期重复，免 API Key 即可完整游玩。
  - `api`（API 驱动）：接入 OpenAI 兼容接口，注入世界书与同行者上下文；地址强制 HTTPS（本机除外）、超时与中止支持，失败自动回退本地并说明原因。
- **看海模式**：岁月自动流转，可暂停/倍速；手动回合的待抉择事件会持久化，刷新页面不会重抽剧情。
- **结局评级卡**：根据背景自动选择称号体系——修仙用道教仙神封号、王朝用帝王谥号、西幻用传奇称号、现代用人生评级；结局页展示 S/A/B/C/D 评级、称号与评分。
- **世界铁律与隐藏分支**：剧本可定义禁止行为（如凡人御空反噬）与前置条件隐藏分支，满足线索/境界/属性条件触发隐藏机缘或隐藏结局并影响评级。
- **Roguelike 局外成长**：每局结束按评级生成天赋候选（S 八选三 / A 五选二 / B～D 三选一），可携带天赋与装备进入下一局；同类同星天赋概率合成升星（75%/50%/30%/15%，失败全损化为星尘），星尘可在商店兑换天赋与装备。
- **纯前端界面（`src/ui/` + Vite）**：无需后端即可运行，存档与 API Key 均保存在浏览器 `localStorage`。

## 目录结构

```text
src/
├── core/            # 类型、随机数、规则引擎、本地与 API 驱动
├── scenarios/       # 剧本（当前内置《缥缈仙途》事件池）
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
