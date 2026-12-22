import type { LifeOpportunity, WorldState } from './types.js';

/** 目录声明的一次世界机会:条件满足后最迟 3 个可行动回合 offered。 */
export interface LifeOpportunitySpec {
  id: string;
  goalId: string;
  stage: string;
  windowTurns: number;          // 1–3
  /** 是否允许重新进入(如暂缓到期后重申);false 则 declined/expired 后不再出现。 */
  repeatable: boolean;
  when(state: Readonly<WorldState>): boolean;
}

const MAX_OPPORTUNITIES = 16;
const QUALIFY_LIMIT = 3;

/**
 * 在 settleYear 的工作副本上同步机会生命周期(M2.2-B):
 * qualifying(资格等待≤3可行动回合)→ offered → accepted/resolved/deferred/
 * declined/expired/missed;窗口按可行动回合递减,强制休整回合由 settle 保证
 * 不会走到这里;容量满时淘汰已结束且无等待意义的旧机会。
 * 只改 state.life.opportunities,不写 cause(M2.3)。
 */
export function syncLifeOpportunities(state: WorldState, specs: LifeOpportunitySpec[]): void {
  const life = state.life;
  if (!life || life.contract !== 2 || !Array.isArray(life.opportunities)) return;
  const turn = state.turn;
  const list = life.opportunities;
  for (const spec of specs) {
    let opp = list.find((item) => item.id === spec.id);
    if (!spec.when(state)) {
      // 条件消失:offered/qualifying 记过期,结束的不动
      if (opp && (opp.status === 'offered' || opp.status === 'qualifying')) {
        opp.status = 'expired';
      }
      continue;
    }
    if (!opp) {
      if (list.length >= MAX_OPPORTUNITIES) {
        const index = list.findIndex((item) =>
          ['declined', 'expired', 'missed', 'resolved'].includes(item.status));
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
      // 资格等待按可行动回合递增,第 QUALIFY_LIMIT 个可行动回合即 offered。
      opp.qualifiedWait += 1;
      if (opp.qualifiedWait >= QUALIFY_LIMIT) {
        opp.status = 'offered';
        opp.since = turn;
        opp.windowLeft = opp.windowTurns;
        opp.seenTurn = turn;
      }
    } else if (opp.status === 'offered' || opp.status === 'accepted') {
      opp.windowLeft = Math.max(0, opp.windowLeft - 1);
      if (opp.windowLeft === 0) opp.status = 'expired';
    } else if (spec.repeatable && (opp.status === 'deferred' || opp.status === 'expired' || opp.status === 'missed')) {
      // 暂缓到期/窗口过期后可重新进入资格等待(拒绝 declined 不重演)
      opp.status = 'qualifying';
      opp.since = turn;
      opp.windowLeft = 0;
      opp.qualifiedWait = 0;
      delete opp.seenTurn;
    }
  }
}

/** 某机会当前是否可供目录命令进入待选(offered 且窗口未关)。 */
export function opportunityOpen(state: Readonly<WorldState>, id: string): LifeOpportunity | null {
  const life = state.life;
  if (!life || !Array.isArray(life.opportunities)) return null;
  const opp = life.opportunities.find((item) => item.id === id);
  return opp && (opp.status === 'offered' || opp.status === 'accepted') && opp.windowLeft > 0 ? opp : null;
}

/** 目录命令结算后写机会终态(成功 resolved,主动暂缓 deferred,拒绝 declined)。 */
export function settleOpportunity(state: WorldState, id: string, status: 'resolved' | 'deferred' | 'declined' | 'accepted'): void {
  const life = state.life;
  if (!life || !Array.isArray(life.opportunities)) return;
  const opp = life.opportunities.find((item) => item.id === id);
  if (opp) opp.status = status;
}
