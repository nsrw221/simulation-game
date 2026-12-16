# P3.1-B 属性与成长规则特征测试报告

- 日期：2026-12-17
- 基线提交：`052bee8880daf1093e70cd632ff4675fce529f70`
- 本轮范围：只新增行为保护测试和本报告；未修改生产代码、既有测试、依赖、构建配置、世界内容、数值或奖励机制。
- 本轮结果：新增 22 项测试，全部通过；总计 144 项测试通过。

## 1. 基线信息

### 1.1 基线检查

```text
$ git status --short
（无输出，工作区干净）

$ git rev-parse HEAD
052bee8880daf1093e70cd632ff4675fce529f70

$ git log -5 --oneline
052bee8 docs: audit P3.1 attribute and progression dependencies
e5a74e8 docs: add P1/P2 development changelog and release notes
0086d19 feat: complete P2 world cards and content registry
b4b88f3 feat: complete P1 cross-run reward and save safety
9fb9a4e docs: complete P0 baseline audit
```

`docs/P3_1_A_DEPENDENCY_AUDIT.md` 存在。基线测试与构建：

```text
$ npm test
ℹ tests 122
ℹ suites 0
ℹ pass 122
ℹ fail 0
ℹ duration_ms 2070.311926

$ npm run build
✓ 34 modules transformed.
✓ built in 165ms
```

### 1.2 阅读文档

已阅读 `docs/ARCHITECTURE.md`、`docs/DEVELOPMENT_PLAN.md`、`docs/P3_1_A_DEPENDENCY_AUDIT.md`。本轮遵守：

- 不修改生产代码、既有 122 项测试、依赖、构建配置、世界卡协议、存档结构、数值或奖励机制。
- 不依赖真实 AI API、网络或真实等待。
- 新增测试归入 `CONTRACT` / `LEGACY` / `COMPAT`，测试名称带对应前缀。
- A-04/A-05/A-06 等已确认但未修复的问题只记录复现，不把必然失败的测试放入正式测试集。
- A-09 的正常路线缺口用合法事件链测试补齐；不把 `satisfyRequirement()` 当作路线证明。

## 2. 新增测试清单及分类

分类计数：`CONTRACT` 5 项，`LEGACY` 11 项，`COMPAT` 6 项，共 22 项。

### 2.1 属性测试：`src/p3-1-b-attributes.test.ts`

| 行号 | 分类 | 测试名称 | 保护的具体行为 |
|---:|---|---|---|
| 20 | LEGACY | `[LEGACY] built-in worlds expose their current four-stat initial values and labels` | 三个内置世界的初始四维值为 cultivation 80/30/50/50、urban 70/35/45/55、fantasy 75/45/40/50；标签分别为气血/灵力/悟性/心性、精力/人脉/专业能力/心态、生命/战技/洞察/意志 |
| 53 | CONTRACT | `[CONTRACT] applyChoice clamps each attribute to its inclusive 0-100 bounds` | 正向增量与负向减量都通过公共选择效果执行，且每项属性裁剪到 0–100；结果为 health 100、spirit 0、comprehension 100、mindset 0 |
| 73 | LEGACY | `[LEGACY] built-in urban event effects change all four current stat slots` | 真实 `urban-overtime:stay` 与 `urban-dinner:join` 事件效果按当前四键折算：最终 64/40/50/54；记录四维实际写入 |
| 91 | LEGACY | `[LEGACY] fixed-seed free action uses the current comprehension rule and deterministic roll` | 种子 42 下“寻找山中的线索”归为 explore，用 comprehension 判定，chance 0.55，roll 0.6011037519201636，partial，效果 +1 comprehension/-2 health，nextRngState 1831565855 |
| 107 | LEGACY | `[LEGACY] talent carry applies the sword-bone fixed-stat bonus to a new state` | `sword-bone` 天赋携带使初始状态从 80/30/50/50 变为 82/30/54/50，且不修改原状态 |
| 126 | LEGACY | `[LEGACY] equipment carry applies the azure-sword fixed-stat bonus to a new state` | `azure-sword` 装备携带使初始状态从 80/30/50/50 变为 80/35/53/50，寿命不变 |
| 143 | LEGACY | `[LEGACY] talent then equipment order is observable and combined bonuses clamp at 100` | 三个天赋按 `loadout.talentUids` 顺序生效，随后装备生效；最终 health 裁剪到 100，spirit 40、comprehension 54、mindset 50、lifespan 90；记忆顺序记录天赋先于装备 |

### 2.2 成长测试：`src/p3-1-b-progression.test.ts`

| 行号 | 分类 | 测试名称 | 保护的具体行为 |
|---:|---|---|---|
| 70 | CONTRACT | `[CONTRACT] cultivation breakthrough success increments stage and applies exact stat/lifespan changes` | 种子 1 的修仙突破成功：realmIndex 0→1，health 80→100、spirit 30→0、lifespan 80→110，month/turn 不变，日志含“突破成功/炼气/寿元” |
| 88 | CONTRACT | `[CONTRACT] cultivation breakthrough failure consumes spirit and applies exact penalties` | 种子 2 的修仙突破失败：realmIndex 保持 0，health 80→65、spirit 30→0、mindset 50→45、lifespan 不变，日志含“突破失败/灵气反噬” |
| 102 | CONTRACT | `[CONTRACT] setStage changes the stored growth index` | 公共 `applyChoice` 使用 `setStage:2` 后 urban 的 realmIndex 变为 2，状态仍为 playing，时间线阶段 delta 为 2 |
| 118 | LEGACY | `[LEGACY] a minRealm event is hidden at the initial stage and available after a legitimate breakthrough` | 本地驱动在阶段 0 只给 fallback 日常事件；通过合法突破到阶段 1 后，`minRealm:1` 事件出现 |
| 142 | LEGACY | `[LEGACY] non-cultivation stage index still controls the social impact multiplier` | urban 阶段 2 的社会身份名称为“管理层”，倍率 40/9；以 9 点秩序基数影响后实际 +40、社会秩序 50→90；明确标注为历史耦合 |
| 162 | LEGACY | `[LEGACY] fixed ending input yields the exact current score, rank and title` | 种子 42、化神、四维 90、年龄 16/寿命 80、飞升结局：score 995、rank S、title“肉身成圣·大罗金仙”、reason“登临至高” |
| 178 | CONTRACT | `[CONTRACT] hidden endings are not met by any built-in world at its initial state` | 三个内置世界初始状态均不满足任何 immediate 隐藏结局；`checkHiddenEnding()` 为 null，分支条件 `checkRequirement()` 为 false |
| 190 | LEGACY | `[LEGACY] urban-life normal route reaches the partner ending through legal local events` | 种子 1、local 本地驱动、合法事件选择 7 回合到达“合伙人之路”；不使用直接改状态或 `satisfyRequirement()` |
| 211 | LEGACY | `[LEGACY] fantasy-adventure normal route reaches the captain ending through legal local events` | 种子 1、local 本地驱动、合法事件选择 11 回合到达“佣兵团的旗帜”；不使用直接改状态或 `satisfyRequirement()` |

### 2.3 兼容测试：`src/p3-1-b-compatibility.test.ts`

| 行号 | 分类 | 测试名称 | 保护的具体行为 |
|---:|---|---|---|
| 136 | COMPAT | `[COMPAT] fixed legacy four-stat save without runId or worldSnapshot loads with derived identity` | 固定 legacy JSON：`version:1`、四维、无 `runId`、无 `worldSnapshot`；读取为 version 2、`runId` 派生为 `cultivation:42:3:local`、四维/阶段/flag 保留、无快照 |
| 154 | COMPAT | `[COMPAT] a session can load the legacy save and fill a builtin snapshot without crashing` | 同一固定旧档经 `GameSession` 加载：不崩、保留 `runId`、补齐 builtin 快照（contentVersion 1）、保留四维和 realmIndex 1 |
| 175 | COMPAT | `[COMPAT] fixed schema v1 world card imports with legacy defaults and preserved content` | 固定 schema v1 JSON 导入为 schema 2/contentVersion 1，id/realms/initialStats/事件效果保留，默认四属性定义存在，可编译 |
| 190 | COMPAT | `[COMPAT] fixed schema v2 world card exports and reimports to the same canonical card` | 固定 schema v2 JSON 导入后 `JSON.stringify` 导出再导入，规范化对象深度相等；contentVersion 4、initialStats 与 setStage 效果保留 |
| 203 | COMPAT | `[COMPAT] fixed-stat talent and equipment data in a legacy meta archive still loads and applies` | 固定 legacy meta JSON（version 1、sword-bone ★2、azure-sword）读取为 version 2；携带后初始四维变为 84/35/60/50 |
| 225 | COMPAT | `[COMPAT] a custom-world snapshot restores its old attributes and stage despite card edits` | 自定义世界卡改名为新版属性/初始值后，旧存档通过快照仍恢复旧属性标签、旧 initialStats/contentVersion 4、已推进的 realmIndex 1 和旧四维 68/39/49/59 |

## 3. 已有测试覆盖与未重复测试的理由

以下行为已有充分覆盖，本轮没有重复编写或只补了更精确的独立期望：

| 行为 | 既有测试/文件 | 本轮处理 |
|---|---|---|
| 都市与西幻拒绝修仙突破 | `src/p2-worlds.test.ts` 的 `non-cultivation worlds reject the cultivation breakthrough path` | 不重复；本报告引用既有测试 |
| 本地意图解析与自由行动判定基础 | `src/free-action.test.ts` 的 `local action parser classifies common intents`、`free action adjudication is deterministic for a seed and records a roll` | 保留既有覆盖；本轮新增精确种子/期望值与 exact outcome |
| 规则条件、隐藏结局满足路径 | `src/world-rules.test.ts` 的 `checkRequirement enforces realm, flags and stats`、`hidden ending reincarnation triggers on health 0 with high mindset` | 本轮不重复满足路径，新增初始状态不满足与正常路线满足 |
| 社会层级和倍率 | `src/society.test.ts` 的 `social standing scales from powerless to world-shaking`、`same event effect has no visible effect for a mortal but big impact for a high-ranking player` | 保留既有；本轮补充非修仙世界阶段耦合的显式历史行为 |
| 评级风格、等级和确定性 | `src/ranking.test.ts` 的 `cultivation ascension gets S rank with xian title`、`rank is deterministic for the same seed` | 本轮新增固定输入的精确 score/title |
| 天赋/装备携带和上限 | `src/talents.test.ts` 的 `loadout carries talents and equipment into the next run`、`loadout caps carried talents at three` | 保留既有；本轮新增独立数值、组合顺序和裁剪结果 |
| 旧版奖励 meta 迁移 | `src/p1-meta.test.ts` 的 `legacy meta migrates pendingReward/runKey and claimedRunKeys` | 本轮新增带固定属性天赋/装备实例的 legacy meta JSON |
| 旧 save 与旧世界卡导入 | `src/architecture.test.ts`、`src/p2-world-card.test.ts` | 既有测试多由当前版本状态构造；本轮改用独立固定 JSON 夹具并补充 export/reimport |
| 快照冻结 | `src/p2-snapshot.test.ts` 的编辑/删除自定义卡、缺快照旧档 | 本轮新增属性与成长阶段一致性，并走 `resolveScenario` 应用解析路径 |
| 完整跨局奖励链路 | `src/p2-worlds.test.ts` 的两个 `complete start -> action -> ending -> reward -> next run` | 既有链路使用 `satisfyRequirement()` 直接满足条件；本轮用正常事件链补上成功结局路线 |

## 4. 正常路线可达性验证结果

### 4.1 方法

为了使用固定种子且不直接修改人物属性、成长阶段、flags、traits 或结局，路线测试使用公开接口：

```text
createGame(scenario, 'local', seed)
  → LocalDriver.presentTurn(state, scenario) 抽当前合法事件
  → 根据事件 ID / 当前四维选择合法 choice
  → applyChoice(state, choice, nextRngState, scenario)
```

没有导入 `satisfyRequirement()`；没有 prepare 回调；没有直接给 `characters.player` 赋值。`GameSession.start()` 不接受 seed 参数，因此本轮使用 `createGame` + `LocalDriver` + `applyChoice` 的同一本地驱动/引擎路径完成固定种子验证。

### 4.2 都市浮沉

- 种子：`1`
- 回合数：`7`
- 路线：
  `urban-dinner:join → urban-overtime:stay → urban-review:apply → urban-restructure:stay → urban-lead:take → urban-overtime:stay → urban-partner:accept`
- 最终状态：
  - status：`ended`
  - ending：`【合伙人之路】你成为新团队合伙人，终于在这座城市拥有自己的一席之地。`
  - realmIndex：`3`
  - stats：`health 55 / spirit 45 / comprehension 60 / mindset 54`
  - secret flag：`secret:urban-partner-ending`
- 结果：**可达**；未被直接状态修改或夹具跳过。

### 4.3 边陲佣兵

- 种子：`1`
- 回合数：`11`
- 路线：
  `fantasy-patrol:track → fantasy-ruins:enter → fantasy-trial:pass → fantasy-oath-break:refuse → fantasy-captain:accept → fantasy-patrol:track → quiet-interlude:rest → fantasy-patrol:report → quiet-interlude:rest → fantasy-patrol:report → fantasy-legend:lead`
- 最终状态：
  - status：`ended`
  - ending：`【佣兵团的旗帜】你接过旧旗，成为边陲佣兵团的新团长。远方还有无数条路等着你。`
  - realmIndex：`3`
  - stats：`health 71 / spirit 52 / comprehension 51 / mindset 60`
  - secret flag：`secret:fantasy-captain-ending`
- 结果：**可达**；未被直接状态修改或夹具跳过。

### 4.4 搜索范围与失败记录

- 使用种子 `1` 起搜索，两个世界均在种子 `1` 得到上述路线。
- 没有因无法找到路线而淘汰的种子，也没有使用非正常路线的 fallback。
- 只验证了各世界的一个成功隐藏结局（urban partner、fantasy captain）；`urban-exit-ending`、`fantasy-oath-ending` 的正常路线未验证，不能据此声称“所有隐藏结局可达”。
- 结论边界：**证明成功结局路线在固定种子下可达**；不证明替代结局可达，也不证明正常路线不受未来内容修改影响。

## 5. 发现的缺陷及复现证据

本轮正式测试 22 项全部通过，没有新增失败测试。以下复现确认了 P3.1-A 已记录的 A-04/A-05/A-06，而不是新缺陷；A-09 的路线覆盖本轮已补齐。

### 5.1 A-04：内置修仙快照只有 ID/版本，旧内置存档不能冻结原始内容

复现代码：

```ts
const oldScenario = { ...cultivationScenario, title: '旧版修仙' };
const oldState = createGame(oldScenario, 'local', 1);
saveGame(storage, 'save', oldState);
const session = new GameSession({
  storage, saveKey: 'save', initialWorldId: 'cultivation',
  resolveScenario, createDriver: () => new LocalDriver(),
});
assert.equal(session.getScenario().title, '旧版修仙'); // 实际会失败：得到当前内置标题
```

实际输出：

```text
snapshot {"schemaVersion":2,"contentVersion":1,"source":"builtin","scenarioId":"cultivation"}
created title 旧版修仙 restored title 缥缈仙途
```

代码位置：`src/core/world-module.ts:421-436` 的 builtin 分支；`src/scenarios/registry.ts:18-22` 的 cultivation 无 `card`；`src/ui/world-editor.ts:30-32` 返回当前 builtin。`contentVersion` 固定为 1，没有模块内容。**未修复**；不纳入正式通过测试集。

### 5.2 A-05：无效快照被静默丢弃，随后无警告回退到当前世界

复现代码：

```ts
const state = createGame(cultivationScenario, 'local', 1);
const invalidState = {
  ...state,
  worldSnapshot: { schemaVersion: 2, contentVersion: 1, source: 'card', scenarioId: 'cultivation' },
};
const saved = saveGame(storage, 'save', invalidState);
const loaded = loadGameResult(storage, 'save');
const session = new GameSession({
  storage, saveKey: 'save', initialWorldId: 'cultivation',
  resolveScenario, createDriver: () => new LocalDriver(),
});
assert.match(session.getSnapshot().warning, /回退|损坏/); // 实际会失败：warning 为空
```

实际输出：

```text
save invalid snapshot { ok: true }
loaded status ok snapshot undefined
session warning "" filled snapshot {
  schemaVersion: 2,
  contentVersion: 1,
  source: 'builtin',
  scenarioId: 'cultivation'
}
```

代码位置：`src/core/save.ts:241,267` 丢弃无效快照；`src/core/world-module.ts:440-467` 解码失败返回 undefined；`src/core/session.ts:54-62` 用当前场景补齐；`src/ui/world-editor.ts:25-45` 无提示回退。**未修复**；不纳入正式通过测试集。

### 5.3 A-06：API 生成事件绕过本地事件池 `minRealm` 门槛

复现代码：

```ts
const gated = {
  ...cultivationScenario,
  eventPool: [{
    id: 'gated-event', title: '后期事件', weight: 1, minRealm: 1,
    narration: '只有后期才应出现。',
    choices: [
      { id: 'go', label: '前进', outcomeText: '前进。', effect: {} },
      { id: 'stop', label: '停下', outcomeText: '停下。', effect: {} },
    ],
  }],
};
const api = new ApiDriver({
  baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm',
  fetchImpl: async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      title: 'API 生成后期事件', narration: '模型在初始阶段返回了后期事件。',
      choices: [
        { label: '接受', outcomeText: '你接受了。', effect: {} },
        { label: '拒绝', outcomeText: '你拒绝了。', effect: {} },
      ],
    }) } }],
  }), { status: 200 }),
});
const state = createGame(gated, 'api', 1);
const localAtRealm0 = await new LocalDriver().presentTurn(state, gated);
const apiAtRealm0 = await api.presentTurn(state, gated);
assert.equal(apiAtRealm0.presentation.title, '后期事件'); // 实际不会：API 仍生成自己的事件
```

实际输出：

```text
local at realm0 quiet-interlude
api at realm0 API 生成后期事件 eventId undefined
```

代码位置：`src/core/local-driver.ts:17-27` 的 `minRealm`/flag/requirement 过滤只在本地事件池；`src/core/api-driver.ts:173-181` 直接返回模型场景；`src/core/engine.ts:82-104` 的 `applyChoice` 只检查选择属于 pending，不重查事件池条件。**未修复**；不纳入正式通过测试集。

### 5.4 A-09：正常路线缺口已补上（成功结局）

P3.1-A 曾指出 `p2-worlds.test.ts` 使用 `satisfyRequirement()`，不能证明正常路线。本轮新增 `[LEGACY] urban-life normal route...` 与 `[LEGACY] fantasy-adventure normal route...`，通过真实本地事件链分别到达“合伙人之路”和“佣兵团的旗帜”。这两个成功的隐藏结局路线已由正式测试保护；替代结局仍未覆盖。

## 6. 未覆盖事项及原因

- **A-04/A-05/A-06 的失败断言未纳入正式测试集**：这些是已确认但未修复的缺陷，按要求保留复现代码与真实输出，不降低测试标准、不用异常吞噬掩盖。生产修复不在 P3.1-B 范围。
- **替代结局路线未验证**：只验证 urban 的 partner 结局和 fantasy 的 captain 结局；`urban-exit-ending`、`fantasy-oath-ending` 没有正常路线测试。未验证不等于不可达。
- **非修仙世界拒绝突破未新增测试**：`src/p2-worlds.test.ts` 已有充分断言；报告已注明。
- **跨世界天赋/装备映射未覆盖**：本轮只验证固定四键在当前局外的兼容和计算；P3.1-A A-07/A-08 的跨世界映射、局外面板标签仍属后续阶段。
- **真实 AI 服务未调用**：按要求不访问网络；API 覆盖只使用内存 mock，且 A-06 已用 mock 复现。
- **没有生产代码修复、数值平衡调整、世界内容调整或 P3.1-C 工作**。

## 7. 后续重构必须保留的行为契约

`[CONTRACT]` 正式测试（5 项）：

1. 属性值始终落在 0–100 的闭区间；正负效果都通过统一选择结算入口裁剪。
2. 现有修仙世界突破成功/失败的具体效果、阶段变化、寿命变化和日志语义；至少旧世界兼容映射必须保留。
3. `setStage` 对成长阶段的设置和状态/时间线可观察结果。
4. 三个内置世界初始状态不会自动满足隐藏结局；隐藏结局条件不得在开局被误触发。

同时，本轮 `[COMPAT]` 6 项是旧数据与协议的兼容基线：旧四维单局存档、缺 `runId`/`worldSnapshot`、schema v1/v2 世界卡、旧版天赋/装备 meta、固定旧 JSON 夹具都必须继续可读/可迁移；旧存档四维值和 realmIndex 必须保留。

明确标记为 `[LEGACY]`、不应被当成永久架构承诺的行为：

- 三个内置世界当前四维 key/初始值/标签；
- 固定四维上的自由行动规则、事件效果、天赋/装备携带和跨规则计算；
- `minRealm`/`realmIndex` 与事件、社会倍率、评级之间的耦合；
- 当前固定评分公式和精确称号；
- 当前内置世界的内容路线与事件顺序。

后续若获批准改变这些行为，应同步调整对应 `[LEGACY]` 测试，并在世界卡 `contentVersion`/协议迁移和用户存档迁移中明确记录；不得无解释地改动。

## 8. 真实测试与构建输出

### 8.1 基线

```text
tests 122
pass 122
fail 0
duration_ms 2070.311926
npm_test_exit=0

✓ 34 modules transformed.
✓ built in 165ms
npm_build_exit=0
```

### 8.2 本轮新增测试后

```text
$ npm test
ℹ tests 144
ℹ suites 0
ℹ pass 144
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1752.178697
npm_test_exit=0

$ npm run build
> tsc && vite build
vite v8.4.4 building client environment for production...
✓ 34 modules transformed.
dist-web/index.html                   0.43 kB │ gzip:  0.32 kB
dist-web/assets/index-CgKRBpvx.css   12.22 kB │ gzip:  3.31 kB
dist-web/assets/index-ltB3xphY.js   179.59 kB │ gzip:  64.58 kB
✓ built in 305ms
npm_build_exit=0
```

`npm test` 与 `npm run build` 均退出码 `0`；原有 122 项测试全部保留并通过，新增 22 项全部通过。最终提交前还会执行 `git diff --check`、`git status --short`、`git diff --stat`，确保仅新增允许的 4 个文件。
