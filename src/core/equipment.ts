import type { Stats } from './types.js';
import { createRandomId, trueRandom, type TalentScope } from './talents.js';

export type EquipmentSlot = 'weapon' | 'armor' | 'trinket';
export type EquipmentRarity = 'common' | 'rare' | 'epic' | 'legendary';

export const SLOT_NAMES: Record<EquipmentSlot, string> = {
  weapon: '武器', armor: '护具', trinket: '信物',
};
export const RARITY_NAMES: Record<EquipmentRarity, string> = {
  common: '凡品', rare: '珍品', epic: '极品', legendary: '传说',
};

export interface EquipmentDef {
  id: string;
  name: string;
  description: string;
  slot: EquipmentSlot;
  rarity: EquipmentRarity;
  scope: TalentScope;
  baseStats: Partial<Stats>;
  lifespan?: number;
}

export interface EquipmentInstance {
  uid: string;
  defId: string;
}

export const EQUIPMENT_POOL: EquipmentDef[] = [
  { id: 'iron-sword', name: '铁剑', description: '寻常铁匠铺所铸，胜在趁手。', slot: 'weapon', rarity: 'common', scope: 'general', baseStats: { health: 3, comprehension: 2 } },
  { id: 'jade-pendant', name: '温玉', description: '贴身佩戴可宁神静气。', slot: 'trinket', rarity: 'common', scope: 'general', baseStats: { mindset: 3 } },
  { id: 'cloth-robe', name: '粗布道袍', description: '虽不起眼，却经得起风霜。', slot: 'armor', rarity: 'common', scope: 'general', baseStats: { health: 4 } },
  { id: 'azure-sword', name: '青云剑', description: '剑身泛着淡淡青芒，灵气流转。', slot: 'weapon', rarity: 'rare', scope: 'cultivation', baseStats: { spirit: 5, comprehension: 3 } },
  { id: 'spirit-herb-pouch', name: '灵药囊', description: '收纳灵草的药囊，久用生香。', slot: 'trinket', rarity: 'rare', scope: 'cultivation', baseStats: { spirit: 4, health: 2 } },
  { id: 'talisman-armor', name: '护身宝甲', description: '刻有避劫符纹的宝甲。', slot: 'armor', rarity: 'epic', scope: 'cultivation', baseStats: { health: 10, spirit: 3 }, lifespan: 5 },
  { id: 'dragon-scale', name: '龙鳞铠', description: '以龙鳞锻造，刀枪难入。', slot: 'armor', rarity: 'epic', scope: 'fantasy', baseStats: { health: 12, mindset: 2 } },
  { id: 'arcane-staff', name: '橡木法杖', description: '与元素亲和的大法师之杖。', slot: 'weapon', rarity: 'rare', scope: 'fantasy', baseStats: { spirit: 6 } },
  { id: 'imperial-seal', name: '传国玉玺', description: '象征真龙天命的传国玉玺。', slot: 'trinket', rarity: 'legendary', scope: 'ancient', baseStats: { mindset: 8, comprehension: 4 }, lifespan: 5 },
  { id: 'immortal-peach', name: '蟠桃核', description: '仙人遗落的桃核，蕴含生机。', slot: 'trinket', rarity: 'legendary', scope: 'cultivation', baseStats: { health: 8, spirit: 8 }, lifespan: 10 },
];

export function getEquipmentDef(defId: string): EquipmentDef | undefined {
  return EQUIPMENT_POOL.find((e) => e.id === defId);
}

export function makeEquipmentInstance(defId: string, uid?: string): EquipmentInstance {
  return { uid: uid ?? createRandomId('equip'), defId };
}

const RANK_RARITY_WEIGHTS: Record<string, Partial<Record<EquipmentRarity, number>>> = {
  S: { legendary: 30, epic: 50, rare: 20 },
  A: { epic: 30, rare: 50, common: 20 },
  B: { rare: 35, common: 65 },
  C: { common: 85, rare: 15 },
  D: { common: 100 },
};

/** 结算掉落判定：按评级决定掉落概率与稀有度分布，使用真随机。 */
export function rollEquipmentDrop(
  rank: 'S' | 'A' | 'B' | 'C' | 'D',
  scope: TalentScope,
  random: () => number = trueRandom,
): EquipmentDef | undefined {
  const dropChance: Record<string, number> = { S: 0.85, A: 0.55, B: 0.3, C: 0.15, D: 0.08 };
  if (random() > (dropChance[rank] ?? 0.1)) return undefined;

  const weights = RANK_RARITY_WEIGHTS[rank] ?? { common: 100 };
  const total = Object.values(weights).reduce((a, b) => a + (b ?? 0), 0);
  let roll = random() * total;
  let rarity: EquipmentRarity = 'common';
  for (const [key, weight] of Object.entries(weights) as [EquipmentRarity, number][]) {
    roll -= weight;
    if (roll <= 0) { rarity = key; break; }
  }

  const preferred = EQUIPMENT_POOL.filter((e) => e.rarity === rarity && (e.scope === 'general' || e.scope === scope));
  const fallback = EQUIPMENT_POOL.filter((e) => e.rarity === rarity);
  const pool = preferred.length ? preferred : fallback.length ? fallback : EQUIPMENT_POOL;
  return pool[Math.floor(random() * pool.length) % pool.length];
}

export function effectiveEquipmentStats(def: EquipmentDef): Partial<Stats> {
  return { ...def.baseStats };
}
