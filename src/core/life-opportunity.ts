import { REST_EVENT_ID } from './life-runtime.js';
import type { LifeEvaluation, LifeOpportunity, WorldState } from './types.js';

/** 目录声明的一次世界机会:条件满足后最迟 3 个可行动回合 offered。 */
export interface LifeOpportunitySpec {
  id: string;
  goalId: string;
  stage: string;
  windowTurns: number;          // 1–3
  /** 允许重新进入(暂缓/过期/错失后);declined 始终终止。 */
  repeatable: boolean;
  /** 重新进入的附加条件(如目标冷却到期);缺省即允许。 */
  reentry?(state: Readonly<WorldState>): boolean;
  /** 已申请窗口错失时回调(如目标回到可重新申请)。 */
  onMissed?(state: WorldState): void;
  when(state: Readonly<WorldState>): boolean;
}

const MAX_OPPORTUNITIES = 16;
const QUALIFY_LIMIT = 3;

/**
 * 在 settleYear 的工作副本上同步机会生命周期。强制休整回合由引擎跳过;
 * 资格等待≤3 可行动回合;窗口按可行动回合递减;accepted 自申请回合起
 * 保证至少一个评审回合;deferred/expired/missed 满足 reentry 可重申,
 * declined 终止不再推送;容量满只淘汰未被竞争引用的已结束机会。
 */
export function syncLifeOpportunities(state: WorldState, specs: LifeOpportunitySpec[]): void {
  const life = state.life;
  if (!life || life.contract !== 2 || !Array.isArray(life.opportunities)) return;
  const turn = state.turn;
  const list = life.opportunities;
  const referenced = new Set((life.competitions ?? []).map((item) => item.opportunityId));
  for (const spec of specs) {
    let opp = list.find((item) => item.id === spec.id);
    if (!spec.when(state)) {
      if (opp && (opp.status === 'offered' || opp.status === 'qualifying' || opp.status === 'accepted')) {
        opp.status = 'expired';
      }
      continue;
    }
    if (!opp) {
      if (list.length >= MAX_OPPORTUNITIES) {
        const index = list.findIndex((item) =>
          !referenced.has(item.id) && ['declined', 'expired', 'missed', 'resolved'].includes(item.status));
        if (index < 0) continue;
        list.splice(index, 1);
      }
      opp = {
        id: spec.id, goalId: spec.goalId, stage: spec.stage, status: 'qualifying',
        since: turn, windowTurns: Math.min(3, Math.max(1, spec.windowTurns)),
        windowLeft: 0, qualifiedWait: 0, causeIds: [],
      };
      list.push(opp);
    }
    if (opp.status === 'qualifying') {
      opp.qualifiedWait += 1;
      if (opp.qualifiedWait >= QUALIFY_LIMIT) {
        opp.status = 'offered';
        opp.since = turn;
        opp.windowLeft = opp.windowTurns;
        opp.seenTurn = turn;
      }
    } else if (opp.status === 'offered') {
      opp.windowLeft = Math.max(0, opp.windowLeft - 1);
      // 窗口内未接受(非主动)记错失;条件消失才记过期
      if (opp.windowLeft === 0) opp.status = 'missed';
    } else if (opp.status === 'accepted') {
      if (opp.seenTurn === opp.since && turn === opp.since + 1) {
        // 申请后的首个可行动回合保留窗口,保证本回合可评审;跳档后清除标记。
        delete opp.seenTurn;
      } else if (turn > opp.since) {
        opp.windowLeft = Math.max(0, opp.windowLeft - 1);
        if (opp.windowLeft === 0) {
          opp.status = 'missed';
          spec.onMissed?.(state);
        }
      }
    } else if (opp.status === 'deferred' || opp.status === 'expired' || opp.status === 'missed') {
      if (spec.repeatable && (!spec.reentry || spec.reentry(state))) {
        opp.status = 'qualifying';
        opp.since = turn;
        opp.windowLeft = 0;
        opp.qualifiedWait = 0;
        delete opp.seenTurn;
      }
    }
    // declined:终止,不再推送
  }
}

/** 该回合是否为强制休整回合(生命周期与可行动窗口均不推进)。 */
export function isRestTurn(state: Readonly<WorldState>): boolean {
  return state.pending?.eventId === REST_EVENT_ID;
}

/** 某机会当前是否可供目录命令进入待选(offered/accepted 且窗口未关)。 */
export function opportunityOpen(state: Readonly<WorldState>, id: string): LifeOpportunity | null {
  const life = state.life;
  if (!life || !Array.isArray(life.opportunities)) return null;
  const opp = life.opportunities.find((item) => item.id === id);
  return opp && (opp.status === 'offered' || opp.status === 'accepted') && opp.windowLeft > 0 ? opp : null;
}

/** 目录命令结算后写机会终态;申请(accepted)自本回合起保证一个评审回合。 */
export function settleOpportunity(
  state: WorldState,
  id: string,
  status: 'resolved' | 'deferred' | 'declined' | 'accepted',
): void {
  const life = state.life;
  if (!life || !Array.isArray(life.opportunities)) return;
  const opp = life.opportunities.find((item) => item.id === id);
  if (!opp) return;
  opp.status = status;
  if (status === 'accepted') {
    // 申请当回合不消耗窗口;seenTurn===since 作为首个可行动回合的跳档标记。
    opp.since = state.turn;
    opp.seenTurn = state.turn;
  }
}

/** 结构化路线相对评价:已启动且有真实依据才参评,S/A 必须有达成事实,不读 summary。 */
export function evaluateLifeRoutes(state: WorldState): LifeEvaluation[] {
  const life = state.life;
  if (!life || life.contract !== 2) return [];
  const me = state.characters[state.playerId];
  const mentor = state.characters['npc-mentor'];
  const has = (id: string, routeId: LifeEvaluation['routeId']) =>
    (life.outcomes ?? []).some((item) => item.id === id && item.routeId === routeId && item.result === 'achieved');
  const evals: LifeEvaluation[] = [];

  // 启动只看真实推进:达成的结局、履职/独立准备、或已进入 accepted/resolved 的机会。
  const careerInitiated = has('out-career', 'career')
    || (life.competitions ?? []).some(c => c.actorIds.includes(state.playerId) && c.opportunityId === 'opp-review')
    || (life.opportunities ?? []).some((o) => o.goalId === 'promotion' && (o.status === 'accepted' || o.status === 'resolved'))
    || life.goals.some((g) => g.id === 'promotion' && (g.status === 'pursuing' || g.status === 'achieved'));
  let career = 0;
  if (state.flags.includes('promoted')) career += 40;
  if (state.flags.includes('lead')) career += 20;
  if (has('out-career', 'career')) career = 100;
  evals.push(makeEval('career', careerInitiated, career, has('out-career', 'career') ? ['out-career'] : []));

  const stableInitiated = has('out-stable', 'stable') || life.commitments.some((c) => c.startsWith('duty-'));
  let stable = 0;
  if (life.commitments.includes('duty-3')) stable += 30;
  if (life.debt === 0) stable += 20;
  if (me.stats.health >= 60) stable += 20;
  if ((mentor?.affinity ?? 0) >= 60) stable += 20;
  if (life.cash >= 500) stable += 10;
  if (has('out-stable', 'stable')) stable = 100;
  evals.push(makeEval('stable', stableInitiated, stable, has('out-stable', 'stable') ? ['out-stable'] : []));

  const indieInitiated = has('out-independent', 'independent') || life.commitments.some((c) => c.startsWith('indie-'));
  let indie = 0;
  if (life.commitments.includes('indie-ready')) indie += 40;
  if (me.stats.comprehension >= 55) indie += 30;
  if (me.stats.spirit >= 45) indie += 30;
  if (has('out-independent', 'independent')) indie = 100;
  evals.push(makeEval('independent', indieInitiated, indie, has('out-independent', 'independent') ? ['out-independent'] : []));

  for (const evaluation of evals) {
    // 未达成结局不得仅凭数值拿 S/A(也满足解码:空 factIds 不可高评)。
    const achieved = evaluation.factIds.length > 0;
    if (!achieved && (evaluation.rank === 'S' || evaluation.rank === 'A')) {
      evaluation.rank = 'B';
    }
    evaluation.rewardTier = evaluation.rank;
    const referral = evaluation.routeId === 'career' && life.commitments.includes('referral-accepted');
    if ((referral || life.debt > 0) && (evaluation.rank === 'S' || evaluation.rank === 'A')) {
      evaluation.rank = 'B';
      evaluation.rewardTier = 'B';
    }
    evaluation.completion = evaluation.factIds.length > 0 ? evaluation.completion
      : Math.min(evaluation.completion, 89);
    evaluation.causeIds = [];
  }
  return evals;
}

function makeEval(routeId: LifeEvaluation['routeId'], initiated: boolean, completion: number, factIds: string[]): LifeEvaluation {
  const capped = initiated ? Math.min(100, completion) : 0;
  const rank: LifeEvaluation['rank'] = !initiated ? 'D' : capped >= 90 ? 'S' : capped >= 75 ? 'A' : capped >= 60 ? 'B' : capped >= 40 ? 'C' : 'D';
  return { routeId, initiated, completion: capped, factIds, causeIds: [], rank, rewardTier: rank };
}

/** 奖励桥接:已启动路线按最高完成度取一次(平票 career>stable>independent),
 * 写 rank=rewardTier,并统一标题/原因/分数为结构化评价,不保留旧高分称号。 */
const ROUTE_ORDER = ['career', 'stable', 'independent'];
const ROUTE_TITLE: Record<string, string> = { career: '事业', stable: '安稳', independent: '独立' };
export function bridgeRewardTier(
  evals: LifeEvaluation[],
  rank: WorldState['endingRank'],
): WorldState['endingRank'] {
  if (!rank) return rank;
  const initiated = evals.filter((item) => item.initiated);
  const best = [...initiated].sort((a, b) =>
    b.completion - a.completion
    || ROUTE_ORDER.indexOf(a.routeId) - ROUTE_ORDER.indexOf(b.routeId))[0];
  if (!best) {
    return { ...rank, rank: 'D', score: 0, title: '人生评价·未成形', reason: '三条路线均未真实启动,按最低档结算' };
  }
  return {
    ...rank,
    rank: best.rewardTier,
    score: best.completion,
    title: `人生评价·${ROUTE_TITLE[best.routeId] ?? best.routeId}`,
    reason: `${ROUTE_TITLE[best.routeId] ?? best.routeId}路线完成度 ${best.completion}%,奖励档 ${best.rewardTier}`,
  };
}
