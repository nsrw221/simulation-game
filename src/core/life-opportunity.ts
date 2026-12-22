import { REST_EVENT_ID } from './life-runtime.js';
import type { LifeOpportunity, WorldState } from './types.js';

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
