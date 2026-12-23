import type { LifeState } from '../core/types.js';

/** 只回收已结束且无人引用的公开记录。保护因果链、评价依据及尚未结算的联系。 */
export function reserveUrbanCause(life: LifeState): boolean {
  if (!life.causes) return false;
  if (life.causes.length < 128) return true;
  const refs = new Set<string>();
  for (const item of [...life.causes, ...life.opportunities ?? [], ...life.competitions ?? [],
    ...life.npcPlans ?? [], ...life.outcomes ?? [], ...life.evaluations ?? []]) {
    for (const id of item.causeIds) refs.add(id);
    if ('factIds' in item) for (const id of item.factIds) refs.add(id);
  }
  const friend = life.npcPlans?.find(plan => plan.npcId === 'npc-friend' && !plan.outcome);
  const index = life.causes.findIndex(c => c.visibility !== 'hidden' && !refs.has(c.id)
    && !(friend && c.choiceId === 'care-relation' && c.turn >= friend.dueTurn - 4));
  if (index < 0) return false;
  life.causes.splice(index, 1);
  return true;
}
