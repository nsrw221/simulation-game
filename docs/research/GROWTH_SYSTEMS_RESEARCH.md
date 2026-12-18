# 修仙成长系统开源项目调研：动态容量、突破判定与失败恢复

- 日期：2026-12-19
- 执行：DSH / Pepper（DeepSeek Harness，运行模型 `deepseek-flash`；本端无可靠余额、重置时间或计费读数）
- 调研基线：`integration/companion-scenes`，提交 `fdc21db804f3997b8d9b053632a64be2c0db9050`
- 任务：`tybx7s`。只新增本文件，不修改 `src/`、`package.json`、产品版本、存档、世界卡或既有文档。
- 外部资料：2026-12-19 检索并固定到下方提交；只读源码/文档，未安装外部依赖，未执行外部项目代码。
- 既有研究衔接：[REFERENCE_PROJECTS.md](../REFERENCE_PROJECTS.md) 已审计 thousand-lives、SillyTavern、cultivation-world-simulator；本报告不重复展开，只检索新的 GitHub 项目，补充制作人新指示涉及的动态容量、独立修为、突破多维判定与加权随机、失败扣寿元和灵力。

## 1. 结论摘要

1. **没有找到“直接取消全部上限”的修仙/放置游戏。** 成熟一些的做法是把容量绑在境界、阶段或世界规则上：AeonVale 用逐阶段容量表（生命上限 `100…250`，体魄阈值 `100_000…2_200_000`）；setube 用当前境界的修炼成本与收益推导弹性的灵力容量；Diershij 在突破成功后把 `MaxQi` 与 `MaxSpiritualPower` 乘 `1.5`。同时，气运、状态修正、好感、概率等有界指标仍单独限制，不随成长属性一起放大。
2. **突破应拆成“硬门槛 + 多维判定 + 单次随机”。** Diershij 的公式是 `基础成功率 × 积累度 × 功法品质 × 资源加成 × 心境 × 运气`，并夹在 `[5%, 80%]`；XianTu 用主/副/辅属性权重 `0.5/0.3/0.2` 加气运幸运点；Yuumi 只用双资源门槛且没有随机；AeonVale 用阶段、意志、体魄、耐力、伤势、压力共同决定可承受区间。共同点是判定维度不止一项，随机只负责最后结果，不能由文案或模型决定数值。
3. **随机必须可复现。** AeonVale 有完整的 `Rng`（Mulberry32、`weighted`、`fork`、快照恢复）和金轨迹回放测试。反面例子是 Diershij 的服务直接使用 `rand.Float64`、XianTu 的判定默认 `Math.random`；它们能说明机制，但不应照搬其随机接线。本项目必须沿用 `state.rngState`，一次突破只消耗一次突破骰，刷新和读档不能重抽。
4. **失败惩罚不能只有单一数值，也不能制造死亡螺旋。** Diershij 失败会扣修为进度、给冷却、扣心境并以 30% 概率受伤；AeonVale 用伤势上限、濒死拦截、寿元每日消耗与突破延寿；XianTu 明确写了伤病只取最重一项、修正限制在 `-10～+15`，理由正是“叠满后下一次判定几乎必败，会一路输到死”。本项目在加入“失败扣寿元和灵力”时，应同时提供可自愈的恢复周，不用付费物品也能继续，且不要把旧的气血/心性惩罚全部叠加回来。
5. **存档必须按规则版本隔离。** setube 在写入前按声明字段归一化并做类型校验；XianTu 有显式 V3 存档结构和旧根键迁移检测；AeonVale 用固定种子的逐步哈希回放检查状态漂移。本项目当前的 `save.ts` 解码仍以 `clampStat` 限制到 100，且 [stat-capacity.ts](../../src/core/stat-capacity.ts) 默认容量就是 100。动态容量一旦超过 100、加入独立修为或恢复状态，就必须先获批新的规则/存档版本；旧局保持旧语义，不能靠“加载后悄悄改成新规则”迁移。
6. **建议先选保守档（本文档 A 档）落地前两境。** 复用 [CULTIVATION_REVIEW.md](../CULTIVATION_REVIEW.md) §3 已提出的修为/基础灵力/闭关周/恢复周候选，只增加：按境界的成长属性容量、失败时额外扣寿元和灵力、受种子控制的突破骰。确认前所有容量仍为 100，不启用任何新参数。

## 2. 当前工程与制作人新指示对照

### 2.1 已有容量入口

[stat-capacity.ts](../../src/core/stat-capacity.ts) 已在 `fdc21db` 中接入：

- `statCapacity(state, character, key)` 和 `clampGrowthStat(state, character, key, value)` 是成长属性的统一入口。
- `Scenario.statCapacity` 是仅代码侧的钩子，不进入世界卡、快照或存档；`state` 只需要 `scenarioId` 与可选 `worldSnapshot`。
- 目前没有内置世界实现该钩子，`DEFAULT_STAT_CAPACITY = 100`；好感、关系、天下指标、判定概率不经过这个入口。
- [save.ts](../../src/core/save.ts) 的 `decodeStats()` 仍使用旧 `clampStat()`（100 上限），初始人物生成 [character-gen.ts](../../src/core/character-gen.ts) 也仍使用无世界上下文的钳制。因此动态容量超过 100 前，必须先做获批的存档协议与初始生成衔接。

### 2.2 现有突破

[engine.ts](../../src/core/engine.ts) 的 `resolveBreakthrough` 当前是：

```ts
const chance = Math.min(0.95, 0.35 + player.stats.comprehension * 0.004 + player.stats.mindset * 0.003);
player.stats.spirit -= 30;
// 成功：realmIndex++、寿元 +30、气血 +20
// 失败：气血 -15、心性 -5
```

特点与缺口：

- 没有独立修为字段，也没有修为达标门槛；只要灵力达到 30 就能尝试。
- 概率只读取悟性、心性，没有准备度、世界规则、伤势、时间等维度；上限 95%，没有显式下限。
- 没有闭关耗时，也没有失败状态或恢复周；手动 `attemptBreakthrough` 可反复点，只受灵力与概率限制。
- 失败惩罚没有寿元和灵力追加扣除；成功/失败的效果通过 `clampGrowthStat` 写入四维属性，但 `health` 与 `mindset` 的现有惩罚与制作人新指示“失败扣寿元、灵力”的关系尚未裁决。

### 2.3 与新指示的差距

制作人本次指示（`room/xrcic` 2026-12-19）：更新产品小版本；加入独立修为；突破条件加入多维判定与加权随机；失败恢复扣除寿元、灵力作为惩罚；动态容量由 DSH 调研后交审核，再决定推进方向并落实。

| 维度 | 当前/旧候选 | 需要补齐 |
|---|---|---|
| 成长属性容量 | 统一入口存在，但所有世界固定 100；旧审查稿仍写“灵力沿用 0–100” | 按世界/境界/角色计算的容量，同时保留有界指标 |
| 修为 | 无独立字段；看海和手动都靠行动效果堆属性 | 当前境独立修为、整数余量、升境清零/不跨境预存 |
| 突破条件 | 灵力 ≥30 + 悟性/心性概率；无准备、耗時、伤势门槛 | 修为达标、准备、灵力、状态/伤势、恢复状态、时间归一 |
| 随机 | 单次 `nextRandom`，但只用于当前二属性公式 | 多维加权概率 + 单次种子骰 + 可复现/回放；禁止刷新重抽 |
| 失败 | 灵力 −30、气血 −15、心性 −5 | 追加寿元/灵力成本；恢复周与可继续路线；避免死亡螺旋 |
| 存档 | `WorldState` v2；解码限制 100；无修为/恢复字段 | 经批准的新规则/存档版本；旧局旧义；旧待选冻结 |

## 3. 外部项目与固定证据

### 3.1 仓库清单

| 项目 | 固定提交 | 许可证 | 本次重点 |
|---|---|---|---|
| [Rethymus/AeonVale](https://github.com/Rethymus/AeonVale) | [`5e590b0`](https://github.com/Rethymus/AeonVale/tree/5e590b031f40f3bf466e184ed27ad8c58071a435)（2026-11-02） | MIT | 阶段容量表、准备度区间、确定性 RNG、金轨迹回放 |
| [qianye60/XianTu](https://github.com/qianye60/XianTu) | [`5fac133`](https://github.com/qianye60/XianTu/tree/5fac133eb50d3e898410c21427c5b356517c8ec1)（2026-12-08） | 自定义非商业许可 | 多维加权属性、幸运点、状态修正上限、V3 存档迁移 |
| [setube/vue-idle-xiuxian](https://github.com/setube/vue-idle-xiuxian) | [`7669bba`](https://github.com/setube/vue-idle-xiuxian/tree/7669bba9b1ce4bc585e01e318cece556d1089f5a)（2026-11-26） | MIT | 由境界经济推导灵力容量、批量边界、旧档归一化 |
| [yuumideng/xiuxian](https://github.com/yuumideng/xiuxian) | [`04214c2`](https://github.com/yuumideng/xiuxian/tree/04214c2212c5c84912ffbb5c285995c676c50f91)（2025-11-03） | 未找到许可证文件 | 修为/战斗经验双门槛、手动突破、离线上限、成长公式 |
| [xiuxianxiuxianxiuxian/diershij](https://github.com/xiuxianxiuxianxiuxian/diershij) | [`1a22838`](https://github.com/xiuxianxiuxianxiuxian/diershij/tree/1a22838b4e0a298007ebe85b2d3baff6d2c639f3)（2026-05-25） | GPL-3.0（GitHub 元数据） | 显式突破概率公式、失败惩罚、修炼效率境界衰减 |

> 以上均为公开仓库；许可证仅用于说明能否复用。本报告只做机制比较，不把外部代码复制进本项目。XianTu、Yuumi、Diershij 的限制性/缺失许可证意味着只能独立实现同类机制。

### 3.2 动态属性容量与存档迁移

#### AeonVale：逐阶段容量表 + 派生容量

- `player.stageMaxHp` 直接列出 7 个阶段的生命上限：[`stageMaxHp: [100, 110, 125, 145, 170, 200, 250]`](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/params.ts#L343-L355)。
- 体魄容量也是数组：[`foundationCap: [100_000, 200_000, 400_000, 700_000, 1_100_000, 1_600_000, 2_200_000]`](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/params.ts#L356-L374)。`cultivationStageCaps()` 再按阶段取阈值并派生耐力/意志：[`endurance = floor(bodyFoundation * 0.55)`、`willpower = floor(bodyFoundation * 0.4)`](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/cultivation-run/progression.ts#L58-L69)。
- 同一份参数还固定了 `lifespanStartDays: 840`、`lifespanDailyLoss: 1`、`lifespanBreakthroughGain: 180`、`injuryCap: 100`：[params.ts](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/params.ts#L371-L379)。这是“成长容量放开、限界指标仍有界”的典型拆分。
- 设计文档另给出 `StageQiCap = round(BaseQiCap * GrowthFactor^(stage-1))`，默认 100/1.8，数值序列也是 100/200/400/700/1100/1600/2200：[09-progression-system.md](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/docs/09-progression-system.md#L53-L63)。**实现注意：代码已经用显式数组，文档仍用公式，两者应只留一个权威来源。**

#### setube/vue-idle-xiuxian：容量由境界经济推导

- 灵力容量不是常量，而是按当前境界的修炼成本、收益和修为上限计算：

```ts
effectiveSpiritCap(): number {
  const cost = getCultivationCost(this.level)
  const gain = getCultivationGain(this.level)
  const needed = cost * Math.ceil(this.maxCultivation / gain)
  return Math.min(Number.MAX_VALUE, Math.max(100, needed) * (1 + (this.effectBonuses.spiritCap ?? 0)))
}
```

见 [player.ts L219-L225](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/stores/player.ts#L219-L225)。`gainSpirit()` 再用这个容量钳制：[同文件 L416-L423](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/stores/player.ts#L416-L423)。

- 境界成本/收益是 `floor(10 * 1.5^(level-1))`、`max(1, floor(1.2^(level-1) * rate))`，见 [cultivation.ts L18-L30](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/utils/cultivation.ts#L18-L30)；批量修炼还有 `MAX_CULTIVATION_BATCH = 100_000`、次数/灵力安全检查与显式拒绝，见 [L41-L58](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/utils/cultivation.ts#L41-L58)。
- 存档在写入前按“默认状态声明的字段”逐项接收，进行有限数/类型/数组校验，并合并属性、去重解锁列表：[save.ts normalizePlayerData L88-L149](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/stores/save.ts#L88-L149)。这比按文本猜测字段更适合旧档兼容。
- 但它的 `Math.min(Number.MAX_VALUE, ...)` 相当于几乎没有软上限，效果加成也能继续放大容量；这是“动态但近似无界”的反例，不能直接照搬。

#### XianTu：属性合成与显式存档版本

- 属性分先天/后天，合成规则是 `有效值 = 先天 × 0.7 + 后天 × 0.3`：[judgement.ts L92-L102](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L92-L102)；装备对后天的提升在 [attributeCalculation.ts L18-L69](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/attributeCalculation.ts#L18-L69) 归一。
- 其存档 V3 明确分成元数据/角色/社交/世界/系统五域，并写有版本号 3、角色属性、寿元当前/上限、世界卡数据等：[save-schema.md L1-L44](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/docs/save-schema.md#L1-L44)。旧根键（状态、角色基础信息、修行状态等）在 [saveMigration.ts L124-L148](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/saveMigration.ts#L124-L148) 中显式列出，而不是静默丢弃。
- XianTu 的有界字段值得借鉴：气运先夹到 `0–10` 后再产生幸运区间，见 [`luckyRange` L120-L131](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L120-L131)；状态修正夹在 `-10～+15`，且伤病只取最重一项，见 [`statusModifier` L155-L185](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L155-L185)。

#### 其余两个项目的容量做法与风险

- Yuumi 的修为与战斗经验需求随境界和等级指数增长，修炼速度按 `A × (1+加成) × 吸收效率 × (1+倍率)` 增长，文档参数直接给出“境界系数 20 → 128 亿/秒”的指数增长：[GROWTH_RATE_SYSTEM.md L7-L24](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/docs/GROWTH_RATE_SYSTEM.md#L7-L24)。它只把离线收益封顶 24 小时（[gameState.js L325-L335](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/src/store/gameState.js#L325-L335)），属性本身没有软/硬上限，容易出现数值失控。
- Diershij 成功突破时直接把 `MaxQi`、`MaxSpiritualPower` 乘以 1.5，并把寿元改为新境界寿命：[operation.go L701-L710](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/game-server/internal/service/operation.go#L701-L710)。说明“容量按境界缩放”可行，但需要上限、软上限和可解释的成长率，否则后期会只剩指数膨胀。

**可迁移结论：**

1. 容量用**世界规则配置 + 境界表/公式**决定，只对四个成长属性 `health/spirit/comprehension/mindset` 生效；好感、关系、天下指标、概率等仍走各自的有界规则。
2. 容量值 >100 必须随新规则版本和新存档版本启用；旧修仙局继续旧规则，都市、西幻、自定义卡继续 100。不能只改 `DEFAULT_STAT_CAPACITY` 就发布。
3. 硬上限是底线，建议在容量 70% 之后对**正向成长**加线性或指数递减，负向惩罚不缩放；否则高境界只是把 100 墙换成 300 墙。外部项目多为硬上限，这一层是本项目需要自己验证的设计。
4. 用单一权威数据源保存容量表或公式，避免出现 AeonVale 那种“文档公式 vs 代码数组”分叉。

### 3.3 突破多维判定与加权随机

#### Diershij：显式概率公式、境界基准与夹取

源码注释直接写出公式与各因子（[breakthrough_rule.go L48-L62](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/breakthrough_rule.go#L48-L62)）：

```text
prob = base_rate × accumulation × method_quality × resource × mental × luck
result ∈ [minProbability, maxProbability]
```

- `baseSuccessRateByRealm` 从练气 `0.60` 逐境降到渡劫 `0.01`；`maxAccumulationFactor = 1.5`；默认概率夹取 `[0.05, 0.80]`：[breakthrough_rule.go L18-L35](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/breakthrough_rule.go#L18-L35)。
- 输入包含目标境界、已修炼时间、标准所需时间、功法品质、资源加成、心境、运气：[L37-L46](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/breakthrough_rule.go#L37-L46)。`luckFactor` 在运气 0–100 时为 0.75–1.25：[L90-L91](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/breakthrough_rule.go#L90-L91)。
- 修炼效率也用乘法拆维度：`rate = base × 灵地 × 功法匹配 × 境界衰减 × 心境 × (1-衰老惩罚)`，其中境界衰减是 `1/(1+realm_level×0.2)`：[cultivation_efficiency_rule.go L31-L61](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/cultivation_efficiency_rule.go#L31-L61)。这比无条件线性叠加属性更能表达“越到高处越难”。
- **接线核验的两点教训**：`RequiredTime` 在 RPC 请求里没有单独字段，服务端固定传 `100.0`，而突破门槛又要求 `CultivationProgress >= 100`，使 `accumulation` 在合法尝试时基本恒为 1.5 上限([heavenly_dao.go L98-L110](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/heavenly_dao.go#L98-L110)、[operation.go L598-L609](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/game-server/internal/service/operation.go#L598-L609))；接入时必须检查每个“维度”在合法区间内真的会变化，否则只是装饰。另该服务的 `OperationService.ExecuteBreakthrough` 可接收 `randFloat`，但 `DefaultRand()` 实际返回 `rand.Float64`([operation_service.go L142-L174](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/operation_service.go#L142-L174)、[L261-L264](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/operation_service.go#L261-L264))，没有证据显示可按种子复现。
- 另一个细节：最低概率 `0.05` 高于渡劫基准 `0.01`，所以 `base = 0.01` 在夹取后至少为 5%；这正是“基础值 + 下限”需要联合标定的原因。

#### XianTu：主/副/辅权重 + 随机幸运点

[judgement.ts L1-L9](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L1-L9) 写明：

```text
有效属性 = 先天 × 0.7 + 后天 × 0.3
属性加权 = 主 × 0.5 + 副 × 0.3 + 辅 × 0.2
基础值 = 底子 10 + 属性加权 + 境界加成
判定值 = 基础值 + 幸运点 + 环境修正 + 状态修正
```

- 各行动类型有固定主/副/辅权重；例如“突破”“修炼”都是 `悟性 ×0.5 + 灵性 ×0.3 + 心性 ×0.2`，而战斗走根骨/灵性/气运：[TYPE_WEIGHTS L24-L36](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L24-L36)。
- 境界加成按阶递增，超出表后每阶再 `+12`：[L44-L45](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L44-L45)、[L108-L114](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L108-L114)。
- 随机性只加在“幸运点”上，且气运先夹到 0–10，再映射为有限区间：[L116-L132](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L116-L132)。`rollLuckyPoints` 允许注入 `random()`，但默认是 `Math.random`，进入本项目时必须换成可复现的 `nextRandom`。
- 判定档位不是固定 10/20/35，而是从基础值派生（简单=基础-6，普通=基础，困难=+3…）：[L187-L211](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L187-L211)。这说明“难度随角色成长”与“多维权重”可以共存。

#### Yuumi / setube：硬门槛与防无限循环

- Yuumi 的 `canBreakthrough` 同时要求修为与战斗经验都达到当前境界需求：[gameState.js L122-L127](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/src/store/gameState.js#L122-L127)；突破按钮在条件不足时禁用，点击一次只执行一次突破（[PlayerCard.vue L93-L101](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/src/components/PlayerCard.vue#L93-L101)、[L197-L208](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/src/components/PlayerCard.vue#L197-L208)）。**注意：仓库的 [BREAKTHROUGH_SYSTEM.md L142-L154](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/docs/BREAKTHROUGH_SYSTEM.md#L142-L154) 仍描述旧的“最多连破 100 次”，与当前组件代码不一致；这再次说明不能用旧文档替代代码核验。**
- Yuumi 的突破没有随机成功/失败，只是双资源门槛；它适合证明“多资源门槛”和“按钮防误触”，不能回答“加权随机”。
- setube 的批量修炼通过 `MAX_CULTIVATION_BATCH = 100_000` 限制单次循环次数并拒绝异常大目标（[cultivation.ts L41-L58](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/utils/cultivation.ts#L41-L58)），突破则在修为达到上限时直接升级（[player.ts L425-L460](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/stores/player.ts#L425-L460)）。它可借鉴的是“批量必须有上限”，不是概率公式。

#### AeonVale：准备度窗口 + 可复现随机

- 突破前通过 `deriveTribulationPreparation()` 将阶段、意志、体魄、耐力、伤势、压力合成为 `minTemperingPower`、`maxSurvivablePower` 与“甜区” `[sweetSpotMinPower, sweetSpotMaxPower]`：[preparation.ts L70-L95](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/cultivation-run/preparation.ts#L70-L95)。这证明“准备度”可以作为多维判定的一部分，而不是只提示“材料够不够”。
- 项目自带 `Rng` 类：Mulberry32、`nextInt/floatRange/chance/pick`、按权重抽样的 `weighted()`、可序列化快照/恢复和独立子流 `fork()`：[rng.ts L1-L107](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/core/rng.ts#L1-L107)。注释明确“所有游戏随机必须经此 Rng，禁止 Math.random() 进入 sim 层”。
- 其金轨迹回放测试固定 seed 输入脚本，逐步状态哈希必须与 fixture 一致：[cultivation-golden.replay.test.ts L10-L40](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/tests/replay/cultivation-golden.replay.test.ts#L10-L40)。这为本项目“同种子、同操作、同结果”的验收提供了直接模板。

**可迁移结论：**

1. 先做**硬门槛**（境界未满、独立修为达标、必备准备完成、灵力达到尝试费用、健康/伤势允许、不在恢复状态），再做**加权概率**；不要用文案或 API 返回值决定突破结果。
2. 概率因子要可解释、可预览、可测试。建议保留 Diershij 的夹取思想与 XianTu 的主/副权重表达式，但所有属性项按当前容量归一化，避免动态容量变大后概率自动变成必成。
3. 随机用现有 `state.rngState`，一次确认只消耗一次突破骰；结果写入时间线/存档后不再重抽。AeonVale 的确定性回放和场景冻结值得直接借用测试方法。
4. 防连点三层：UI 忙碌/不可用状态、`GameSession` 事务锁与幂等提交、游戏内“手动一次一次”而不是隐式连破。Yuumi 的连破循环在旧文档中存在、当前代码已移除，正好说明不要保留两个版本的行为。

### 3.4 失败惩罚与恢复

#### Diershij：多层惩罚与冷却字段

`CalculateFailurePenalty()` 返回（[breakthrough_rule.go L102-L128](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/breakthrough_rule.go#L102-L128)）：

```text
ProgressLoss: 10%
CooldownHours: 24 × realm_level
MentalDamage: 20
InjuryProb: 30%，InjurySeverity: half_hp
```

失败时服务层确实把修为进度按比例扣除、扣心境、返回冷却与惩罚字段：[operation.go L660-L684](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/game-server/internal/service/operation.go#L660-L684)。但我在固定提交的业务路径中没有看到对 `cooldown_hours` 的再次拦截；只能确认规则“返回了冷却”，不能声称已防连点。Diershij 也没有寿元/灵力的额外失败扣减，不能直接满足制作人的新要求，但它的“分层失败成本”值得借鉴。

#### AeonVale：伤势上限、濒死与寿命账本

- 天劫结算把伤势夹在 `[0, injuryCap=100]`，并区分 `breakthrough/ascended/insufficient/death-prevented/death`；失败/濒死并不总是直接删档或永久失去进度：[tribulation-settlement.ts L114-L177](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/cultivation-run/tribulation-settlement.ts#L114-L177)。结算函数还用 `ok/error` 原子拒绝非法输入，拒绝时不改写状态（[L96-L113](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/cultivation-run/tribulation-settlement.ts#L96-L113)）。
- 寿元有 `lifespanStartDays: 840`、每日消耗 `1`、成功突破 `+180` 天的明账：[params.ts L371-L373](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/params.ts#L371-L373)。说明“失败扣寿元 + 成功延寿”可以同时存在，但必须配套重算寿终率与结局。
- 设计文档另有走火入魔/降半阶的失败讨论，以及按阶段分级的死亡与“回退存档 + 软损失”讨论：[09-progression-system.md L188-L198](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/docs/09-progression-system.md#L188-L198)、[§8 L312-L344](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/docs/09-progression-system.md#L312-L344)。这说明恢复路径和终局体验需要一起设计。

#### XianTu：明确的反死亡螺旋设计

- `statusModifier()` 的注释是直白的因果提醒：**“伤病只取最重的一项，不叠加：受伤后减值叠满，下一次判定几乎必败，会一路输到死。”** 实现上将气血/灵气/神识合并为最多一个伤势减值，状态修正最终限制在 `[-10, +15]`：[judgement.ts L155-L185](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L155-L185)。这是本项目设计“失败 → 恢复”时最值得直接吸收的一条约束。

**可迁移结论：**

1. 失败惩罚建议**独立、可预览、可累加但不能没有边**：尝试费用先行；失败再追加寿元损失与灵力损失；恢复期间只禁止再次突破，不禁止普通行动。
2. 旧的失败惩罚 `health -15`、`mindset -5` 与新增寿元/灵力属于不同规则层。建议在新方案中**替换**旧惩罚，或至少不要默认同时叠加；否则失败一次可能同时掉三四个系统，造成 XianTu 注释所说的死亡螺旋。
3. 恢复要能无资源完成（静养/自修即可），道具只能加速不能成为唯一出路；恢复开始、周数、解除和来源应可存档/读档，不可靠刷新消除。先验炼气/筑基两段，再扩展三境之后。
4. 寿元扣减后统一走现有 `checkEnding` 与寿元规则，避免负数/半结算状态；保存前保证状态自洽。

## 4. 对本项目可落地的候选方案

### 4.1 共享机制（三档都不变）

- **修为**：在新规则版本的单局状态里增加当前境独立修为字段，按 `CULTIVATION_REVIEW §3` 的 1/4 单位、跨周累计与升境清零处理；旧局和旧待选不写入该字段。
- **突破门槛**：目标境界未满；当前境修为达标；必备准备完成；灵力够付尝试费用；气血至少 25（沿用审查值）；不在恢复状态；世界规则允许突破。任何一条不满足都要给出可执行替代路线。
- **概率**：境界基础把握（下表）+ 悟性/心性按容量的归一化修正（合计限 ±8 个百分点）+ 可选巩固（4 周 +8 个百分点）；用单次 `nextRandom` 判定。具体权重沿用审查候选：悟性偏离每点 0.15 个百分点、心性每点 0.10 个百分点，但改用“属性值/容量”归一，避免动态容量把成功率无意义推满。
- **失败**：尝试的灵力费用已经支付；失败再追加灵力与寿元惩罚（下表）并进入恢复周。恢复期间允许普通行动；无额外道具也能自愈。权重失败类型是否加入留给制作人决定；若加入，建议用同一次骰子的剩余区间映射，不额外消耗随机数。
- **容量**：只改变四项成长属性；`affinity`/关系、`society` 两项、判定概率 0–1、行动掷骰、`sanitizeEffect` 单次 ±20 等保持原边界。其他世界和自定义卡默认容量 100。
- **存档与版本**：新增修为、恢复、规则版本等字段前先获批新存档/规则版本；旧档按旧规则读取；容量表或公式不得放进世界卡 JSON 或快照；当前 `save.ts` 的 100 钳制在获批前不改。

### 4.2 三档候选参数

下表是**待审核的候选，不是已经验证的平衡值**。三档共用上面的机制；只改变容量、成功率区间、失败追加惩罚和恢复周。修为需求、基础灵力、闭关周和必备训练沿用 [CULTIVATION_REVIEW.md](../CULTIVATION_REVIEW.md) §3：修为 12/48/96/192/384；基础灵力 15/22/28/34/40；闭关周 1/4/8/12/24。

**容量表（四项成长属性，按境界下标 0–5）**

| 境界 | A 保守试点 | B 标准成长 | C 高成长风险 |
|---|---:|---:|---:|
| 凡人 0 | 100 | 100 | 100 |
| 炼气 1 | 110 | 120 | 140 |
| 筑基 2 | 125 | 150 | 180 |
| 金丹 3 | 145 | 190 | 240 |
| 元婴 4 | 170 | 240 | 320 |
| 化神 5 | 200 | 300 | 420 |

- 建议统一设置软上限起点为容量的 70%；超过后对正向增益按剩余容量比例递减，负向效果不缩放；硬上限仍由 `statCapacity` 最终钳制。若制作人更重视最小改动，也可以先“只用硬上限、软上限系数设为 100%”。
- 容量由修身世界的代码侧规则提供，其他世界与自定义卡没有该规则时保持 100。容量 `>100` 必须配合获批的存档版本，不能直接放宽现有解码。

**突破成功率（按目标境界 炼气/筑基/金丹/元婴/化神）**

| 档位 | 基础把握 | 概率夹取 |
|---|---|---|
| A 保守试点 | 85% / 78% / 72% / 66% / 60% | 25%–95% |
| B 标准成长 | 80% / 72% / 64% / 56% / 48% | 20%–90% |
| C 高成长风险 | 75% / 65% / 55% / 45% / 35% | 10%–85% |

A 档直接沿用审查候选；B/C 是更强的风险/回报取向。最终概率必须是容量归一化后的多维结果，并在确认按钮前展示各分项与上下限，不能只显示一个最终数字。

**失败追加成本（目标境界 炼气/筑基/金丹/元婴/化神）**

| 档位 | 追加灵力 | 追加寿元（年） | 恢复周 |
|---|---|---|---|
| A 保守试点 | 1 / 2 / 3 / 4 / 5 | 1 / 2 / 3 / 4 / 5 | 1 / 4 / 8 / 12 / 24 |
| B 标准成长 | 2 / 4 / 6 / 8 / 10 | 2 / 4 / 6 / 8 / 10 | 2 / 6 / 10 / 16 / 30 |
| C 高成长风险 | 4 / 7 / 10 / 14 / 18 | 3 / 6 / 10 / 15 / 22 | 3 / 8 / 14 / 22 / 40 |

- “追加”区别于尝试已经支付的灵力；失败后灵力最低为 0，寿元惩罚扣减后统一走寿元/结局规则。寿元与恢复是否允许被外援/丹药缩短、是否允许失败寿终，需要制作人明示。
- 成功后的 `气血 +20`、`寿元 +30` 是否保留，建议先用审查候选的“保留作对照”方式重算寿终率后再定；与失败扣寿元同时存在时不能凭直觉直接叠加。

**失败类型加权（可选，不进首轮必须项）**

如果希望“加权随机”不仅体现为成功率、也体现为不同失败后果，可在同一次掷骰确定失败后，用 `(roll - p) / (1 - p)` 作为 0–1 的剩余随机量，按权重选择恢复类型，例如“气息紊乱 60% / 经脉损伤 30% / 心魔 10%”，不额外抽第二个随机数。权重和恢复差异必须先给出可验证的结算表，再启用。

### 4.3 建议采用顺序

1. **先确认 A 档与规则/存档版本隔离方案**，尤其确认失败寿元/灵力上限、恢复周是否允许多档、旧气血/心性惩罚是否删除。制作人确认前不启用数值。
2. 先只在**新开的修仙局**实现独立修为、硬门槛、单次种子突破与失败恢复；所有旧局、旧待选、都市/西幻/自定义卡保持原语义。
3. 用固定种子验证炼气、筑基两段；再决定是否扩展到后三境以及 B/C 档。
4. 最后再接界面预览、看海、自由行动“突破”意图和 API 约束，避免先在叙事层许诺不存在的规则。

## 5. 兼容性风险与验证边界

| 风险 | 证据/原因 | 建议缓解 |
|---|---|---|
| 旧档截断 | 当前 `save.ts` 的 `decodeStats` 仍 `clampStat` 到 100；动态容量超过 100 后读档会截断；另有未并入的日级时钟 v3 分支，不能抢占同一版本号 | 新规则版本 + 新存档版本；旧 v1/v2 解码保持 100；不自动迁移旧局；不认识的格式保留原档并拒写；v3 命名与日期推进先评审 |
| 旧局规则漂移 | `Scenario.statCapacity` 是代码侧钩子；若直接修改正式场景，旧局加载后会立刻用新容量/新概率 | 旧局标记规则版本并使用旧规则；新规则只对新修仙局启用；在测试中同时跑旧/新规则 |
| 时间单位不一致 | 审查指出当前月/季/年推进会重置周次；闭关、恢复、修为都以周计 | 统一周为权威单位或引入经评审的日期推进接口；月/季/年按 1/4/12/48 周换算且保留余数；禁止两个权威时钟 |
| 随机不可复现 | Diershij 使用 `rand.Float64`、XianTu 默认 `Math.random`；本项目已有可种子化 `state.rngState` | 突破只调用一次 `nextRandom`，失败类型复用同一次掷骰余量；禁止刷新/读档/API 重抽；固定种子与哈希回放测试 |
| 防连点缺口 | 旧版文档与当前 Yuumi 组件行为不一致；仅禁用按钮不够 | UI 忙碌/确认、`GameSession` 单事务锁、已结算尝试的幂等标记、恢复周期间规则层拒绝；不提供隐式连破 |
| 多维概率难以说明 | 乘法因子、夹取与容量归一化若不拆项，玩家无法预判 | 预检返回各维度分项、最终概率、消耗、耗时与失败代价；同一函数供 UI/手动/看海/自由行动调用 |
| 死亡螺旋 | XianTu 注释明确说明伤势修正叠加会导致“一路输到死” | 失败只给有限恢复周，不禁止普通行动；伤势修正取最重不叠加；保留无资源自愈路径；旧 health/mindset 惩罚不与新寿元/灵力默认叠加 |
| API/自由行动绕过 | API 可返回效果；自由行动有独立的判定路径，看海会自动选择 | API 只能使用已有 `sanitizeEffect` 单次 ±20 与 `canAcceptApiEffect` 守卫；不能写修为/恢复/容量；自由行动与手动共用只读预检和提交重验 |
| 其他世界被误伤 | 当前 `stat-capacity.ts` 是全局入口，钩子尚未在任何场景启用 | 只为新修仙规则注册；都市/西幻/自定义卡无钩子即 100；`WorldModule`/世界卡 JSON 不新增字段 |
| 基线/测试期望改变 | 现有 320 项测试、1600 局成长基线与首年压力脚本使用旧突破/容量 | 旧规则测试和旧基线保留；新规则另建基线、种子和对照脚本，不把旧哈希当新规则验收 |
| 外部代码许可证 | AeonVale/setube 为 MIT；XianTu 为非商业自定义许可；Yuumi 无许可证文件；Diershij 为 GPL-3.0 | 不复制外部实现；只保留事实性机制比较和短摘录，独立实现；若未来复用 MIT 代码需保留许可声明并评估本项目许可证缺口 |

**验证建议（实现任务时执行，本调研未执行任何新规则）：**

- 单元契约：容量表/软上限边界、四维属性与有界指标的隔离、非有限值、失败灵力/寿元下限、恢复状态在存读档后的保持、旧待选不重抽。
- 突破规则：概率上下限、各维度单调性、一次尝试恰好一次 RNG、刷新/读档/API 不重抽、自动模式与手动模式结算一致、旧规则哈希不变。
- 时间：四个 `TimeUnit` 下同一套成本按周换算后的耗时/恢复一致；月末/季末/年末的周余量不丢失。
- 真实路径：手动炼气→筑基、看海相同种子、旧档读取、都市/西幻/自定义卡、浏览器双端试玩；失败后静养恢复再成功。
- 数值：按 [GROWTH_COST_MODEL.md](../GROWTH_COST_MODEL.md) 的成本模型口径对比 A/B/C，统计到达年龄、闭关与恢复耗时、尝试/失败、灵力实收实支、寿终率；在结果出来前不宣称任何档位“已平衡”。

## 6. 需制作人确认的问题

1. 容量是否四项成长属性共用同一张境界表，还是先只放开悟性/心性、保持气血/灵力为 0–100？前者更符合“成长型属性”整体口径，后者对战斗/事件冲击更小。
2. 是否接受“硬上限 + 70% 后正向收益递减”的软上限；还是首轮只用硬上限？
3. 选择 A/B/C 哪一档（本报告建议先 A）？失败追加寿元与灵力的数量、恢复周倍数是否以此为准？
4. 失败是否删除旧的 `health -15 / mindset -5`，还是保留为失败类型的一部分？寿元扣减是否可直接触发寿终？
5. 是否将“失败类型加权”纳入首轮，还是只落实成功率的多维加权随机？若纳入，权重是否采用 60/30/10 的示例？
6. 新规则/存档版本是否允许修改 `save.ts`、允许新开修仙局使用三字段（独立修为、恢复状态、规则版本）？旧修仙局是否永远保持旧规则至结束？
7. 产品小版本号、实际实现分支和发布窗口由制作人与整合人决定；本报告不改版本号。

## 7. 参考资料

外部链接均固定到上表提交；GitHub 行号以抓取日页面为准。

- AeonVale：[仓库](https://github.com/Rethymus/AeonVale) · [参数](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/params.ts#L343-L379) · [准备度](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/cultivation-run/preparation.ts#L70-L95) · [突破结算](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/cultivation-run/tribulation-settlement.ts#L96-L177) · [RNG](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/src/sim/core/rng.ts#L1-L107) · [许可证](https://github.com/Rethymus/AeonVale/blob/5e590b031f40f3bf466e184ed27ad8c58071a435/LICENSE)
- XianTu：[仓库](https://github.com/qianye60/XianTu) · [判定](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/judgement.ts#L1-L211) · [存档迁移](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/src/utils/saveMigration.ts#L124-L148) · [V3 存档说明](https://github.com/qianye60/XianTu/blob/5fac133eb50d3e898410c21427c5b356517c8ec1/docs/save-schema.md#L1-L44)
- setube/vue-idle-xiuxian：[仓库](https://github.com/setube/vue-idle-xiuxian) · [境界表](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/plugins/realm.ts#L3-L87) · [灵力容量](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/stores/player.ts#L219-L225) · [修炼批量](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/utils/cultivation.ts#L18-L58) · [存档归一化](https://github.com/setube/vue-idle-xiuxian/blob/7669bba9b1ce4bc585e01e318cece556d1089f5a/src/stores/save.ts#L88-L149)
- Yuumi：[仓库](https://github.com/yuumideng/xiuxian) · [突破门槛](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/src/store/gameState.js#L122-L127) · [手动突破](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/src/components/PlayerCard.vue#L93-L101) · [成长公式](https://github.com/yuumideng/xiuxian/blob/04214c2212c5c84912ffbb5c285995c676c50f91/docs/GROWTH_RATE_SYSTEM.md#L7-L24)
- Diershij：[仓库](https://github.com/xiuxianxiuxianxiuxian/diershij) · [突破概率](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/breakthrough_rule.go#L18-L128) · [突破执行](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/game-server/internal/service/operation.go#L598-L710) · [修炼效率](https://github.com/xiuxianxiuxianxiuxian/diershij/blob/1a22838b4e0a298007ebe85b2d3baff6d2c639f3/server/heavenly-dao/internal/service/cultivation_efficiency_rule.go#L31-L61)
- 项目内：[CULTIVATION_REVIEW.md](../CULTIVATION_REVIEW.md) · [GROWTH_COST_MODEL.md](../GROWTH_COST_MODEL.md) · [REFERENCE_PROJECTS.md](../REFERENCE_PROJECTS.md) · [stat-capacity.ts](../../src/core/stat-capacity.ts) · [engine.ts](../../src/core/engine.ts) · [ARCHITECTURE.md](../ARCHITECTURE.md)
