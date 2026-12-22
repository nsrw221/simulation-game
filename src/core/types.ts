export type GameMode = 'local' | 'api';

export type TimeUnit = 'week' | 'month' | 'quarter' | 'year';

export interface SocietyMetrics {
  /** 秩序：0–100 */
  stability: number;
  /** 民生：0–100 */
  prosperity: number;
}

/** 一次行动/事件对天下局势产生的实际影响记录。 */
export interface SocialImpact {
  rankIndex: number;
  rankName: string;
  multiplier: number;
  changes: Partial<SocietyMetrics>;
  summary: string;
}

/** 自由行动的分类：规则层据此决定判定属性、难度和后果。 */
export type ActionCategory = 'cultivate' | 'explore' | 'social' | 'fight' | 'travel' | 'rest' | 'other';

export interface ActionIntent {
  /** 玩家原始输入。 */
  text: string;
  actionType: ActionCategory;
  target?: string;
  approach: string;
}

export type ActionOutcome = 'success' | 'partial' | 'failure';

/** 规则层记录的判定过程，可复盘、可校验。 */
export interface ActionCheck {
  stat: keyof Stats;
  chance: number;
  roll: number;
  outcome: ActionOutcome;
  reasons: string[];
}

export interface ActionRecord {
  text: string;
  intent: ActionIntent;
  check: ActionCheck;
  source: GameMode;
}

export interface ActionResolution {
  intent: ActionIntent;
  allowed: boolean;
  check: ActionCheck;
  effect: ChoiceEffect;
  summary: string;
}

/** 统一的选项/分支前置条件：本地与 API 共用。 */
export interface ChoiceRequirement {
  minRealm?: number;
  maxRealm?: number;
  minAge?: number;
  maxAge?: number;
  /** 仅当角色气血归零（已死）时满足。 */
  dead?: boolean;
  stats?: Partial<Stats>;
  /** 触发所需的最低天下指标。 */
  society?: Partial<SocietyMetrics>;
  requiredFlags?: string[];
  excludedFlags?: string[];
  requiredTraits?: string[];
}

/** 世界观硬约束：禁止特定标记/关键词，除非满足前置条件。 */
export interface WorldConstraint {
  id: string;
  description: string;
  forbiddenFlags?: string[];
  forbiddenKeywords?: string[];
  unless?: ChoiceRequirement;
  penalty?: ChoiceEffect;
  message: string;
}

export interface WorldRules {
  taboo?: string[];
  constraints: WorldConstraint[];
}

export interface HiddenBranch {
  id: string;
  title: string;
  narration: string;
  requirement: ChoiceRequirement;
  reward: ChoiceEffect;
  rankBonus?: number;
  secretTitle?: string;
  /** 'immediate' 表示条件达成即迎来隐藏结局。 */
  ending?: 'immediate';
}

/** 角色四维成长属性：下界 0；上界由世界与角色的统一容量入口决定。 */
export interface Stats {
  /** 气血：归零则陨落 */
  health: number;
  /** 灵力：修炼与斗法消耗 */
  spirit: number;
  /** 悟性：影响突破与机缘 */
  comprehension: number;
  /** 心性：影响走火入魔与抉择判定 */
  mindset: number;
}

export type StatKey = keyof Stats;

export interface AttributeDef {
  key: StatKey;
  label: string;
  description?: string;
}

export interface Character {
  id: string;
  name: string;
  age: number;
  lifespan: number;
  /** 境界下标，对应 Scenario.realms */
  realmIndex: number;
  stats: Stats;
  traits: string[];
  memory: string[];
  /** 同行者的目标、对玩家的好感（0–100）和本年动向。 */
  goal?: string;
  affinity?: number;
  lastAction?: string;
  /** 最近一次动向发生的年份，供界面展示。 */
  lastActionYear?: number;
  /** 同行者之间的关系值（0–100），键为其他角色 ID。 */
  relationships?: Record<string, number>;
}

/** 单局存档结构版本：1/2 旧结构，3 预留日级时钟分支，4 成长新规则；读档层另拒绝未知版本。 */
export type WorldStateVersion = 2 | 4 | 6;

export type LifeGoalStatus = 'available' | 'pursuing' | 'cooldown' | 'expired' | 'locked' | 'achieved';
export interface LifeGoal {
  id: string;
  status: LifeGoalStatus;
  since: number;
  due?: number;
  reason?: string;
}

/** v6 内部存档。禁止把资源指令作为世界卡或模型效果导入。 */

/** M2.2 contract=2 / urban-v2 新增结构化对象;全部 JSON 纯数据,默认空数组。 */
export type LifeOpportunityStatus = 'qualifying'|'declined'|'offered'|'accepted'|'deferred'|'expired'|'missed'|'resolved';
export interface LifeOpportunity {
  id: string; goalId: string; stage: string; status: LifeOpportunityStatus;
  since: number; windowTurns: number; windowLeft: number; qualifiedWait: number;
  seenTurn?: number; causeIds: string[];
}
export interface LifeCompetition {
  id: string; opportunityId: string; actorIds: string[]; criteria: string[];
  outcome?: 'player'|'other-actor'|'failed'|'abandoned'; reason?: string; causeIds: string[];
}
export interface LifeOutcome {
  id: string; routeId: 'career'|'stable'|'independent';
  competitionId?: string; result: 'achieved'|'partial'|'failed'|'abandoned';
  factIds: string[]; causeIds: string[];
}
export interface LifeEvaluation {
  routeId: 'career'|'stable'|'independent';
  initiated: boolean; completion: number;
  factIds: string[]; causeIds: string[];
  rank: 'S'|'A'|'B'|'C'|'D'; rewardTier: 'S'|'A'|'B'|'C'|'D';
}
export interface LifeCauseChange { path: string; before: number|string|boolean; after: number|string|boolean }
export interface LifeCauseRecord {
  id: string; turn: number; eventId?: string; choiceId?: string; actorId?: string;
  kind: 'choice'|'state'|'npc'|'opportunity'|'outcome';
  change: LifeCauseChange[]; result?: string; causeIds: string[];
  visibility: 'public'|'rumor'|'hidden';
}
export interface LifeNpcPlan {
  npcId: string; goalId: string; planId: string;
  stage: number; progress: number; dueTurn: number;
  outcome?: 'achieved'|'settled'|'drifted'; causeIds: string[];
}

export interface LifeState {
  contract: 1 | 2;
  catalog: 'urban-v1' | 'urban-v2';
  stories: boolean;
  goals: LifeGoal[];
  cash: number;
  debt: number;
  items: Record<string, number>;
  commitments: string[];
  work: 'normal' | 'overwork' | 'resting' | 'suspended';
  until?: number;
  history: { turn: number; eventId: string; choiceId: string }[];
  /** contract=2 新增,默认空数组;contract=1 旧档缺省。 */
  opportunities?: LifeOpportunity[];
  competitions?: LifeCompetition[];
  outcomes?: LifeOutcome[];
  evaluations?: LifeEvaluation[];
  causes?: LifeCauseRecord[];
  npcPlans?: LifeNpcPlan[];
}

export interface LifeCommand {
  runId: string;
  turn: number;
  eventId: string;
  choiceId: string;
}
export interface LifeOffer {
  id: string;
  label: string;
  needs: string[];
  costs: string[];
  risks: string[];
  goals: string[];
  blocked?: string;
}
export type LifeCheck = { ok: true } | { ok: false; reason: string };
export type LifeResult = { ok: true; state: WorldState } | { ok: false; reason: string };

export interface LifeRules {
  /** 在推进后的副本上重评资格，普通事件与主动选择共用。 */
  afterTurn?(next: WorldState): void;
  decodeLife(raw: unknown, turn: number): LifeState | null;
  offers(state: Readonly<WorldState>): LifeOffer[];
  check(state: Readonly<WorldState>, cmd: LifeCommand): LifeCheck;
  resolve(state: Readonly<WorldState>, cmd: LifeCommand): LifeResult;
  summary(state: Readonly<WorldState>): string[];
}

/** 成长规则显式标记；规则分支只认此标记，不靠存档版本数字猜测。 */
export type GrowthRulesVersion = 'v2';

export type GrowthRecoveryKind = 'qi' | 'meridian' | 'heart';

export interface GrowthRecovery {
  kind: GrowthRecoveryKind;
  /** 剩余恢复周数（整数，>=1）；归零时清空恢复状态。 */
  remainingWeeks: number;
}

/** 新规则修仙局专用成长状态；旧 v1/v2 档不写此字段。 */
export interface GrowthState {
  /** 当前境独立修为，内部以 1/4 周为单位（整数，0..当前境需求）。 */
  cultivation: number;
  /** 当前境首次专修后完成该境准备记录。 */
  prepared: boolean;
  /** 当前境是否已做过一次 4 周巩固。 */
  consolidated: boolean;
  /** 吐纳回灵周期中尚未结算的完整周数（0..3）。 */
  breathWeeks: number;
  /** 突破失败后的恢复状态；无恢复则不存在。 */
  recovery?: GrowthRecovery;
}

/** 选项结算效果：规则层统一钳制数值范围，防止失控 */
export interface ChoiceEffect {
  stats?: Partial<Stats>;
  lifespan?: number;
  addMemory?: string;
  setFlag?: string;
  setFlags?: string[];
  /** 事件的社会影响基数，由规则按玩家社会层级缩放后落到天下指标。 */
  society?: Partial<SocietyMetrics>;
  /** 对具体同行者的影响。 */
  npcEffects?: NpcEffect[];
  /** 按世界卡成长阶段推进到指定下标；普通选择与隐藏分支共用。 */
  setStage?: number;
}

export interface NpcEffect {
  npcId: string;
  affinity?: number;
  memory?: string;
  lastAction?: string;
}

export interface Choice {
  id: string;
  eventId?: string;
  label: string;
  effect: ChoiceEffect;
  outcomeText: string;
}

/**
 * 事件组合条件。条件只读取状态、不修改状态。
 *
 * npcPresent / npcAbsent 仅表示已声明的非玩家 NPC 是否在当前局 characters 中在册且存活
 * （按 isCharacterDead 判断，可参与），不表示与玩家处于同一物理地点。
 * eventOccurred 只在 state.timeline 保留的已结算记录中找到证据时匹配；历史缺失时失败关闭。
 */
export type EventPredicate =
  | { op: 'all' | 'any'; nodes: EventPredicate[] }
  | { op: 'hasFlag' | 'notFlag'; flag: string }
  | { op: 'npcPresent' | 'npcAbsent'; npcId: string }
  | { op: 'npcAffinityGte' | 'npcAffinityLte'; npcId: string; value: number }
  | { op: 'statGte' | 'statLte'; stat: StatKey; value: number }
  | { op: 'stageGte' | 'stageLte'; value: number }
  | { op: 'turnGte'; value: number }
  | { op: 'eventOccurred'; eventId: string };

/** 情境插槽内的一个变体；条件在事件进入候选池前匹配，不修改游戏状态。 */
export interface EventVariant {
  id: string;
  priority: number;
  fallback?: boolean;
  condition?: EventPredicate;
  bodyOverride?: string;
  bodyAppend?: string;
  extraChoices?: Choice[];
  hideChoiceIds?: string[];
}

/**
 * 情境插槽。exclusive 表示槽内最多选择一个匹配变体；
 * 不同插槽的匹配结果可以叠加。仅内部样例启用。
 */
export interface EventSlot {
  id: string;
  priority: number;
  exclusive: boolean;
  variants: EventVariant[];
}

export interface ScenarioEvent {
  id: string;
  title: string;
  narration: string;
  weight: number;
  minRealm?: number;
  requiredFlag?: string;
  excludedFlag?: string;
  once?: boolean;
  choices: Choice[];
  /** 额外隐藏触发条件（满足后才进入事件池）。 */
  requirement?: ChoiceRequirement;
  /** 与 requirement 取逻辑与的递归条件；仅内部 schema 启用。 */
  condition?: EventPredicate;
  /** 情境插槽；仅内部 schema 启用。 */
  slots?: EventSlot[];
  /** 结算后须经过的其他回合数，0 仍受原软排重约束。 */
  cooldownTurns?: number;
  /** 不可被 hideChoiceIds 隐藏的基础退出选项；仅内部 schema 启用。 */
  exitChoiceId?: string;
}

export interface TurnPresentation {
  eventId?: string;
  title: string;
  narration: string;
  choices: Choice[];
  source: GameMode;
}

export interface LogEntry {
  turn: number;
  year: number;
  month?: number;
  week?: number;
  text: string;
}

export interface StatDelta {
  key: string;
  label: string;
  delta: number;
}

/** 看海模式时间线条目：记录某一年龄的剧情与属性变化 */
export interface TimelineEntry {
  eventId?: string;
  news?: string[];
  /** 触发的隐藏分支标题。 */
  secret?: string;
  /** 自由行动的判定记录。 */
  action?: ActionRecord;
  /** 本回合对天下局势的影响记录。 */
  social?: SocialImpact;
  year: number;
  age: number;
  month?: number;
  week?: number;
  title: string;
  narration: string;
  outcome?: string;
  deltas: StatDelta[];
}

export interface WorldState {
  version: WorldStateVersion;
  life?: LifeState;
  /** 成长新规则显式标记；仅 version=4 的内置修仙新局写入。 */
  growthRules?: GrowthRulesVersion;
  /** 成长新规则状态；仅带 growthRules 标记的新局存在。 */
  growth?: GrowthState;
  scenarioId: string;
  /** 稳定局标识；旧存档缺少时由读取层按旧 runKey 规则补齐。 */
  runId?: string;
  mode: GameMode;
  autoPlay: boolean;
  paused?: boolean;
  /** 已抽取且已扣过随机步的手动回合。 */
  pending?: TurnPresentation;
  seed: number;
  rngState: number;
  year: number;
  /** 当前月份 1–12；每回合推进一个月，满 12 个月进入下一年。 */
  month?: number;
  /** 当前月份第几周（1–4），周单位推进时使用。 */
  week?: number;
  /** 每次行动推进的时间单位，默认月。 */
  timeUnit?: TimeUnit;
  turn: number;
  characters: Record<string, Character>;
  playerId: string;
  flags: string[];
  log: LogEntry[];
  timeline: TimelineEntry[];
  /** 天下局势指标；旧存档缺省时按 50/50 处理。 */
  society?: SocietyMetrics;
  /** 开局时冻结的世界定义快照；缺失时由场景注册表按 scenarioId 降级补齐。 */
  worldSnapshot?: WorldSnapshot;
  status: 'playing' | 'ended';
  ending?: string;
  endingRank?: {
    rank: 'S' | 'A' | 'B' | 'C' | 'D';
    score: number;
    title: string;
    reason: string;
    /** 隐藏分支带来的额外加分与专属称号。 */
    secretTitle?: string;
    bonus?: number;
  };
}

export type RankStyle = 'ancient' | 'cultivation' | 'fantasy' | 'modern';

export interface Scenario {
  id: string;
  title: string;
  description: string;
  realms: string[];
  /** 社会层级名称，与领域阶段一一对应；缺省沿用 realms。 */
  socialRanks?: string[];
  createInitialState(mode: GameMode, seed: number): WorldState;
  /** 只在内置都市注册表安装，导入卡与快照恢复不安装。 */
  createLifeState?(stories: boolean): LifeState;
  /**
   * 代码侧成长新规则开局钩子（不进入世界卡、快照或存档）。
   * 仅无自定义 worldSnapshot 的内置修仙局提供；需显式 options.growthRules 才启用。
   */
  createGrowthInitialState?(mode: GameMode, seed: number): WorldState;
  /**
   * 代码侧新局样例开关（不进入世界卡、世界快照或存档结构）。
   * 仅新开内置都市局且调用方显式传 createGame options.urbanProjectLive 时启用；
   * 返回的新状态只通过既有 flags 数组携带启用标记。
   */
  enableUrbanProjectLive?(state: WorldState): WorldState;
  /**
   * 代码侧新局涌现事件开关（不进入世界卡、世界快照或存档结构）。
   * 仅新开内置都市/西幻局且调用方显式传 createGame options.storyEvents 时启用；
   * 返回的新状态只通过既有 flags 数组携带启用标记。
   */
  enableStoryEvents?(state: WorldState): WorldState;
  eventPool: ScenarioEvent[];
  /** 只在已复制的工作状态上执行，不向其他剧本隐式添加角色或规则。 */
  evolveYear?(state: WorldState, effect: ChoiceEffect, scenario?: Scenario): string[];
  /**
   * 代码侧的运行时事件准入钩子（不进入世界卡 JSON 或快照）：
   * 用于表达“指定人物必须存活可参与”等纯数据 ChoiceRequirement 无法描述的条件。
   */
  canPresentEvent?(state: WorldState, eventId: string): boolean;
  /**
   * 代码侧 API 原创效果守卫（不进入世界卡 JSON 或快照）：
   * API 原创内容未匹配静态事件时，若效果包含仅本地组合事件才能产生的专属记忆/效果，
   * 返回 false 表示拒绝该 API 内容并回退本地。不得修改状态或消耗随机数。
   */
  canAcceptApiEffect?(state: WorldState, effect: ChoiceEffect): boolean;
  /**
   * 代码侧动态事件原型（不进入世界卡 JSON 或快照）：
   * 返回当前状态下可组合的事件原型（占位内容），由 resolveDynamicEvent 实例化。
   * 无可行参与者/动机时返回空数组，原型不进入事件池。
   */
  buildDynamicEvents?(state: WorldState): ScenarioEvent[];
  /**
   * 将动态事件原型实例化为具体回合：确定性抽取参与者并生成情境化叙事与选项；
   * 返回 undefined 表示该事件按静态池内容处理。pending 持久化实例化结果，读档不重抽。
   */
  resolveDynamicEvent?(
    state: WorldState,
    event: ScenarioEvent,
    rngState: number,
  ): { presentation: TurnPresentation; nextRngState: number } | undefined;
  autoBreakthrough?: boolean;
  /** 结局评级风格：古代谥号 / 道教仙神 / 西幻传奇 / 现代评级。 */
  rankStyle?: RankStyle;
  /** 世界观硬约束与隐藏分支。 */
  worldRules?: WorldRules;
  hiddenBranches?: HiddenBranch[];
  /** 自定义世界观设定：常驻背景 + 关键词触发的世界书 */
  world?: WorldInfoConfig;
  /** 世界卡定义的四维属性；缺省使用修仙兼容默认标签。 */
  attributes?: AttributeDef[];
  /**
   * 代码侧成长属性容量钩子（不进入世界卡、快照或存档）。
   * 仅用于旧 v1/v2 档与尚未接入新规则的世界；内置修仙新规则在统一容量入口使用
   * 代码侧境界表，不依赖世界卡或此钩子。未提供时统一容量入口返回原值 100。
   */
  statCapacity?(
    state: Pick<WorldState, 'scenarioId' | 'worldSnapshot'>,
    character: Character,
    stat: StatKey,
  ): number;
  /** 寿命展示标签；缺省为“寿元”。 */
  lifespanLabel?: string;
  /** 是否允许走引擎通用突破流程；非修仙世界可关闭。 */
  allowBreakthrough?: boolean;
  /** 通过世界卡编译时保留的规范化定义快照。 */
  worldCard?: WorldModule;
  /** 代码侧机会规格(不进入世界卡/快照):每回合结算后同步机会生命周期。 */
  lifeOpportunitySpecs?(state: Readonly<WorldState>): import('./life-opportunity.js').LifeOpportunitySpec[];
  /** 代码侧 NPC 最小自主计划推进(不进入世界卡/快照):回合结算后按结构化计划确定性推进。 */
  advanceLifeNpcs?(state: WorldState): void;
}

/** 自动演化一年的结果：无需玩家选择，直接结算效果 */
export interface AutoTurnResult {
  eventId?: string;
  title: string;
  narration: string;
  outcome?: string;
  effect: ChoiceEffect;
  action?: ActionRecord;
  /** 本地自动回合所选原始选项的标签；纯 API 自动回合没有此项。 */
  label?: string;
}

export interface LoreEntry {
  id: string;
  comment: string;
  keys: string[];
  content: string;
  constant: boolean;
  enabled: boolean;
  order: number;
  probability?: number;
  group?: string;
}

export interface WorldInfoConfig {
  background: string;
  lorebook: LoreEntry[];
}

/**
 * 世界卡解析选项。默认必须保持关闭；仅内部验证/测试显式开启，
 * 不得由外部卡内容或生产导入路径设置。
 */
export interface WorldCardParseOptions {
  allowInternalEventSchema?: boolean;
}

export const WORLD_SCHEMA_VERSION = 2;
export const WORLD_CARD_FORMAT = 'simulation-game/world';

/** 世界卡内的静态 NPC 定义；P2 只提供人物与初始关系，不实现完整自主演化。 */
export interface WorldNpcDef {
  id: string;
  name: string;
  age: number;
  goal: string;
  affinity?: number;
  traits?: string[];
  lastAction?: string;
}

/** 规范化世界卡：schemaVersion 描述协议结构，contentVersion 描述内容修订。 */
export interface WorldModule {
  format?: typeof WORLD_CARD_FORMAT;
  schemaVersion: number;
  contentVersion: number;
  id: string;
  name: string;
  description: string;
  author?: string;
  background: string;
  /** 成长阶段（沿用既有字段名 realms，兼容旧卡）。 */
  realms: string[];
  socialRanks?: string[];
  attributes: AttributeDef[];
  playerName: string;
  initialAge: number;
  initialLifespan: number;
  initialStats: Stats;
  traits: string[];
  lorebook: LoreEntry[];
  eventPool: ScenarioEvent[];
  rankStyle?: RankStyle;
  worldRules?: WorldRules;
  hiddenBranches?: HiddenBranch[];
  startingFlags?: string[];
  allowBreakthrough?: boolean;
  lifespanLabel?: string;
  npcs?: WorldNpcDef[];
  /** 依赖的世界卡 ID；首版只允许依赖内置世界或其他已注册自定义世界。 */
  dependencies?: string[];
  /** 仅读取旧版世界卡时识别，规范化后不再写出。 */
  version?: 1;
}

export interface WorldSnapshot {
  schemaVersion: number;
  contentVersion: number;
  source: 'builtin' | 'card';
  scenarioId: string;
  module?: WorldModule;
  /** 内置世界开局冻结的纯数据内容；旧 builtin 标记缺少该字段时回退当前注册表。 */
  content?: BuiltinWorldContent;
}

/** 内置世界可冻结的纯数据内容：只含白名单字段，不含任何函数或初始状态逻辑。 */
export interface BuiltinWorldContent {
  title: string;
  description: string;
  realms: string[];
  eventPool: ScenarioEvent[];
  worldRules?: WorldRules;
  hiddenBranches?: HiddenBranch[];
  rankStyle?: RankStyle;
  autoBreakthrough?: boolean;
}
