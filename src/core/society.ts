import type { Scenario, SocialImpact, SocietyMetrics, WorldState } from './types.js';

export const DEFAULT_SOCIETY: SocietyMetrics = { stability: 50, prosperity: 50 };

export function getSociety(state: WorldState): SocietyMetrics {
  return state.society ?? { ...DEFAULT_SOCIETY };
}

export function getSocialRanks(scenario: Scenario): string[] {
  const custom = (scenario.socialRanks ?? []).filter(Boolean);
  return custom.length ? custom : (scenario.realms.filter(Boolean) as string[]);
}

export interface SocialStanding {
  index: number;
  name: string;
  multiplier: number;
}

/** 地位越高，同一事件的社会影响倍率越大（0–10 倍，最高层级为 10 倍）。 */
export function getSocialStanding(state: WorldState, scenario: Scenario): SocialStanding {
  const ranks = getSocialRanks(scenario);
  const player = state.characters[state.playerId];
  const rawIndex = Math.max(0, player.realmIndex);
  const index = ranks.length ? Math.min(rawIndex, ranks.length - 1) : 0;
  const ratio = ranks.length > 1 ? index / (ranks.length - 1) : 1;
  return {
    index,
    name: ranks[index] ?? scenario.realms[index] ?? '无名',
    multiplier: 10 * ratio * ratio,
  };
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/**
 * 将事件/行动声明的社会影响基数按当前社会层级缩放，并写入 WorldState.society。
 * 低位者可能完全无法撼动天下；高位者能显著改变秩序与民生。
 */
export function applySocialImpact(
  state: WorldState,
  scenario: Scenario,
  base?: Partial<SocietyMetrics>,
): SocialImpact | undefined {
  if (!base) return undefined;
  const requested = (['stability', 'prosperity'] as const)
    .filter((key) => typeof base[key] === 'number' && Number.isFinite(base[key]) && base[key] !== 0);
  if (requested.length === 0) return undefined;

  const standing = getSocialStanding(state, scenario);
  const current = getSociety(state);
  const next: SocietyMetrics = { ...current };
  const changes: Partial<SocietyMetrics> = {};
  for (const key of requested) {
    const scaled = Math.round((base[key] ?? 0) * standing.multiplier);
    if (scaled === 0) continue;
    const value = Math.max(0, Math.min(100, next[key] + scaled));
    const actual = value - next[key];
    if (actual !== 0) {
      next[key] = value;
      changes[key] = actual;
    }
  }
  state.society = next;

  const parts: string[] = [];
  if (changes.stability) parts.push(`秩序 ${signed(changes.stability)}`);
  if (changes.prosperity) parts.push(`民生 ${signed(changes.prosperity)}`);
  const summary = parts.length
    ? `天下${parts.join('，')}（${standing.name} · 影响×${standing.multiplier.toFixed(2)}）`
    : `以${standing.name}之身行事，未对天下局势产生可见影响（影响×${standing.multiplier.toFixed(2)}）。`;
  return {
    rankIndex: standing.index,
    rankName: standing.name,
    multiplier: standing.multiplier,
    changes,
    summary,
  };
}
