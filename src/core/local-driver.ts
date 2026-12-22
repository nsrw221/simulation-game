import { sameJsonValue } from './save.js';
import { EVENT_CONDITION_LIMITS } from './event-condition.js';
import { resolveModularEvent } from './event-composition.js';
import type { DriverOptions, ModeDriver } from './driver.js';
import { localActionNarration, parseLocalAction } from './free-action.js';
import { withLifeOffers, forcedRestPresentation } from './life-runtime.js';
import { nextRandom, pickWeighted } from './rng.js';
import { checkRequirement } from './world-rules.js';
import type {
  ActionIntent, ActionResolution, LifeOffer, LifeRules, Scenario, ScenarioEvent, TurnPresentation, WorldState,
} from './types.js';

/** 事件池暂时没有可用事件时也不能越过剧情前置条件。 */
const interlude: ScenarioEvent = {
  id: 'quiet-interlude', title: '寻常日子', weight: 1,
  narration: '没有新的消息传来。你翻开旧日的笔记，窗前的树又长高了一截。',
  choices: [
    { id: 'review', label: '温习旧学', outcomeText: '一道旧题终于有了新解。', effect: { stats: { comprehension: 3 } } },
    { id: 'rest', label: '休养一阵', outcomeText: '按时起居，身子轻快了许多。', effect: { stats: { health: 6 } } },
  ],
};

export function usesEventModules(event: ScenarioEvent): boolean {
  return event.condition !== undefined || event.slots !== undefined ||
    event.cooldownTurns !== undefined || event.exitChoiceId !== undefined;
}

// 每次提交行动都会同时增加 turn 并写一条时间线。读档只保留最近 2000 条，
// 冷却最多 100 回合。若记录缺失到不足以判断最近 N 回合，拒绝准入。
function cooldownReady(state: WorldState, event: ScenarioEvent): boolean {
  const n = event.cooldownTurns;
  if (n === undefined || n === 0) return true;
  if (!Number.isInteger(n) || n < 0 || n > EVENT_CONDITION_LIMITS.maxCooldownTurns) return false;
  if (state.timeline.length < Math.min(state.turn, n)) return false;
  return !state.timeline.slice(-n).some(entry => entry.eventId === event.id);
}

function eligibleInstance(state: WorldState, scenario: Scenario, event: ScenarioEvent): ScenarioEvent | null {
  const realm = state.characters[state.playerId].realmIndex;
  const eligible = event.weight > 0 && Number.isFinite(event.weight) && event.choices.length > 0 &&
    realm >= (event.minRealm ?? 0) &&
    (!event.requiredFlag || state.flags.includes(event.requiredFlag)) &&
    (!event.excludedFlag || !state.flags.includes(event.excludedFlag)) &&
    (!event.once || !state.timeline.some(entry => entry.eventId === event.id)) &&
    cooldownReady(state, event) && checkRequirement(state, event.requirement).ok &&
    (scenario.canPresentEvent?.(state, event.id) ?? true);
  if (!eligible) return null;
  return usesEventModules(event) ? resolveModularEvent(event, state, scenario) : event;
}

export function isEventEligible(state: WorldState, scenario: Scenario, event: ScenarioEvent): boolean {
  return eligibleInstance(state, scenario, event) !== null;
}

/**
 * 基于既有时间线的动态权重：不新增存档字段。
 * - 未经历的事件获得加成，避免高频事件长期挤占新内容；
 * - 同一事件随历史出现次数递减；
 * - 最近刚出现的事件短期大幅降权，距离越远恢复越多。
 * 初始时间线为空时所有事件统一放大，不改变相对抽取概率与确定性随机。
 */
export function dynamicEventWeight(state: WorldState, event: ScenarioEvent): number {
  let seen = 0;
  let lastIndex = -1;
  for (let index = state.timeline.length - 1; index >= 0; index--) {
    const entry = state.timeline[index];
    if (entry.eventId !== event.id) continue;
    seen++;
    if (lastIndex === -1) lastIndex = index;
  }
  let weight = event.weight * (seen === 0 ? 1.6 : 1 / (1 + seen * 0.6));
  if (lastIndex >= 0) {
    const distance = state.timeline.length - lastIndex;
    if (distance <= 3) weight *= 0.1;
    else if (distance <= 6) weight *= 0.35;
    else if (distance <= 10) weight *= 0.7;
  }
  return weight;
}

function eventPool(state: WorldState, scenario: Scenario): ScenarioEvent[] {
  const eligible: ScenarioEvent[] = [];
  for (const definition of [...scenario.eventPool, ...(scenario.buildDynamicEvents?.(state) ?? [])]) {
    const event = eligibleInstance(state, scenario, definition);
    if (event) eligible.push({ ...event, weight: dynamicEventWeight(state, event) });
  }
  // 优先避开最近三年；小事件池逐步缩短冷却，绝不直接重放上一个事件。
  for (let depth = 3; depth > 0; depth--) {
    const recent = state.timeline.slice(-depth);
    const available = eligible.filter(event => !recent.some(entry =>
      entry.eventId === event.id || entry.title === event.title,
    ));
    if (available.length) return available;
  }
  return [interlude];
}

export class LocalDriver implements ModeDriver {
  readonly mode = 'local' as const;
  private lifeRules: LifeRules | undefined;
  private lifePriority: ((state: Readonly<WorldState>, offers: LifeOffer[]) => LifeOffer[]) | undefined;

  /** 注入人生规则后,v6 待选会追加 check 通过的主动选项;不注入则行为不变。 */
  setLifeRules(
    rules: LifeRules | undefined,
    prioritize?: (state: Readonly<WorldState>, offers: LifeOffer[]) => LifeOffer[],
  ): void {
    this.lifeRules = rules;
    this.lifePriority = prioritize;
  }

  private augment(presentation: TurnPresentation, state: WorldState) {
    return this.lifeRules ? withLifeOffers(presentation, state, this.lifeRules, this.lifePriority) : presentation;
  }

  /** 只按已保存的事件恢复选项。这里不调用抽取逻辑，也不推进随机状态。 */
  matchesPending(state: WorldState, scenario: Scenario): boolean {
    const pending = state.pending;
    if (!state.life || !pending) return true;
    const forced = forcedRestPresentation(state);
    if (forced) return sameJsonValue(forced, pending);
    const event = eventPool(state, scenario).find(item => item.id === pending.eventId);
    if (!event) return false;
    const { pending: _pending, ...before } = state;
    return sameJsonValue(pending, this.presentEvent(before, scenario, event, state.rngState).presentation);
  }

  async presentTurn(state: WorldState, scenario: Scenario, _options?: DriverOptions) {
    if (state.pending) return { presentation: state.pending, nextRngState: state.rngState };
    if (this.lifeRules) {
      // 过劳/休整/停职到恢复回合:强制休整待选替换普通抽取,不消耗事件随机步。
      const forced = forcedRestPresentation(state);
      if (forced) return { presentation: forced, nextRngState: state.rngState };
    }
    const { value, nextState } = nextRandom(state.rngState);
    const event = pickWeighted(eventPool(state, scenario), value);
    return this.presentEvent(state, scenario, event, nextState);
  }

  private presentEvent(state: WorldState, scenario: Scenario, event: ScenarioEvent, nextState: number) {
    const resolved = scenario.resolveDynamicEvent?.(state, event, nextState);
    if (resolved) return { presentation: this.augment(resolved.presentation, state), nextRngState: resolved.nextRngState };
    return {
      presentation: this.augment({
        eventId: event.id,
        title: event.title,
        narration: event.narration,
        choices: event.choices.map(choice => ({ ...choice, eventId: event.id })),
        source: 'local' as const,
      }, state),
      nextRngState: nextState,
    };
  }

  async presentAutoTurn(state: WorldState, scenario: Scenario, _options?: DriverOptions) {
    const { presentation, nextRngState } = await this.presentTurn(state, scenario);
    const { value, nextState } = nextRandom(nextRngState);
    const choice = presentation.choices[Math.floor(value * presentation.choices.length)];
    return {
      result: {
        eventId: presentation.eventId,
        title: presentation.title,
        narration: presentation.narration,
        label: choice.label,
        outcome: choice.outcomeText,
        effect: choice.effect,
      },
      nextRngState: nextState,
    };
  }

  async interpretAction(
    _state: WorldState,
    _scenario: Scenario,
    text: string,
    _options?: DriverOptions,
  ): Promise<ActionIntent> {
    return parseLocalAction(text);
  }

  async narrateAction(
    _state: WorldState,
    _scenario: Scenario,
    intent: ActionIntent,
    resolution: ActionResolution,
    _options?: DriverOptions,
  ) {
    return localActionNarration(intent, resolution);
  }
}
