import { nextRandom } from './rng.js';
import { evaluateEnding } from './ranking.js';
import { isCharacterDead } from './rules.js';
import { applySocialImpact } from './society.js';
import { clampGrowthStat } from './stat-capacity.js';
import {
  formatDate, MONTHS_PER_YEAR, normalizeMonth, normalizeWeek, WEEKS_PER_MONTH,
} from './time.js';
import { createRandomId } from './talents.js';
import { attributeLabel, lifespanLabel } from './attributes.js';
import { snapshotForScenario } from './world-module.js';
import {
  applyHiddenBranch, applyRulesToChoice, checkRequirement, matchHiddenBranch,
} from './world-rules.js';
import type {
  AutoTurnResult, Character, Choice, ChoiceEffect, GameMode, Scenario, StatDelta, Stats, WorldState,
} from './types.js';

export { deleteGame, loadGame, loadGameResult, saveGame, type KeyValueStorage } from './save.js';

export function createGame(
  scenario: Scenario,
  mode: GameMode,
  seed = Date.now() >>> 0,
): WorldState {
  const state = scenario.createInitialState(mode, seed);
  return {
    ...state,
    runId: state.runId ?? createRandomId('run'),
    worldSnapshot: state.worldSnapshot ?? snapshotForScenario(scenario),
  };
}

const statKeys = ['health', 'spirit', 'comprehension', 'mindset'] as const;

function dateLabel(state: WorldState): string {
  return formatDate(state.year, normalizeMonth(state.month), normalizeWeek(state.week), state.timeUnit);
}

/** 比较本次推进的净变化，涵盖事件、同行者援助、突破和数值上限。 */
function changes(before: Character, after: Character, scenario: Scenario): StatDelta[] {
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

function settleYear(
  current: WorldState, result: AutoTurnResult, nextRngState: number, scenario: Scenario, auto: boolean,
): WorldState {
  if (current.status === 'ended') throw new Error('Cannot advance an ended game');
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
