import { reserveUrbanCause } from './urban-causes.js';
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
        stage: 0, progress: def.npcId === 'npc-friend' ? 50 : 0, dueTurn: state.turn + 4, causeIds: [],
      }];
    }
  }
}

function pushCause(state: WorldState, plan: LifeNpcPlan, kind: LifeCauseRecord['kind'], change: LifeCauseRecord['change'], visibility: LifeCauseRecord['visibility'], result?: string): void {
  const life = state.life!;
  if (!reserveUrbanCause(life)) return;
  let suffix = 0;
  let id = `cause-npc-${plan.npcId}-${state.turn}-${kind}-${suffix}`;
  while ((life.causes ?? []).some((cause) => cause.id === id)) {
    suffix += 1;
    id = `cause-npc-${plan.npcId}-${state.turn}-${kind}-${suffix}`;
  }
  life.causes = [...(life.causes ?? []), {
    id, turn: state.turn, actorId: plan.npcId, kind, change, causeIds: plan.causeIds.slice(-1), visibility,
    ...(result ? { result } : {}),
  }];
  plan.causeIds = [...plan.causeIds, id].slice(-8);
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
  // 第一阶段:按 dueTurn 推进所有计划,写进度因果;第二阶段再评归宿,消除顺序依赖。
  const completing: LifeNpcPlan[] = [];
  for (const plan of life.npcPlans) {
    if (plan.outcome !== undefined || state.turn < plan.dueTurn) continue;
    const npc = state.characters[plan.npcId];
    if (!npc) continue;
    const before = plan.progress;
    const friend = plan.npcId === 'npc-friend';
    const contact = friend && life.causes?.slice().reverse().find(c => c.choiceId === 'care-relation'
      && c.turn >= plan.dueTurn - 4 && c.turn < state.turn);
    if (contact) plan.causeIds = [...plan.causeIds, contact.id].slice(-8);
    plan.stage = Math.min(3, plan.stage + 1);
    plan.dueTurn = state.turn + 4;
    plan.progress = Math.max(0, Math.min(100, before + (friend && !contact ? -10 : 25)));
    pushCause(state, plan, 'npc',
      [{ path: `npcPlans.${plan.npcId}.progress`, before, after: plan.progress }],
      plan.npcId === 'npc-mentor' ? 'public' : 'rumor');
    if (friend ? plan.stage === 3 : plan.progress >= 100) completing.push(plan);
  }
  // 第二阶段:归宿评估;阈值随固定种子与部门环境确定,不依赖玩家帮助亦有两种归宿。
  for (const plan of completing) {
    const npc = state.characters[plan.npcId];
    if (!npc) continue;
    if (plan.npcId === 'npc-mentor') {
      // 玩家晋升→培养出玩家;否则看林岚完成度是否达标:达标→给林岚,否则部门维持。
      const rival = life.npcPlans.find((item) => item.npcId === 'npc-peer');
      const rivalReady = (rival?.progress ?? 0) >= 60 && (state.seed % 3) !== 0;
      plan.outcome = state.flags.includes('promoted') ? 'achieved' : rivalReady ? 'settled' : 'drifted';
      pushCause(state, plan, 'outcome',
        [{ path: `npc.${plan.npcId}.outcome`, before: 'training', after: plan.outcome }],
        'public', `mentor-outcome-${plan.outcome}`);
    } else if (plan.npcId === 'npc-peer') {
      // 玩家赢得合伙/机会则她转向其他岗位;否则按部门资源与项目窗口决定晋升或换岗。
      const rivalWon = state.flags.includes('promoted') || state.flags.includes('lead');
      const deptBusy = (state.seed % 2) === 1;
      plan.outcome = rivalWon ? 'settled' : deptBusy ? 'drifted' : 'achieved';
      pushCause(state, plan, 'outcome',
        [{ path: `npc.${plan.npcId}.outcome`, before: 'project', after: plan.outcome }],
        'rumor', `peer-outcome-${plan.outcome}`);
    } else {
      // 老朋友:玩家维护过关系(好感)或自然来往仍密则保持,否则疏远。
      const affinity = npc.affinity ?? 0;
      const close = plan.progress >= 50 || affinity >= 55 || (affinity >= 40 && (state.seed % 2) === 0);
      plan.outcome = close ? 'achieved' : 'drifted';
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
      const official = plan.npcId === 'npc-mentor';
      lines.push({ npcId: plan.npcId, text: `${official ? '' : '听说'}${npc.name}${label}`, visibility: official ? 'public' : 'rumor' });
    } else if (plan.npcId === 'npc-friend') {
      lines.push({ npcId: plan.npcId, text: `听说${npc.name}最近${plan.progress < 50 ? '少出来走动了' : '还念着你'}`, visibility: 'rumor' });
    } else if (plan.npcId === 'npc-mentor' && plan.progress >= 50) {
      lines.push({ npcId: plan.npcId, text: `${npc.name}在忙自己的事`, visibility: 'public' });
    }
  }
  return lines;
}
