import type { LifeState } from '../core/types.js';

/** 只回收已结束且无人引用的公开记录。保护因果链、评价依据及尚未结算的联系。 */
export function reserveUrbanCause(life: LifeState): boolean {
  if (!life.causes) return false;
  if (life.causes.length < 128) return true;
  const refs = protectedFollowUpRoots(life);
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

import type { LifeCauseChange, LifeCauseRecord } from '../core/types.js';

/**
 * 事件与回访共用的因果写入:先预留容量槽(只回收无人引用的旧记录),
 * 校验父因存在且时序不晚;失败返回 null 不写半条。调用方应在写前检查返回值。
 */
export function appendCauseRecord(
  life: LifeState,
  input: {
    idPrefix: string; turn: number; kind: LifeCauseRecord['kind'];
    change: LifeCauseChange[]; visibility: LifeCauseRecord['visibility'];
    result?: string; causeIds?: string[]; actorId?: string; choiceId?: string;
  },
): LifeCauseRecord | null {
  if (!life.causes || !Array.isArray(life.causes)) return null;
  const parents = input.causeIds ?? [];
  const byId = new Set(life.causes.map((cause) => cause.id));
  if (parents.some((id) => !byId.has(id))) return null;
  if (!reserveUrbanCause(life)) return null;
  // 预留后再次确认父因仍在(预留不回收有引用父因,防御性复核)。
  if (parents.some((id) => !life.causes!.some((cause) => cause.id === id))) return null;
  let seq = 0;
  let id = `${input.idPrefix}-${input.turn}-${seq}`;
  while (life.causes.some((cause) => cause.id === id)) {
    seq += 1;
    id = `${input.idPrefix}-${input.turn}-${seq}`;
  }
  const cause: LifeCauseRecord = {
    id, turn: input.turn, kind: input.kind, change: input.change,
    visibility: input.visibility, causeIds: parents,
    ...(input.result ? { result: input.result } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
    ...(input.choiceId ? { choiceId: input.choiceId } : {}),
  };
  life.causes.push(cause);
  return cause;
}

/** 待回访根因保护集:有未完成 evp 回访标记的根因果不得被回收。 */
export function protectedFollowUpRoots(life: LifeState): Set<string> {
  const roots = new Set<string>();
  for (const item of life.commitments ?? []) {
    const m = /^evp-(g\d{2})-([abx])-t\d+$/.exec(item);
    if (!m) continue;
    const resultTag = `ev-${m[1]}-${m[2]}-chosen`;
    for (const cause of life.causes ?? []) {
      if (cause.kind === 'choice' && cause.result === resultTag) roots.add(cause.id);
    }
  }
  return roots;
}
