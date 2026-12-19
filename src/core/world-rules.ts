import { isCharacterDead } from './rules.js';
import { getSociety } from './society.js';
import { clampGrowthStat } from './stat-capacity.js';
import type {
  Choice, ChoiceEffect, ChoiceRequirement, HiddenBranch, Scenario, Stats, WorldRules, WorldState,
} from './types.js';

export type { ChoiceRequirement, HiddenBranch, WorldConstraint, WorldRules } from './types.js';

export interface RuleCheck {
  ok: boolean;
  reasons: string[];
}

export function checkRequirement(state: Readonly<WorldState>, req?: ChoiceRequirement): RuleCheck {
  if (!req) return { ok: true, reasons: [] };
  const player = state.characters[state.playerId];
  const reasons: string[] = [];
  if (req.minRealm !== undefined && player.realmIndex < req.minRealm) reasons.push('境界不足');
  if (req.maxRealm !== undefined && player.realmIndex > req.maxRealm) reasons.push('已超过限定境界');
  if (req.minAge !== undefined && player.age < req.minAge) reasons.push('年龄太小');
  if (req.maxAge !== undefined && player.age > req.maxAge) reasons.push('年龄太大');
  if (req.dead !== undefined && (player.stats.health <= 0) !== req.dead) {
    reasons.push(req.dead ? '尚未身死' : '已经陨落');
  }
  for (const flag of req.requiredFlags ?? []) if (!state.flags.includes(flag)) reasons.push(`缺少线索：${flag}`);
  for (const flag of req.excludedFlags ?? []) if (state.flags.includes(flag)) reasons.push('与既有选择冲突');
  for (const trait of req.requiredTraits ?? []) if (!player.traits.includes(trait)) reasons.push(`需要特质：${trait}`);
  for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    if (req.stats?.[key] !== undefined && player.stats[key] < req.stats[key]) reasons.push(`${key} 低于 ${req.stats[key]}`);
  }
  if (req.society) {
    const society = getSociety(state);
    for (const key of ['stability', 'prosperity'] as const) {
      if (req.society[key] !== undefined && society[key] < req.society[key]!) {
        reasons.push(`${key === 'stability' ? '秩序' : '民生'}低于 ${req.society[key]}`);
      }
    }
  }
  return { ok: reasons.length === 0, reasons };
}

function includesAny(text: string, words?: readonly string[]): boolean {
  if (!words?.length) return false;
  return words.some((w) => w && text.includes(w));
}

/** 检查选项是否触犯世界观硬约束。 */
export function checkConstraint(
  state: WorldState,
  choice: Pick<Choice, 'label' | 'outcomeText'> & { flags?: string[] },
  rules?: WorldRules,
): { ok: true } | { ok: false; constraint: WorldRules['constraints'][number] } {
  if (!rules) return { ok: true };
  const text = `${choice.label} ${choice.outcomeText}`;
  const flags = choice.flags ?? [];
  for (const constraint of rules.constraints) {
    const hitFlag = (constraint.forbiddenFlags ?? []).some((f) => flags.includes(f));
    const hitWord = includesAny(text, constraint.forbiddenKeywords);
    if ((hitFlag || hitWord) && !checkRequirement(state, constraint.unless).ok) {
      return { ok: false, constraint };
    }
  }
  return { ok: true };
}

export function constraintPrompt(rules?: WorldRules): string {
  if (!rules) return '';
  const parts = [...(rules.taboo ?? [])];
  for (const c of rules.constraints) parts.push(`${c.description}（违反：${c.message}）`);
  return parts.length ? `【世界铁律】\n${parts.map((p) => `- ${p}`).join('\n')}` : '';
}

/**
 * 检查并结算选项效果。
 * 触犯世界铁律时：正向收益被规则吞没，仅保留禁忌反噬与记忆。
 */
export function applyRulesToChoice(
  state: WorldState,
  choice: Choice,
  rules?: WorldRules,
): { effect: ChoiceEffect; outcomeText: string; violated?: string } {
  const flags = [choice.effect.setFlag, ...(choice.effect.setFlags ?? [])].filter((f): f is string => Boolean(f));
  const check = checkConstraint(state, { label: choice.label, outcomeText: choice.outcomeText, flags }, rules);
  if (check.ok) return { effect: choice.effect, outcomeText: choice.outcomeText };

  const c = check.constraint;
  const penalty = c.penalty ?? { stats: { health: -12, mindset: -5 }, addMemory: `触犯${c.description}` };
  return {
    effect: {
      stats: penalty.stats ? { ...penalty.stats } : {},
      ...(penalty.lifespan !== undefined ? { lifespan: penalty.lifespan } : {}),
      ...(penalty.society ? { society: { ...penalty.society } } : {}),
      addMemory: penalty.addMemory ?? choice.effect.addMemory,
    },
    outcomeText: `${choice.outcomeText}\n\n【触犯铁律】${c.message}`,
    violated: c.id,
  };
}

export function matchHiddenBranch(state: WorldState, scenario: Scenario): HiddenBranch | undefined {
  return (scenario.hiddenBranches ?? []).find((branch) => {
    if (state.flags.includes(`secret:${branch.id}`)) return false;
    return checkRequirement(state, branch.requirement).ok;
  });
}

/** 条件达成即触发的隐藏结局（例如：心魔/气血归零时的特殊转世线）。 */
export function checkHiddenEnding(state: WorldState, scenario: Scenario): string | null {
  const branch = matchHiddenBranch(state, scenario);
  if (!branch || branch.ending !== 'immediate') return null;
  return `【${branch.title}】${branch.narration}`;
}

export function applyHiddenBranch(state: WorldState, branch: HiddenBranch, scenario?: Scenario): { news: string[] } {
  const player = state.characters[state.playerId];
  if (!state.flags.includes(`secret:${branch.id}`)) state.flags.push(`secret:${branch.id}`);
  if (branch.reward.stats) {
    for (const [k, delta] of Object.entries(branch.reward.stats)) {
      const key = k as keyof Stats;
      player.stats[key] = clampGrowthStat(
        state, player, key, player.stats[key] + (delta ?? 0), scenario,
      );
    }
  }
  if (branch.reward.setFlag && !state.flags.includes(branch.reward.setFlag)) state.flags.push(branch.reward.setFlag);
  for (const f of branch.reward.setFlags ?? []) if (!state.flags.includes(f)) state.flags.push(f);
  if (branch.reward.addMemory) player.memory.push(`第${state.year}年：${branch.reward.addMemory}`);
  if (branch.reward.lifespan) player.lifespan = Math.max(1, player.lifespan + branch.reward.lifespan);
  for (const npcEffect of branch.reward.npcEffects ?? []) {
    const npc = state.characters[npcEffect.npcId];
    if (!npc || npc.id === player.id || isCharacterDead(npc)) continue;
    if (typeof npcEffect.affinity === 'number' && Number.isFinite(npcEffect.affinity)) {
      npc.affinity = Math.max(0, Math.min(100, Math.round((npc.affinity ?? 50) + npcEffect.affinity)));
    }
    if (npcEffect.memory) npc.memory.push(`第${state.year}年：${npcEffect.memory}`);
    if (npcEffect.lastAction) npc.lastAction = npcEffect.lastAction;
  }
  if (scenario && typeof branch.reward.setStage === 'number' && Number.isFinite(branch.reward.setStage)) {
    player.realmIndex = Math.max(0, Math.min(scenario.realms.length - 1, Math.round(branch.reward.setStage)));
  }
  return { news: [`隐藏机缘「${branch.title}」已解锁：${branch.reward.addMemory ?? '命运轨迹悄然改变'}`] };
}
