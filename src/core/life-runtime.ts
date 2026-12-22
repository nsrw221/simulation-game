import { applyAutoTurn, changes } from './engine.js';
import { evaluateEnding } from './ranking.js';
import { bridgeRewardTier, evaluateLifeRoutes } from './life-opportunity.js';
import { decodeLife } from './life-contract.js';
import type {
  LifeCommand, LifeGoal, LifeGoalStatus, LifeOffer, LifeOutcome, LifeResult, LifeRules, LifeState,
  Scenario, TurnPresentation, WorldState,
} from './types.js';

type LifeWork = LifeState['work'];

/**
 * Phase 1 人生规则的运行时骨架(A)。目录(B)通过 LifeRules 注入世界规则:
 * offers/check 只读不耗 RNG;resolve 在副本上一次结算。本模块负责
 * 待选拼接、统一提交校验、资源原子结算、过劳/休整与经历防重,
 * 不含任何具体世界剧情。
 */

/** 人生主动选项在待选里的保留 ID 前缀;目录 ID 只允许 [a-z0-9-],不会冲突。 */
export const LIFE_CHOICE_PREFIX = 'life:';

/** 强制休整待选的稳定事件 ID 与选项 ID;花一回合恢复,不经目录交易。 */
export const REST_EVENT_ID = 'life-rest';
export const REST_CHOICE_ID = 'life:rest';

/** 精力耗尽进入过劳时恢复的最低精力;具体数值由 M2 测试确定,禁止无条件回血。 */
export const OVERWORK_RECOVERY_HEALTH = 1;

/** 强制休整回合恢复到的精力下限;数值在 M2 通过测试确定。 */
export const REST_RECOVERY_HEALTH = 20;

/** 过劳/休整/停职状态的持续回合数;到期再评估。 */
export const WORK_RECOVERY_TURNS = 1;

export function isLifeChoiceId(choiceId: string): boolean {
  return choiceId.startsWith(LIFE_CHOICE_PREFIX);
}

export function lifeChoiceId(offerId: string): string {
  return `${LIFE_CHOICE_PREFIX}${offerId}`;
}

/**
 * 把 check 通过的人生机会追加进待选,不覆盖既有选项。
 * 追加选项 effect 为空:结算只走 settleLifeCommand → rules.resolve,不发旧效果。
 * prioritize 是 B 目录的可注入优先路径(如资格连续满足优先),缺省按 offers 顺序。
 */
export function withLifeOffers(
  presentation: TurnPresentation,
  state: Readonly<WorldState>,
  rules: LifeRules,
  prioritize?: (state: Readonly<WorldState>, offers: LifeOffer[]) => LifeOffer[],
): TurnPresentation {
  if (!state.life) return presentation;
  const existing = new Set(presentation.choices.map((choice) => choice.id));
  const listed = rules.offers(state);
  const ordered = prioritize ? prioritize(state, listed) : listed;
  const extra = ordered
    .filter((offer) => !existing.has(lifeChoiceId(offer.id)))
    .filter((offer) => rules.check(state, {
      runId: state.runId ?? '',
      turn: state.turn,
      eventId: presentation.eventId ?? '',
      choiceId: lifeChoiceId(offer.id),
    }).ok)
    .map((offer) => ({
      id: lifeChoiceId(offer.id),
      label: offer.label,
      outcomeText: '',
      effect: {} as const,
      eventId: presentation.eventId,
    }));
  if (extra.length === 0) return presentation;
  return { ...presentation, choices: [...presentation.choices, ...extra] };
}

/** 过劳/休整/停职到恢复回合时的强制休整待选:独立稳定 ID,花一回合恢复。 */
export function forcedRestPresentation(state: Readonly<WorldState>): TurnPresentation | null {
  const life = state.life;
  if (!life || life.work === 'normal' || life.until === undefined) return null;
  if (state.turn + 1 < life.until) return null;
  return {
    eventId: REST_EVENT_ID,
    title: '强制休整',
    narration: '身体和状态都到了极限,你不得不停下来,先把生活调回正轨。',
    choices: [{
      id: REST_CHOICE_ID,
      label: '休整一回合，精力至少恢复至 20',
      outcomeText: '休整后，你重新打起精神。',
      effect: {},
    }],
    source: 'local',
  };
}

/** 由待选中的人生选项构造命令;选项不存在或不是人生选项时返回 null。 */
export function lifeCommandFrom(state: Readonly<WorldState>, choiceId: string): LifeCommand | null {
  if (!state.life || !state.runId || !state.pending?.eventId) return null;
  if (!state.pending.choices.some((choice) => choice.id === choiceId && isLifeChoiceId(choice.id))) {
    return null;
  }
  return { runId: state.runId, turn: state.turn, eventId: state.pending.eventId, choiceId };
}

/**
 * 统一提交入口:校验局身份、回合、待选与选项,再交给 rules.check/resolve。
 * 全程不消耗 RNG、不扣资源;拒绝时返回原因,调用方保留原状态与原待选。
 * 成功后在 resolve 副本上走引擎共用回合结算(时间/时间线/结局/到期评估),
 * 原状态不变。
 */
export function settleLifeCommand(
  state: Readonly<WorldState>,
  rules: LifeRules,
  cmd: LifeCommand,
  scenario: Scenario,
): LifeResult {
  if (!state.life) return { ok: false, reason: '本局未启用人生规则。' };
  if (state.runId !== cmd.runId) return { ok: false, reason: '局身份不符,已拒绝结算。' };
  if (state.turn !== cmd.turn) return { ok: false, reason: '待选已过期,已拒绝结算。' };
  if (!state.pending || state.pending.eventId !== cmd.eventId) {
    return { ok: false, reason: '待选事件不符,已拒绝结算。' };
  }
  const choice = state.pending.choices.find((item) => item.id === cmd.choiceId);
  if (!choice || !isLifeChoiceId(choice.id)) return { ok: false, reason: '该选项不属于当前回合。' };
  // 强制休整是核心机制,不经目录交易:花一回合恢复工作态与精力下限。
  if (choice.id === REST_CHOICE_ID) {
    if (!forcedRestPresentation(state) || state.pending.eventId !== REST_EVENT_ID) return { ok: false, reason: '休整选项不属于当前回合。' };
    const next: WorldState = structuredClone(state);
    if (!next.life) return { ok: false, reason: '本局未启用人生规则。' };
    next.life.work = 'normal';
    delete next.life.until;
    const player = next.characters[next.playerId];
    player.stats.health = Math.max(player.stats.health, REST_RECOVERY_HEALTH);
    const settled = applyAutoTurn({ ...next, pending: state.pending }, {
      eventId: REST_EVENT_ID,
      title: state.pending.title,
      narration: state.pending.narration,
      label: choice.label,
      outcome: choice.outcomeText,
      effect: {},
    }, state.rngState, scenario);
    settled.timeline.at(-1)!.deltas = changes(state.characters[state.playerId], settled.characters[settled.playerId], scenario);
    return { ok: true, state: settled };
  }
  const gate = rules.check(state, cmd);
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const result = rules.resolve(structuredClone(state), cmd);
  if (!result.ok) return result;
  // 引擎共用回合结算:月推/跨年/时间线/日志/过劳到期/结局检查,不在运行时私自实现。
  const settled = applyAutoTurn({ ...result.state, pending: state.pending }, {
    // 时间线标记实际采取的行动，不能让未选中的一次性事件失效。
    eventId: 'life-' + cmd.choiceId.slice(LIFE_CHOICE_PREFIX.length),
    title: choice.label,
    narration: '你选择主动安排这一回合。',
    label: choice.label,
    outcome: choice.outcomeText || choice.label,
    effect: {},
  }, state.rngState, scenario);
  settled.timeline.at(-1)!.deltas = changes(state.characters[state.playerId], settled.characters[settled.playerId], scenario);
  // 目录请求终局(ending 文本由 resolve 写入):沿用引擎已推进的月历/时间线/日志,
  // 再应用终局、清待选并用 evaluateEnding 产生正常基础 rank;不得悬着 offered。
  if (result.state.ending && !state.ending) {
    settled.status = 'ended';
    settled.ending = result.state.ending;
    delete settled.pending;
    settled.endingRank = evaluateEnding(settled, scenario);
    if (settled.life?.contract === 2 && !settled.flags.includes('life-reward-bridged')) {
      settled.life.evaluations = evaluateLifeRoutes(settled);
      if (settled.endingRank) settled.endingRank = bridgeRewardTier(settled.life.evaluations, settled.endingRank);
      settled.flags.push('life-reward-bridged');
    }
    for (const opp of settled.life?.opportunities ?? []) {
      if (opp.status === 'offered' || opp.status === 'qualifying') opp.status = 'expired';
      else if (opp.status === 'accepted') opp.status = 'missed';
    }
  }
  return { ok: true, state: settled };
}

/**
 * 目录交易的最小原子描述;B(真实目录)用它表达结算,不做任何剧情判断。
 */
export interface LifeTransaction {
  cash?: number;
  debt?: number;
  /** 物品出入库:正数入库、负数消耗,归零自动删除。 */
  items?: Record<string, number>;
  commitments?: { add?: string[]; remove?: string[] };
  goals?: { id: string; status: LifeGoalStatus; since?: number; due?: number; reason?: string }[];
  work?: LifeWork;
  until?: number;
  history?: { eventId: string; choiceId: string }[];
  /** 追加路线结构化结果(C1);按 id 防重,复用 decodeLife 复核。 */
  outcomes?: (Omit<LifeOutcome, 'causeIds'> & { causeIds?: string[] })[];
}

/**
 * 资源与目标的原子结算:任何一项不足、越界或重复都整体拒绝并返回 null,
 * 源 life 不变。结果仍经 decodeLife 结构校验,防止目录写入非法状态。
 */
export function applyLifeTransaction(
  life: LifeState,
  turn: number,
  tx: LifeTransaction,
): LifeState | null {
  const next: LifeState = structuredClone(life);
  if (tx.cash !== undefined) {
    if (!Number.isInteger(tx.cash)) return null;
    next.cash += tx.cash;
  }
  if (tx.debt !== undefined) {
    if (!Number.isInteger(tx.debt)) return null;
    next.debt += tx.debt;
  }
  if (tx.items) {
    for (const [id, delta] of Object.entries(tx.items)) {
      if (!Number.isInteger(delta) || delta === 0) return null;
      const stock = next.items[id] ?? 0;
      if (delta < 0 && stock + delta < 0) return null;
      const count = stock + delta;
      if (count === 0) delete next.items[id];
      else next.items[id] = count;
    }
  }
  if (tx.commitments?.add) {
    for (const id of tx.commitments.add) {
      if (next.commitments.includes(id)) return null;
      next.commitments.push(id);
    }
  }
  if (tx.commitments?.remove) {
    for (const id of tx.commitments.remove) {
      const index = next.commitments.indexOf(id);
      if (index < 0) return null;
      next.commitments.splice(index, 1);
    }
  }
  if (tx.goals) {
    for (const update of tx.goals) {
      const index = next.goals.findIndex((goal) => goal.id === update.id);
      if (index < 0) return null;
      const current = next.goals[index];
      next.goals[index] = {
        id: current.id,
        status: update.status,
        since: update.since ?? current.since,
        ...(update.due !== undefined ? { due: update.due } : {}),
        ...(update.reason !== undefined ? { reason: update.reason } : {}),
      } satisfies LifeGoal;
    }
  }
  if (tx.work !== undefined) {
    next.work = tx.work;
    if (tx.until !== undefined) next.until = tx.until;
    else delete next.until;
  } else if (tx.until !== undefined) {
    next.until = tx.until;
  }
  if (tx.outcomes) {
    // 无 outcomes 数组(v1 旧档)不得写入,拒绝而非吞掉。
    if (!Array.isArray(next.outcomes)) return null;
    for (const outcome of tx.outcomes) {
      if (next.outcomes.some((item) => item.id === outcome.id)) return null;
      next.outcomes.push({ ...outcome, causeIds: outcome.causeIds ?? [] });
    }
  }
  if (tx.history) {
    for (const entry of tx.history) {
      if (next.history.some((item) => item.eventId === entry.eventId && item.choiceId === entry.choiceId)) {
        return null;
      }
      next.history.push({ turn, eventId: entry.eventId, choiceId: entry.choiceId });
    }
  }
  return decodeLife(next, turn);
}

/**
 * 结算回合推进后调用:非 normal 工作态到恢复回合仍未恢复精力(强制休整被绕过)
 * 时顺延恢复期;恢复只由强制休整待选完成,普通行动不得自动恢复。
 */
export function tickLifeWork(state: WorldState): void {
  const life = state.life;
  if (!life || life.work === 'normal' || life.until === undefined) return;
  if (state.turn < life.until) return;
  const player = state.characters[state.playerId];
  if (player.stats.health <= 0) {
    life.until = state.turn + WORK_RECOVERY_TURNS;
  }
}

/** checkEnding 用:有 life 的局把精力耗尽改写为过劳,替代通用陨落;返回是否拦截。 */
export function enterOverworkInsteadOfEnding(state: WorldState): boolean {
  const life = state.life;
  if (!life) return false;
  life.work = 'overwork';
  life.until = state.turn + WORK_RECOVERY_TURNS;
  const player = state.characters[state.playerId];
  player.stats.health = OVERWORK_RECOVERY_HEALTH;
  return true;
}
