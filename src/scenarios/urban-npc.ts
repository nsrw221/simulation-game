import type { LifeCauseRecord, LifeNpcPlan, WorldState } from '../core/types.js';

/**
 * urban-v2 三名固定 NPC 的最小自主计划(M2.3-A)。
 * 只用结构化计划状态推进:确定性(回合算式,不消耗随机步)、读档按 dueTurn
 * 续推不重放、写最小因果记录并做可见投影。玩家不参与也会推进,
 * 玩家介入(晋升/好感)可改变结果。不建通用调度器。
 */

export interface UrbanNpcDef {
  npcId: string;
  name: string;
  goalId: string;
  planId: string;
  initialAffinity: number;
  goal: string;
}

export const URBAN_NPCS: readonly UrbanNpcDef[] = [
  { npcId: 'npc-mentor', name: '周主管', goalId: 'dept-performance', planId: 'mentor-trainee', initialAffinity: 55, goal: '稳住部门业绩,培养出能扛事的人' },
  { npcId: 'npc-peer', name: '林岚', goalId: 'peer-promotion', planId: 'peer-project', initialAffinity: 45, goal: '做完手头的项目,争取晋升' },
  { npcId: 'npc-friend', name: '老周', goalId: 'old-friendship', planId: 'friend-contact', initialAffinity: 40, goal: '和老朋友保持来往' },
];

export function ensureUrbanNpcCast(state: WorldState): void {
  if (!state.life || state.life.contract !== 2) return;
  for (const def of URBAN_NPCS) {
    if (!state.characters[def.npcId]) {
      state.characters[def.npcId] = {
        id: def.npcId, name: def.name, age: 30, lifespan: 70, realmIndex: 0,
        stats: { health: 70, spirit: 40, comprehension: 40, mindset: 50 },
        traits: [], memory: [], goal: def.goal, affinity: def.initialAffinity,
      };
    }
    if (!state.life.npcPlans?.some((plan) => plan.npcId === def.npcId)) {
      state.life.npcPlans = [...(state.life.npcPlans ?? []), {
        npcId: def.npcId, goalId: def.goalId, planId: def.planId,
        stage: 0, progress: 0, dueTurn: state.turn + 4, causeIds: [],
      }];
    }
  }
}

function pushCause(state: WorldState, plan: LifeNpcPlan, kind: LifeCauseRecord['kind'], change: LifeCauseRecord['change'], visibility: LifeCauseRecord['visibility'], result?: string): void {
  const life = state.life!;
  if ((life.causes ?? []).length >= 128) return;
  const id = `cause-npc-${plan.npcId}-${state.turn}-${plan.stage}`;
  if ((life.causes ?? []).some((cause) => cause.id === id)) return;
  life.causes = [...(life.causes ?? []), {
    id, turn: state.turn, actorId: plan.npcId, kind, change, causeIds: [], visibility,
    ...(result ? { result } : {}),
  }];
  plan.causeIds = [...plan.causeIds, id];
}

/**
 * 回合结算后推进:仅 dueTurn 到期者,确定性步进,幂等(planId+stage 去重,
 * 读档不补推)。玩家未参与照推进;周主管结果看玩家是否晋升,
 * 林岚看项目承诺,老朋友看最近是否被联系(好感是否上升)。
 */
export function advanceUrbanNpcPlans(state: WorldState): void {
  const life = state.life;
  if (!life || life.contract !== 2 || !Array.isArray(life.npcPlans)) return;
  ensureUrbanNpcCast(state);
  const player = state.characters[state.playerId];
  for (const plan of life.npcPlans) {
    if (plan.outcome !== undefined || state.turn < plan.dueTurn) continue;
    const npc = state.characters[plan.npcId];
    if (!npc) continue;
    plan.stage = Math.min(3, plan.stage + 1);
    plan.progress = Math.min(100, plan.progress + 25);
    plan.dueTurn = state.turn + 4;
    const before = plan.progress - 25;
    pushCause(state, plan, 'npc',
      [{ path: `npcPlans.${plan.npcId}.progress`, before, after: plan.progress }],
      plan.npcId === 'npc-friend' ? 'rumor' : 'public');

    if (plan.progress < 100) continue;
    if (plan.npcId === 'npc-mentor') {
      const promoted = state.flags.includes('promoted');
      const rival = life.npcPlans.find((item) => item.npcId === 'npc-peer');
      plan.outcome = promoted ? 'achieved' : (rival && rival.progress >= 100 ? 'settled' : 'drifted');
      pushCause(state, plan, 'outcome',
        [{ path: `npc.${plan.npcId}.outcome`, before: 'training', after: plan.outcome }],
        'public', `mentor-outcome-${plan.outcome}`);
      if (!promoted && rival && rival.progress >= 100 && npc.memory) {
        npc.memory = [...npc.memory, '把提拔名额给了林岚。'];
      }
    } else if (plan.npcId === 'npc-peer') {
      plan.outcome = life.commitments.includes('project-sponsor') && player.stats.comprehension >= 50 ? 'settled' : 'achieved';
      pushCause(state, plan, 'outcome',
        [{ path: `npc.${plan.npcId}.outcome`, before: 'project', after: plan.outcome }],
        'rumor', `peer-outcome-${plan.outcome}`);
    } else {
      const contactRecently = (npc.affinity ?? 0) >= 45;
      plan.outcome = contactRecently ? 'achieved' : 'drifted';
      pushCause(state, plan, 'outcome',
        [{ path: `npc.${plan.npcId}.outcome`, before: 'contact', after: plan.outcome }],
        'rumor', `friend-outcome-${plan.outcome}`);
    }
  }
}

/** 可见投影:只返回 public/rumor;hidden 记录与原因 ID 不外泄。 */
export function projectNpcVisibility(state: Readonly<WorldState>): { npcId: string; text: string; visibility: 'public' | 'rumor' }[] {
  const life = state.life;
  if (!life || !Array.isArray(life.npcPlans)) return [];
  const lines: { npcId: string; text: string; visibility: 'public' | 'rumor' }[] = [];
  for (const plan of life.npcPlans) {
    const npc = state.characters[plan.npcId];
    if (!npc) continue;
    if (plan.outcome !== undefined) {
      const label = plan.outcome === 'achieved' ? '达成了自己的目标' : plan.outcome === 'settled' ? '走了另一条路' : '渐渐淡出了你的生活';
      lines.push({ npcId: plan.npcId, text: `${npc.name}${label}`, visibility: 'public' });
    } else if (plan.npcId === 'npc-friend') {
      lines.push({ npcId: plan.npcId, text: `听说${npc.name}最近${plan.progress >= 50 ? '少出来走动了' : '还念着你'}`, visibility: 'rumor' });
    } else if (plan.progress >= 50) {
      lines.push({ npcId: plan.npcId, text: `${npc.name}在忙自己的事`, visibility: 'public' });
    }
  }
  return lines;
}
