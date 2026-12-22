import {
  enterOverworkInsteadOfEnding, tickLifeWork,
} from './life-runtime.js';
import { bridgeRewardTier, evaluateLifeRoutes, syncLifeOpportunities } from './life-opportunity.js';
import { REST_EVENT_ID } from './life-runtime.js';
import { nextRandom } from './rng.js';
import { evaluateEnding } from './ranking.js';
import { isCharacterDead } from './rules.js';
import { applySocialImpact } from './society.js';
import { clampGrowthStat } from './stat-capacity.js';
import {
  formatDate, MONTHS_PER_YEAR, normalizeMonth, normalizeWeek, TIME_UNIT_WEEKS, WEEKS_PER_MONTH,
  WEEKS_PER_YEAR, weeksUntilNextYear,
} from './time.js';
import { createRandomId } from './talents.js';
import { attributeLabel, lifespanLabel } from './attributes.js';
import { snapshotForScenario } from './world-module.js';
import {
  applyHiddenBranch, applyRulesToChoice, checkRequirement, matchHiddenBranch,
} from './world-rules.js';
import {
  BREATHING_PERIOD_WEEKS, BREATHING_SPIRIT_GAIN, CONSOLIDATION_BONUS, CONSOLIDATION_WEEKS,
  CULTIVATION_NORMAL_GAIN_UNITS_PER_WEEK, CULTIVATION_TRAINING_GAIN_UNITS_PER_WEEK,
  FAILURE_TYPE_WEIGHTS, GROWTH_RULES_VERSION, RECOVERY_LABELS, breakthroughChance,
  breakthroughRetreatWeeks, breakthroughSpiritCost, cultivationRequirementUnits, failureLifespanPenalty,
  failureRecoveryWeeks, failureSpiritPenalty, failureTypeForRoll, formatCultivationWeeks,
  isGrowthRulesState,
} from './growth-rules.js';
import type {
  ActionRecord, AutoTurnResult, Character, Choice, ChoiceEffect, GameMode, GrowthState, Scenario, StatDelta, Stats,
  WorldState,
} from './types.js';
import type { GrowthBreakthroughPreview } from './growth-rules.js';

export { deleteGame, loadGame, loadGameResult, saveGame, type KeyValueStorage } from './save.js';

export interface CreateGameOptions {
  /** 只有显式请求且场景提供代码侧新规则初始状态时才启用；旧局与默认入口保持 v2。 */
  growthRules?: WorldState['growthRules'];
  /** 仅新开内置都市局时显式启用都市项目调整样例；不写入世界卡或存档协议。 */
  urbanProjectLive?: boolean;
  /** 仅新开内置都市/西幻局时显式启用涌现事件库；不写入世界卡或存档协议，旧局忽略。 */
  storyEvents?: boolean;
  /**
   * 仅新开内置都市局且场景提供 createLifeState 钩子时显式启用 Phase 1 人生规则；
   * 以 v6 内部存档承载 life 与 card 模块开局快照,不写入世界卡或外部协议。
   * 禁止与 urbanProjectLive 混开。
   */
  phase1Rules?: boolean;
}

export function createGame(
  scenario: Scenario,
  mode: GameMode,
  seed = Date.now() >>> 0,
  options?: CreateGameOptions,
): WorldState {
  if (options?.phase1Rules === true && options?.urbanProjectLive === true) {
    throw new Error('Phase 1 都市规则禁止与 urbanProjectLive 混开。');
  }
  const growthState = options?.growthRules === GROWTH_RULES_VERSION
    && scenario.createGrowthInitialState !== undefined
    && !scenario.worldCard
    ? scenario.createGrowthInitialState(mode, seed)
    : undefined;
  const initialState = growthState ?? scenario.createInitialState(mode, seed);
  const liveState = options?.urbanProjectLive === true && scenario.enableUrbanProjectLive
    ? scenario.enableUrbanProjectLive(initialState)
    : initialState;
  const state = options?.storyEvents === true && scenario.enableStoryEvents
    ? scenario.enableStoryEvents(liveState)
    : liveState;
  // 仅注册表内置都市实例安装 createLifeState;同名世界卡编译产物无此钩子,无法开启 v6。
  const phase1Eligible = options?.phase1Rules === true
    && scenario.createLifeState !== undefined
    && scenario.id === 'urban-life'
    && scenario.worldCard !== undefined;
  if (phase1Eligible) {
    const withLife: WorldState = {
      ...state,
      version: 6,
      life: scenario.createLifeState!(options?.storyEvents === true),
      runId: state.runId ?? createRandomId('run'),
      worldSnapshot: state.worldSnapshot ?? snapshotForScenario(scenario),
    };
    if (scenario.lifeOpportunitySpecs) {
      syncLifeOpportunities(withLife, scenario.lifeOpportunitySpecs(withLife));
    }
    scenario.advanceLifeNpcs?.(withLife);
    return withLife;
  }
  return {
    ...state,
    runId: state.runId ?? createRandomId('run'),
    worldSnapshot: state.worldSnapshot ?? snapshotForScenario(scenario),
  };
}

export interface GrowthTrainingResult {
  ok: boolean;
  state: WorldState;
  error?: string;
  elapsedWeeks?: number;
  target?: 'prepared' | 'requirement' | 'ended';
  ended?: boolean;
  summary?: string;
}

export interface GrowthTrainingOptions {
  title?: string;
  narration?: string;
  action?: ActionRecord;
}

export interface GrowthConsolidationResult {
  ok: boolean;
  state: WorldState;
  error?: string;
  elapsedWeeks?: number;
  ended?: boolean;
  summary?: string;
}

export interface GrowthBreakthroughResult {
  ok: boolean;
  state: WorldState;
  error?: string;
  success?: boolean;
  ended?: boolean;
  elapsedWeeks?: number;
  summary?: string;
}

function requiredGrowthState(state: WorldState): GrowthState {
  if (!isGrowthRulesState(state) || !state.growth) {
    throw new Error('本局没有成长新规则状态。');
  }
  return state.growth;
}

function growthDateAdvance(state: WorldState, weeks: number): number {
  const month = normalizeMonth(state.month);
  const week = normalizeWeek(state.week);
  const index = (month - 1) * WEEKS_PER_MONTH + (week - 1);
  const total = index + weeks;
  const years = Math.floor(total / WEEKS_PER_YEAR);
  const next = total % WEEKS_PER_YEAR;
  state.year += years;
  state.month = Math.floor(next / WEEKS_PER_MONTH) + 1;
  state.week = next % WEEKS_PER_MONTH + 1;
  return years;
}

function growthProgressForWeeks(
  state: WorldState,
  scenario: Scenario,
  weeks: number,
  cultivationUnitsPerWeek: number,
): void {
  if (weeks <= 0) return;
  const growth = requiredGrowthState(state);
  const player = state.characters[state.playerId];
  const requirement = cultivationRequirementUnits(player.realmIndex);
  if (cultivationUnitsPerWeek > 0 && requirement > 0) {
    growth.cultivation = Math.min(requirement, growth.cultivation + weeks * cultivationUnitsPerWeek);
  }
  if (growth.recovery) {
    const remaining = growth.recovery.remainingWeeks - weeks;
    if (remaining <= 0) delete growth.recovery;
    else growth.recovery.remainingWeeks = remaining;
  }
  growth.breathWeeks += weeks;
  while (growth.breathWeeks >= BREATHING_PERIOD_WEEKS) {
    growth.breathWeeks -= BREATHING_PERIOD_WEEKS;
    player.stats.spirit = clampGrowthStat(
      state, player, 'spirit', player.stats.spirit + BREATHING_SPIRIT_GAIN, scenario,
    );
  }
}

function advanceGrowthDateAndProgress(
  state: WorldState,
  scenario: Scenario,
  weeks: number,
  cultivationUnitsPerWeek: number,
): number {
  const years = growthDateAdvance(state, weeks);
  growthProgressForWeeks(state, scenario, weeks, cultivationUnitsPerWeek);
  return years;
}

function applyGrowthYearRollover(
  state: WorldState,
  scenario: Scenario,
  effect: ChoiceEffect,
  news: string[],
): string | undefined {
  news.push(...(scenario.evolveYear?.(state, effect, scenario) ?? []));
  return applyGrowthHiddenBranch(state, scenario, news);
}

function applyGrowthHiddenBranch(
  state: WorldState,
  scenario: Scenario,
  news: string[],
): string | undefined {
  const branch = matchHiddenBranch(state, scenario);
  let secret: string | undefined;
  if (branch) {
    const applied = applyHiddenBranch(state, branch, scenario);
    secret = branch.title;
    news.push(...applied.news);
    if (branch.reward.society) {
      const branchImpact = applySocialImpact(state, scenario, branch.reward.society);
      if (branchImpact) news.push(branchImpact.summary);
    }
  }
  checkEnding(state, scenario);
  return secret;
}

interface GrowthTimeCarry {
  news: string[];
  secret?: string;
}

/**
 * 新规则动作耗时统一入口：按整周推进日期、吐纳、恢复与年界。
 * 训练/巩固/闭关传入修为累积速率；普通行动在自己的结算里按既有顺序调用更底层函数。
 */
function advanceGrowthActionTime(
  state: WorldState,
  scenario: Scenario,
  weeks: number,
  cultivationUnitsPerWeek: number,
  carry: GrowthTimeCarry,
): { elapsedWeeks: number; ended: boolean } {
  let remaining = Math.max(0, Math.floor(weeks));
  let elapsed = 0;
  while (remaining > 0 && state.status === 'playing') {
    const untilYear = Math.max(1, weeksUntilNextYear(state.month, state.week));
    const chunk = Math.min(remaining, untilYear);
    const years = advanceGrowthDateAndProgress(
      state, scenario, chunk, cultivationUnitsPerWeek,
    );
    elapsed += chunk;
    remaining -= chunk;
    for (let index = 0; index < years && state.status === 'playing'; index += 1) {
      const player = state.characters[state.playerId];
      player.age += 1;
      checkEnding(state, scenario);
      if (state.status !== 'playing') break;
      const secret = applyGrowthYearRollover(state, scenario, {}, carry.news);
      if (secret) carry.secret = secret;
    }
  }
  return { elapsedWeeks: elapsed, ended: state.status !== 'playing' };
}

function addGrowthRecord(
  state: WorldState,
  scenario: Scenario,
  beforePlayer: Character,
  title: string,
  narration: string,
  outcome: string,
  news: string[],
  secret?: string,
  growthDeltas: boolean = false,
  beforeCultivation?: number,
  action?: ActionRecord,
): void {
  const player = state.characters[state.playerId];
  const deltas = changes(beforePlayer, player, scenario);
  if (growthDeltas && beforeCultivation !== undefined && state.growth) {
    const delta = (state.growth.cultivation - beforeCultivation) / 4;
    if (delta !== 0) {
      deltas.push({ key: 'cultivation', label: '修为（周）', delta });
    }
  }
  state.timeline.push({
    year: state.year,
    month: state.month,
    week: state.week,
    age: player.age,
    title,
    narration,
    deltas,
    ...(outcome ? { outcome } : {}),
    ...(news.length ? { news } : {}),
    ...(secret ? { secret } : {}),
    ...(action ? { action } : {}),
  });
  state.log.push({
    turn: state.turn,
    year: state.year,
    month: state.month,
    week: state.week,
    text: `${title}：${outcome || narration}`,
  });
}

/** 只读突破预检；手动/看海/自由行动与 UI 共用，不修改状态、不消耗随机数。 */
export function previewGrowthBreakthrough(
  current: WorldState,
  scenario: Scenario,
): GrowthBreakthroughPreview {
  const growth = requiredGrowthState(current);
  const player = current.characters[current.playerId];
  const maxRealm = Math.max(0, scenario.realms.length - 1);
  const atMax = player.realmIndex >= maxRealm;
  const currentRealmIndex = Math.max(0, player.realmIndex);
  const targetRealmIndex = Math.min(currentRealmIndex + 1, maxRealm);
  const requirement = cultivationRequirementUnits(currentRealmIndex);
  const cost = breakthroughSpiritCost(currentRealmIndex);
  const retreatWeeks = breakthroughRetreatWeeks(currentRealmIndex);
  const chance = breakthroughChance(player, currentRealmIndex, growth.consolidated);
  const worldAllows = scenario.allowBreakthrough !== false;
  const missing: string[] = [];
  if (current.status === 'ended') missing.push('本局已结束');
  if (atMax) missing.push('已至当前世界最高境界');
  if (!worldAllows) missing.push('当前世界不允许突破');
  if (!growth.prepared) missing.push('本境准备尚未完成（完成一次专修）');
  if (requirement > 0 && growth.cultivation < requirement) {
    missing.push(`修为不足（需 ${formatCultivationWeeks(requirement)} 周，当前 ${formatCultivationWeeks(growth.cultivation)} 周）`);
  }
  if (player.stats.spirit < cost) missing.push(`灵力不足（需 ${cost}，当前 ${player.stats.spirit}）`);
  if (player.stats.health < 25) missing.push(`气血不足（需至少 25，当前 ${player.stats.health}）`);
  if (growth.recovery) {
    missing.push(`恢复中：${RECOVERY_LABELS[growth.recovery.kind]}（还需 ${growth.recovery.remainingWeeks} 周）`);
  }
  const failureTypes: GrowthBreakthroughPreview['failure']['types'] = [];
  let previous = 0;
  for (const entry of FAILURE_TYPE_WEIGHTS) {
    failureTypes.push({
      kind: entry.kind,
      label: RECOVERY_LABELS[entry.kind],
      weight: Math.max(0, entry.upTo - previous),
    });
    previous = entry.upTo;
  }
  let consolidationReason: string | undefined;
  if (current.status === 'ended') consolidationReason = '本局已结束';
  else if (atMax) consolidationReason = '已至最高境界';
  else if (!worldAllows) consolidationReason = '当前世界不支持突破';
  else if (!growth.prepared) consolidationReason = '先完成本境准备';
  else if (growth.consolidated) consolidationReason = '本境已巩固';
  const consolidationAvailable = consolidationReason === undefined;
  return {
    rulesVersion: GROWTH_RULES_VERSION,
    ...(current.runId ? { runId: current.runId } : {}),
    turn: current.turn,
    currentRealmName: scenario.realms[currentRealmIndex] ?? '',
    targetRealmName: atMax ? '' : scenario.realms[targetRealmIndex] ?? '',
    targetRealmIndex,
    allowed: missing.length === 0,
    missing,
    cultivation: growth.cultivation,
    cultivationRequired: requirement,
    prepared: growth.prepared,
    consolidated: growth.consolidated,
    spirit: player.stats.spirit,
    spiritCost: cost,
    health: player.stats.health,
    minimumHealth: 25,
    ...(growth.recovery ? {
      recovery: {
        kind: growth.recovery.kind,
        label: RECOVERY_LABELS[growth.recovery.kind],
        remainingWeeks: growth.recovery.remainingWeeks,
      },
    } : {}),
    retreatWeeks,
    chance,
    failure: {
      spiritPenalty: failureSpiritPenalty(currentRealmIndex),
      lifespanPenalty: failureLifespanPenalty(currentRealmIndex),
      recoveryWeeks: failureRecoveryWeeks(currentRealmIndex),
      types: failureTypes,
    },
    consolidation: {
      available: consolidationAvailable,
      weeks: CONSOLIDATION_WEEKS,
      bonus: CONSOLIDATION_BONUS,
      ...(consolidationReason ? { reason: consolidationReason } : {}),
    },
    discardPending: current.pending !== undefined,
    ...(current.pending ? { pendingEventTitle: current.pending.title } : {}),
    worldAllows,
    status: current.status,
  };
}

export function trainGrowth(
  current: WorldState,
  scenario: Scenario,
  options?: GrowthTrainingOptions,
): GrowthTrainingResult {
  if (!isGrowthRulesState(current) || !current.growth) {
    return { ok: false, state: current, error: '本局没有成长新规则状态。' };
  }
  if (current.status === 'ended') return { ok: false, state: current, error: '本局已结束。' };
  const player = current.characters[current.playerId];
  const maxRealm = Math.max(0, scenario.realms.length - 1);
  if (player.realmIndex >= maxRealm) {
    return { ok: false, state: current, error: '已至当前世界最高境界，无需再专修。' };
  }
  const requirement = cultivationRequirementUnits(player.realmIndex);
  let target: 'prepared' | 'requirement';
  let targetWeeks: number;
  if (!current.growth.prepared) {
    target = 'prepared';
    targetWeeks = 1;
  } else if (current.growth.cultivation < requirement) {
    target = 'requirement';
    targetWeeks = Math.ceil(
      (requirement - current.growth.cultivation) / CULTIVATION_TRAINING_GAIN_UNITS_PER_WEEK,
    );
  } else {
    return { ok: false, state: current, error: '本境修为已满且准备完成，可尝试突破。' };
  }
  const state = structuredClone(current);
  const beforePlayer = structuredClone(player);
  const beforeCultivation = current.growth.cultivation;
  delete state.pending;
  state.turn++;
  const carry: GrowthTimeCarry = { news: [] };
  const timed = advanceGrowthActionTime(
    state, scenario, targetWeeks, CULTIVATION_TRAINING_GAIN_UNITS_PER_WEEK, carry,
  );
  let secret = carry.secret;
  const completed = timed.elapsedWeeks === targetWeeks && state.status === 'playing';
  if (completed) {
    requiredGrowthState(state).prepared = true;
    const branchSecret = applyGrowthHiddenBranch(state, scenario, carry.news);
    if (branchSecret) secret = branchSecret;
  }
  const afterGrowth = requiredGrowthState(state);
  const realmName = scenario.realms[player.realmIndex] ?? '';
  let narration: string;
  let outcome: string;
  if (state.status === 'playing') {
    if (target === 'prepared') {
      narration = `你静心专修 ${targetWeeks} 周，完成了${realmName}境的准备记录。`;
      outcome = `修为 ${formatCultivationWeeks(afterGrowth.cultivation)}/${formatCultivationWeeks(requirement)} 周。`;
    } else {
      narration = `你连续专修 ${targetWeeks} 周，将${realmName}境修为推至当前境上限。`;
      outcome = `修为已满（${formatCultivationWeeks(requirement)} 周）。`;
    }
  } else {
    narration = `你专修 ${timed.elapsedWeeks} 周，旅途在${realmName}境中断。`;
    outcome = `计划 ${targetWeeks} 周，实际 ${timed.elapsedWeeks} 周；行动在年界/寿终时停止。`;
  }
  const title = options?.title ?? '专修';
  const displayNarration = options?.narration?.trim() ? options.narration : narration;
  addGrowthRecord(
    state, scenario, beforePlayer, title, displayNarration, outcome, carry.news, secret, true,
    beforeCultivation, options?.action,
  );
  return {
    ok: true,
    state,
    elapsedWeeks: timed.elapsedWeeks,
    target: state.status === 'ended' ? 'ended' : target,
    ended: state.status !== 'playing',
    summary: outcome,
  };
}

export function consolidateGrowth(
  current: WorldState,
  scenario: Scenario,
): GrowthConsolidationResult {
  if (!isGrowthRulesState(current) || !current.growth) {
    return { ok: false, state: current, error: '本局没有成长新规则状态。' };
  }
  if (current.status === 'ended') return { ok: false, state: current, error: '本局已结束。' };
  const player = current.characters[current.playerId];
  if (scenario.allowBreakthrough === false) {
    return { ok: false, state: current, error: '当前世界不支持突破，无需巩固。' };
  }
  if (player.realmIndex >= Math.max(0, scenario.realms.length - 1)) {
    return { ok: false, state: current, error: '已至当前世界最高境界，无需巩固。' };
  }
  if (!current.growth.prepared) {
    return { ok: false, state: current, error: '先完成本境准备，再进行 4 周巩固。' };
  }
  if (current.growth.consolidated) {
    return { ok: false, state: current, error: '本境已经巩固过了，正迎下一次冲击。' };
  }
  const state = structuredClone(current);
  const beforePlayer = structuredClone(player);
  delete state.pending;
  state.turn++;
  const carry: GrowthTimeCarry = { news: [] };
  const timed = advanceGrowthActionTime(state, scenario, CONSOLIDATION_WEEKS, 0, carry);
  let secret = carry.secret;
  const completed = timed.elapsedWeeks === CONSOLIDATION_WEEKS && state.status === 'playing';
  if (completed) {
    requiredGrowthState(state).consolidated = true;
    const branchSecret = applyGrowthHiddenBranch(state, scenario, carry.news);
    if (branchSecret) secret = branchSecret;
  }
  let narration: string;
  let outcome: string;
  if (completed) {
    // 跨年或完成时的属性变化会改变把握；按完成时同一份属性比较巩固前后实际概率。
    const completedPlayer = state.characters[state.playerId];
    const beforeChance = breakthroughChance(completedPlayer, completedPlayer.realmIndex, false).probability;
    const afterChance = breakthroughChance(completedPlayer, completedPlayer.realmIndex, true).probability;
    const gainPoints = Number(((afterChance - beforeChance) * 100).toFixed(1));
    narration = `你静心闭关 ${CONSOLIDATION_WEEKS} 周，完成了本境巩固。`;
    outcome = `本境突破成功把握提升 ${gainPoints} 个百分点。`;
  } else {
    narration = `你闭关巩固 ${timed.elapsedWeeks} 周，旅途在此中断。`;
    outcome = `计划 ${CONSOLIDATION_WEEKS} 周，实际 ${timed.elapsedWeeks} 周；行动在年界/寿终时停止。`;
  }
  addGrowthRecord(
    state, scenario, beforePlayer, '巩固', narration, outcome, carry.news, secret,
  );
  return {
    ok: true,
    state,
    elapsedWeeks: timed.elapsedWeeks,
    ended: state.status !== 'playing',
    summary: outcome,
  };
}

export function commitGrowthBreakthrough(
  current: WorldState,
  scenario: Scenario,
): GrowthBreakthroughResult {
  const preview = previewGrowthBreakthrough(current, scenario);
  if (!preview.allowed) {
    return {
      ok: false,
      state: current,
      error: `突破条件不足：${preview.missing.join('；')}`,
    };
  }
  const state = structuredClone(current);
  const growth = requiredGrowthState(state);
  const player = state.characters[state.playerId];
  const beforePlayer = structuredClone(player);
  const targetRealmName = preview.targetRealmName;
  const targetRealmIndex = preview.targetRealmIndex;
  const successProbability = preview.chance.probability;
  delete state.pending;
  state.turn++;
  player.stats.spirit = Math.max(0, Math.round(player.stats.spirit - preview.spiritCost));
  const carry: GrowthTimeCarry = { news: [] };
  const timed = advanceGrowthActionTime(state, scenario, preview.retreatWeeks, 0, carry);
  let success: boolean | undefined;
  let outcome: string;
  if (state.status !== 'playing') {
    outcome = `你闭关 ${timed.elapsedWeeks} 周冲击${targetRealmName}，未及出关，旅途中断。`;
  } else {
    const { value, nextState } = nextRandom(state.rngState);
    state.rngState = nextState;
    success = value < successProbability;
    if (success) {
      player.realmIndex = targetRealmIndex;
      player.lifespan = Math.max(1, player.lifespan + 30);
      player.stats.health = clampGrowthStat(
        state, player, 'health', player.stats.health + 20, scenario,
      );
      growth.cultivation = 0;
      growth.prepared = false;
      growth.consolidated = false;
      delete growth.recovery;
      checkEnding(state, scenario);
      outcome = `突破成功，踏入${scenario.realms[targetRealmIndex] ?? targetRealmName}，寿元增长 30 年。`;
    } else {
      const kind = failureTypeForRoll(successProbability, value);
      const spiritPenalty = failureSpiritPenalty(player.realmIndex);
      const lifespanPenalty = failureLifespanPenalty(player.realmIndex);
      const recoveryWeeks = failureRecoveryWeeks(player.realmIndex);
      player.stats.spirit = Math.max(0, Math.round(player.stats.spirit - spiritPenalty));
      player.lifespan = Math.max(1, player.lifespan - lifespanPenalty);
      growth.recovery = { kind, remainingWeeks: recoveryWeeks };
      checkEnding(state, scenario);
      outcome = `突破失败（${RECOVERY_LABELS[kind]}）：追加消耗灵力 ${spiritPenalty}、寿元 ${lifespanPenalty} 年，进入 ${recoveryWeeks} 周恢复。`;
    }
  }
  const narration = `你闭关 ${timed.elapsedWeeks} 周，冲击${targetRealmName}。`;
  addGrowthRecord(
    state, scenario, beforePlayer, '闭关突破', narration, outcome, carry.news, carry.secret,
  );
  return {
    ok: true,
    state,
    success,
    ended: state.status !== 'playing',
    elapsedWeeks: timed.elapsedWeeks,
    summary: outcome,
  };
}

export type GrowthAutoAction = 'train' | 'breakthrough' | 'ordinary';

/** 看海/自动推进的成长决策；每个决策只占一步，不附送额外回合。 */
export function decideGrowthAutoAction(state: WorldState, scenario: Scenario): GrowthAutoAction {
  if (!isGrowthRulesState(state) || !state.growth || state.status !== 'playing') return 'ordinary';
  const player = state.characters[state.playerId];
  if (player.realmIndex >= Math.max(0, scenario.realms.length - 1)) return 'ordinary';
  if (state.growth.recovery) return 'ordinary';
  const requirement = cultivationRequirementUnits(player.realmIndex);
  if (!state.growth.prepared || state.growth.cultivation < requirement) return 'train';
  return previewGrowthBreakthrough(state, scenario).allowed ? 'breakthrough' : 'ordinary';
}

const statKeys = ['health', 'spirit', 'comprehension', 'mindset'] as const;

function dateLabel(state: WorldState): string {
  return formatDate(state.year, normalizeMonth(state.month), normalizeWeek(state.week), state.timeUnit);
}

/** 比较本次推进的净变化，涵盖事件、同行者援助、突破和数值上限。 */
export function changes(before: Character, after: Character, scenario: Scenario): StatDelta[] {
  const deltas: StatDelta[] = [];
  for (const key of statKeys) {
    const delta = after.stats[key] - before.stats[key];
    if (delta) deltas.push({ key, label: attributeLabel(scenario, key), delta });
  }
  const lifespanDelta = after.lifespan - before.lifespan;
  if (lifespanDelta) deltas.push({ key: 'lifespan', label: lifespanLabel(scenario), delta: lifespanDelta });
  const stageDelta = after.realmIndex - before.realmIndex;
  if (stageDelta) deltas.push({ key: 'stage', label: '成长阶段', delta: stageDelta });
  return deltas;
}

function applyEffects(state: WorldState, effect: ChoiceEffect, scenario: Scenario): void {
  const player = state.characters[state.playerId];
  const previousRealm = player.realmIndex;
  for (const key of statKeys) {
    const delta = effect.stats?.[key];
    if (delta !== undefined && Number.isFinite(delta)) {
      player.stats[key] = clampGrowthStat(state, player, key, player.stats[key] + delta, scenario);
    }
  }
  if (effect.lifespan && Number.isFinite(effect.lifespan)) {
    player.lifespan = Math.max(1, Math.round(player.lifespan + effect.lifespan));
  }
  if (typeof effect.setStage === 'number' && Number.isFinite(effect.setStage)) {
    player.realmIndex = Math.max(0, Math.min(scenario.realms.length - 1, Math.round(effect.setStage)));
  }
  if (isGrowthRulesState(state) && state.growth && player.realmIndex > previousRealm) {
    // 任何升境都清零当前境修为与准备记录，不允许跨境界预存。
    state.growth.cultivation = 0;
    state.growth.prepared = false;
    state.growth.consolidated = false;
  }
  if (effect.setFlag && !state.flags.includes(effect.setFlag)) state.flags.push(effect.setFlag);
  for (const flag of effect.setFlags ?? []) if (!state.flags.includes(flag)) state.flags.push(flag);
  if (effect.addMemory) player.memory.push(`${dateLabel(state)}：${effect.addMemory}`);
  for (const npcEffect of effect.npcEffects ?? []) {
    const npc = state.characters[npcEffect.npcId];
    if (!npc || npc.id === player.id || isCharacterDead(npc)) continue;
    if (typeof npcEffect.affinity === 'number' && Number.isFinite(npcEffect.affinity)) {
      npc.affinity = Math.max(0, Math.min(100, Math.round((npc.affinity ?? 50) + npcEffect.affinity)));
    }
    if (npcEffect.memory) npc.memory.push(`${dateLabel(state)}：${npcEffect.memory}`);
    if (npcEffect.lastAction) {
      npc.lastAction = npcEffect.lastAction;
      npc.lastActionYear = state.year;
    }
  }
}

export function applyChoice(
  current: WorldState,
  choice: Choice,
  nextRngState: number,
  scenario: Scenario,
): WorldState {
  // pending 是当前回合的唯一事实来源，拒绝外部伪造或已过期选项。
  let selected = choice;
  if (current.pending) {
    const allowed = current.pending.choices.find((item) => item.id === choice.id);
    if (!allowed) throw new Error('该选项不属于当前回合');
    selected = allowed;
  }
  const eventId = current.pending?.eventId ?? choice.eventId;
  const event = current.pending ?? scenario.eventPool.find(item => item.id === eventId);
  const judged = applyRulesToChoice(current, selected, scenario.worldRules);
  return settleYear(current, {
    eventId,
    title: event?.title ?? choice.label,
    narration: event?.narration ?? judged.outcomeText,
    outcome: event ? `${selected.label}——${judged.outcomeText}` : judged.outcomeText,
    effect: judged.effect,
  }, nextRngState, scenario, false);
}

export function applyAutoTurn(
  current: WorldState,
  result: AutoTurnResult,
  nextRngState: number,
  scenario: Scenario,
): WorldState {
  const judged = applyRulesToChoice(current, {
    id: result.eventId ?? 'auto',
    label: result.label ?? '',
    outcomeText: result.outcome ?? '',
    effect: result.effect,
  }, scenario.worldRules);
  // 保留无结果文本的正常回合。标题和场景叙述可能描述他人行为，不能拿来判罚。
  const settled = judged.violated !== undefined
    ? { ...result, outcome: judged.outcomeText, effect: judged.effect }
    : result;
  return settleYear(current, settled, nextRngState, scenario, true);
}

/** 自由行动结算：结果由规则层 adjudicateAction 产生，这里推进月份与记录。 */
export function applyFreeActionResult(
  current: WorldState,
  result: AutoTurnResult,
  nextRngState: number,
  scenario: Scenario,
): WorldState {
  return settleYear(current, result, nextRngState, scenario, false);
}

function settleGrowthYear(
  current: WorldState,
  result: AutoTurnResult,
  nextRngState: number,
  scenario: Scenario,
  _auto: boolean,
): WorldState {
  if (current.status === 'ended') throw new Error('Cannot advance an ended game');
  const state = structuredClone(current);
  const player = state.characters[state.playerId];
  const beforePlayer = structuredClone(player);
  delete state.pending;
  state.rngState = nextRngState;
  state.turn++;
  const timeUnit = state.timeUnit ?? 'month';
  const weeks = TIME_UNIT_WEEKS[timeUnit];
  const years = growthDateAdvance(state, weeks);
  if (years > 0) player.age += years;
  growthProgressForWeeks(state, scenario, weeks, CULTIVATION_NORMAL_GAIN_UNITS_PER_WEEK);
  applyEffects(state, result.effect, scenario);
  const social = applySocialImpact(state, scenario, result.effect.society);
  checkEnding(state, scenario);
  let news: string[] = [];
  let secret: string | undefined;
  if (state.status === 'playing') {
    if (years > 0) {
      news = scenario.evolveYear?.(state, result.effect, scenario) ?? [];
      // 新规则不在这里附送旧自动突破；看海由同一预检/原子提交单独决策。
    }
    const branch = matchHiddenBranch(state, scenario);
    if (branch) {
      const applied = applyHiddenBranch(state, branch, scenario);
      secret = branch.title;
      news.push(...applied.news);
      if (branch.reward.society) {
        const branchImpact = applySocialImpact(state, scenario, branch.reward.society);
        if (branchImpact) news.push(branchImpact.summary);
      }
    }
    checkEnding(state, scenario);
  } else {
    const unlocked = (scenario.hiddenBranches ?? []).find(
      (branch) => state.flags.includes(`secret:${branch.id}`) && state.ending?.includes(branch.title),
    );
    if (unlocked) secret = unlocked.title;
  }
  const { title, narration, eventId } = result;
  const deltas = changes(beforePlayer, player, scenario);
  state.timeline.push({
    year: state.year,
    month: state.month,
    week: state.week,
    age: player.age,
    title,
    narration,
    deltas,
    ...(eventId && { eventId }),
    ...(result.outcome && { outcome: result.outcome }),
    ...(news.length && { news }),
    ...(secret && { secret }),
    ...(result.action && { action: result.action }),
    ...(social && { social }),
  });
  state.log.push({
    turn: state.turn,
    year: state.year,
    month: state.month,
    week: state.week,
    text: [
      `${title}：${result.outcome ?? narration}`,
      ...news,
      ...(social ? [social.summary] : []),
    ].join(' '),
  });
  return state;
}

function settleYear(
  current: WorldState, result: AutoTurnResult, nextRngState: number, scenario: Scenario, auto: boolean,
): WorldState {
  if (current.status === 'ended') throw new Error('Cannot advance an ended game');
  if (isGrowthRulesState(current)) {
    return settleGrowthYear(current, result, nextRngState, scenario, auto);
  }
  const state = structuredClone(current);
  const player = state.characters[state.playerId];
  delete state.pending;
  state.rngState = nextRngState;
  state.turn++;
  const timeUnit = state.timeUnit ?? 'month';
  let year = state.year;
  let month = normalizeMonth(state.month);
  let week = normalizeWeek(state.week);
  let rolledYear = false;
  if (timeUnit === 'week') {
    week += 1;
    if (week > WEEKS_PER_MONTH) {
      week = 1;
      month += 1;
      if (month > MONTHS_PER_YEAR) { month = 1; year += 1; rolledYear = true; }
    }
  } else if (timeUnit === 'month') {
    week = 1;
    month += 1;
    if (month > MONTHS_PER_YEAR) { month = 1; year += 1; rolledYear = true; }
  } else if (timeUnit === 'quarter') {
    week = 1;
    month += 3;
    while (month > MONTHS_PER_YEAR) { month -= MONTHS_PER_YEAR; year += 1; rolledYear = true; }
  } else {
    week = 1;
    month = 1;
    year += 1;
    rolledYear = true;
  }
  state.year = year;
  state.month = month;
  state.week = week;
  if (rolledYear) {
    player.age++;
  }
  applyEffects(state, result.effect, scenario);
  const social = applySocialImpact(state, scenario, result.effect.society);
  // 有 life 的局先推进过劳/休整的到期顺延,恢复只由强制休整待选完成。
  tickLifeWork(state);
  // settleYear 已删除 pending,休整回合用结算事件 ID 判定并跳过生命周期同步。
  if (state.life?.contract === 2 && scenario.lifeOpportunitySpecs
    && result.eventId !== REST_EVENT_ID) {
    syncLifeOpportunities(state, scenario.lifeOpportunitySpecs(state));
      scenario.advanceLifeNpcs?.(state);
  }
  // 先检查致命后果，不能靠同年援助或突破使角色死而复生。
  checkEnding(state, scenario);
  let news: string[] = [];
  let outcome = result.outcome;
  let secret: string | undefined;
  if (state.status === 'playing') {
    if (rolledYear) news = scenario.evolveYear?.(state, result.effect, scenario) ?? [];
    if (auto && rolledYear && scenario.autoBreakthrough && player.stats.spirit >= 45 && player.stats.health > 15) {
      const attempt = resolveBreakthrough(state, scenario);
      outcome = [outcome, attempt.text].filter(Boolean).join(' ');
    }
    // 隐藏分支：满足线索/境界/属性条件时自动解锁，可能直接迎来隐藏结局。
    const branch = matchHiddenBranch(state, scenario);
    if (branch) {
      const applied = applyHiddenBranch(state, branch, scenario);
      secret = branch.title;
      news.push(...applied.news);
      if (branch.reward.society) {
        const branchImpact = applySocialImpact(state, scenario, branch.reward.society);
        if (branchImpact) news.push(branchImpact.summary);
      }
    }
    checkEnding(state, scenario);
  } else {
    const unlocked = (scenario.hiddenBranches ?? []).find(
      (b) => state.flags.includes(`secret:${b.id}`) && state.ending?.includes(b.title),
    );
    if (unlocked) secret = unlocked.title;
  }
  const { title, narration, eventId } = result;
  const deltas = changes(current.characters[current.playerId], player, scenario);
  state.timeline.push({
    year: state.year, month: state.month, week: state.week, age: player.age, title, narration, deltas,
    ...(eventId && { eventId }), ...(outcome && { outcome }), ...(news.length && { news }),
    ...(secret && { secret }), ...(result.action && { action: result.action }),
    ...(social && { social }),
  });
  const text = [`${title}：${outcome ?? narration}`, ...news, ...(social ? [social.summary] : [])].join(' ');
  state.log.push({ turn: state.turn, year: state.year, month: state.month, week: state.week, text });
  // 都市人生 v6(contract=2)结局落盘前:写结构化评价并按最高路线桥接一次奖励分(runId 防重由存档承担)。
  if (state.status === 'ended' && state.life?.contract === 2
    && !state.flags.includes('life-reward-bridged')) {
    state.life.evaluations = evaluateLifeRoutes(state);
    if (state.endingRank) state.endingRank = bridgeRewardTier(state.life.evaluations, state.endingRank);
    state.flags.push('life-reward-bridged');
  }
  return state;
}

export function checkEnding(state: WorldState, scenario: Scenario): void {
  const player = state.characters[state.playerId];
  // 隐藏结局优先于常规死法/寿终/飞升（例如：心性达标的轮回逆命）。
  const hidden = (scenario.hiddenBranches ?? []).find(
    (b) => b.ending === 'immediate' && checkRequirement(state, b.requirement).ok,
  );
  if (hidden) {
    if (!state.flags.includes(`secret:${hidden.id}`)) applyHiddenBranch(state, hidden, scenario);
    state.ending = `【${hidden.title}】${hidden.narration}`;
  } else if (player.stats.health <= 0) {
    // 有 life 的局:精力耗尽先进入过劳并给出恢复期,由运行时拦截通用陨落。
    if (enterOverworkInsteadOfEnding(state)) {
      state.log.push({
        turn: state.turn, year: state.year, month: state.month, week: state.week,
        text: '精力耗尽,你被迫停下来休整。',
      });
      return;
    }
    state.ending = `【陨落】${dateLabel(state)}，${player.name} 气血耗尽，旅途终止。`;
  } else if (player.age >= player.lifespan) {
    state.ending = `【寿终】${player.name} 享年 ${player.age} 岁，寿元耗尽，化为尘土。`;
  } else if (player.realmIndex >= scenario.realms.length - 1) {
    state.ending = scenario.autoBreakthrough
      ? `【飞升】历经 ${state.turn} 次行动，${player.name} 登临${scenario.realms[player.realmIndex]}，打破虚空而去。`
      : `【圆满】${player.name} 抵达了${scenario.realms[player.realmIndex]}。`;
  } else return;
  state.status = 'ended';
  delete state.pending;
  // 结算前解锁仍可触发的普通隐藏分支（如抵达至高境界触发的专属称号）。
  const branch = matchHiddenBranch(state, scenario);
  if (branch) applyHiddenBranch(state, branch, scenario);
  state.endingRank = evaluateEnding(state, scenario);
}

function resolveBreakthrough(state: WorldState, scenario: Scenario) {
  const player = state.characters[state.playerId];
  const { value, nextState } = nextRandom(state.rngState);
  state.rngState = nextState;
  const chance = Math.min(0.95, 0.35 + player.stats.comprehension * 0.004 + player.stats.mindset * 0.003);
  player.stats.spirit -= 30;
  if (value < chance) {
    player.realmIndex++;
    player.lifespan += 30;
    player.stats.health = clampGrowthStat(
      state, player, 'health', player.stats.health + 20, scenario,
    );
    return { success: true, text: `突破成功！踏入${scenario.realms[player.realmIndex]}，寿元增长。` };
  }
  player.stats.health = clampGrowthStat(
    state, player, 'health', player.stats.health - 15, scenario,
  );
  player.stats.mindset = clampGrowthStat(
    state, player, 'mindset', player.stats.mindset - 5, scenario,
  );
  return { success: false, text: '突破失败，灵气反噬，需静心调养。' };
}

/** 手动突破不另过一个月，也不重抽尚未决定的事件。 */
export function attemptBreakthrough(
  current: WorldState,
  scenario: Scenario,
): { state: WorldState; success: boolean } {
  if (isGrowthRulesState(current)) {
    throw new Error('新规则突破需先通过预览并原子确认，不能直接尝试。');
  }
  if (current.status === 'ended') throw new Error('Game already ended');
  if (scenario.allowBreakthrough === false) throw new Error('当前世界不支持突破。');
  const player = current.characters[current.playerId];
  if (player.realmIndex >= scenario.realms.length - 1) throw new Error('Already at the highest realm');
  if (player.stats.spirit < 30) return { state: current, success: false };
  const state = structuredClone(current);
  const { success, text } = resolveBreakthrough(state, scenario);
  state.log.push({ turn: state.turn, year: state.year, text });
  checkEnding(state, scenario);
  return { state, success };
}
