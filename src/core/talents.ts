import type { Stats } from './types.js';

/** 真随机：只使用系统熵源；缺少安全熵源时明确失败，不静默降级为伪随机。 */
export function trueRandom(): number {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('当前环境不支持安全随机数，已停止天赋抽取与合成。');
  }
  const buf = new Uint32Array(1);
  c.getRandomValues(buf);
  return buf[0] / 4294967296;
}

export function createRandomId(prefix: string): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return `${prefix}-${c.randomUUID()}`;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('当前环境无法生成安全 ID。');
  return `${prefix}-${Array.from(c.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('-')}`;
}

export type TalentCategory = 'sword' | 'alchemy' | 'strategy' | 'body' | 'fortune' | 'arcane';
export const TALENT_CATEGORIES: Record<TalentCategory, string> = {
  sword: '剑道',
  alchemy: '丹道',
  strategy: '谋略',
  body: '体修',
  fortune: '福缘',
  arcane: '术法',
};

export type TalentStars = 1 | 2 | 3 | 4 | 5;
export const MAX_TALENT_STARS: TalentStars = 5;
export type TalentScope = 'general' | 'cultivation' | 'ancient' | 'fantasy' | 'modern';

export interface TalentDef {
  id: string;
  name: string;
  description: string;
  category: TalentCategory;
  scope: TalentScope;
  /** ★1 时的属性加成；升星按倍率成长。 */
  baseStats: Partial<Stats>;
}

export interface TalentInstance {
  uid: string;
  defId: string;
  stars: TalentStars;
}

/** 星级效果倍率：★1 ×1、★2 ×1.8、★3 ×3、★4 ×5、★5 ×8。 */
export const STAR_MULTIPLIER: Record<TalentStars, number> = { 1: 1, 2: 1.8, 3: 3, 4: 5, 5: 8 };

/** 同类同星两颗合成下一星的初始成功率，逐级缩减。 */
export const SYNTHESIS_RATES: Record<Exclude<TalentStars, 5>, number> = {
  1: 0.75,
  2: 0.5,
  3: 0.3,
  4: 0.15,
};

/** 失败时两颗同星天赋全部化为星尘：每颗按星级 × 20，两颗合计。 */
export function synthesisFailureStardust(stars: TalentStars): number {
  return stars * 20 * 2;
}

export const TALENT_DEFS: TalentDef[] = [
  { id: 'sword-bone', name: '剑骨天成', category: 'sword', scope: 'general', description: '天生亲近剑器，悟性略高。', baseStats: { comprehension: 4, health: 2 } },
  { id: 'sword-azure', name: '青云剑意', category: 'sword', scope: 'cultivation', description: '曾观剑修演武，灵台留有剑意。', baseStats: { comprehension: 5, spirit: 3 } },
  { id: 'alchemy-furnace', name: '丹炉初成', category: 'alchemy', scope: 'general', description: '熟悉药材火候，气海中灵气充盈。', baseStats: { spirit: 4, health: 2 } },
  { id: 'alchemy-root', name: '紫芝灵根', category: 'alchemy', scope: 'cultivation', description: '服食灵草后生出的温和灵根。', baseStats: { spirit: 6, health: 4 } },
  { id: 'strategy-mind', name: '谋定后动', category: 'strategy', scope: 'general', description: '凡事多想一步，心境沉稳。', baseStats: { mindset: 4, comprehension: 2 } },
  { id: 'strategy-emperor', name: '帝王心术', category: 'strategy', scope: 'ancient', description: '洞悉人心向背，善于权衡。', baseStats: { mindset: 5, comprehension: 4 } },
  { id: 'strategy-biz', name: '商业嗅觉', category: 'strategy', scope: 'modern', description: '对机会与价值有敏锐判断。', baseStats: { comprehension: 5, mindset: 3 } },
  { id: 'body-iron', name: '铁骨铜筋', category: 'body', scope: 'general', description: '自幼劳作，筋骨强健。', baseStats: { health: 8 } },
  { id: 'body-dao', name: '不坏道体', category: 'body', scope: 'cultivation', description: '肉身经过灵气淬炼。', baseStats: { health: 10, spirit: 2 } },
  { id: 'body-dragon', name: '龙血之躯', category: 'body', scope: 'fantasy', description: '传说中带有龙族血脉。', baseStats: { health: 10, mindset: 2 } },
  { id: 'fortune-star', name: '福星高照', category: 'fortune', scope: 'general', description: '运气总比旁人好上一些。', baseStats: { comprehension: 3, mindset: 3 } },
  { id: 'fortune-immortal', name: '仙缘深厚', category: 'fortune', scope: 'cultivation', description: '冥冥之中似有仙缘牵引。', baseStats: { comprehension: 4, mindset: 4 } },
  { id: 'fortune-dragon', name: '真龙气运', category: 'fortune', scope: 'ancient', description: '生而带有几分龙气。', baseStats: { mindset: 6, health: 3 } },
  { id: 'fortune-people', name: '人脉广结', category: 'fortune', scope: 'modern', description: '朋友遍天下，遇事有人帮衬。', baseStats: { mindset: 4, health: 4 } },
  { id: 'arcane-glimmer', name: '灵光乍现', category: 'arcane', scope: 'general', description: '时有奇思妙想，灵力更易凝聚。', baseStats: { spirit: 6 } },
  { id: 'arcane-aether', name: '奥术亲和', category: 'arcane', scope: 'fantasy', description: '对魔法元素有天然亲和力。', baseStats: { spirit: 6, comprehension: 4 } },
];

export function getTalentDef(defId: string): TalentDef | undefined {
  return TALENT_DEFS.find((d) => d.id === defId);
}

export function talentScopeOf(scope: TalentScope): TalentDef[] {
  return TALENT_DEFS.filter((d) => d.scope === 'general' || d.scope === scope);
}

export function effectiveTalentStats(talent: TalentInstance, defs = TALENT_DEFS): Partial<Stats> {
  const def = defs.find((d) => d.id === talent.defId);
  if (!def) return {};
  const factor = STAR_MULTIPLIER[talent.stars] ?? 1;
  const result: Partial<Stats> = {};
  for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    const base = def.baseStats[key];
    if (base) result[key] = Math.round(base * factor);
  }
  return result;
}

export function makeTalentInstance(defId: string, stars: TalentStars = 1, uid?: string): TalentInstance {
  return {
    uid: uid ?? createRandomId('talent'),
    defId,
    stars,
  };
}

export interface SynthesisCheck {
  ok: boolean;
  reason?: string;
  rate?: number;
  category?: TalentCategory;
  nextStars?: TalentStars;
}

/** 同类（同类别）且同星级、未满星的两颗天赋才可合成。 */
export function checkSynthesis(a: TalentInstance, b: TalentInstance, defs = TALENT_DEFS): SynthesisCheck {
  if (a.uid === b.uid) return { ok: false, reason: '需要选择两个不同的天赋' };
  if (a.stars >= MAX_TALENT_STARS || b.stars >= MAX_TALENT_STARS) return { ok: false, reason: '已达最高星级' };
  if (a.stars !== b.stars) return { ok: false, reason: '需要两颗星级相同的天赋' };
  const da = defs.find((d) => d.id === a.defId);
  const db = defs.find((d) => d.id === b.defId);
  if (!da || !db) return { ok: false, reason: '天赋定义不存在' };
  if (da.category !== db.category) {
    return { ok: false, reason: `需要同类天赋：${TALENT_CATEGORIES[da.category]} 与 ${TALENT_CATEGORIES[db.category]} 不同类` };
  }
  const rate = SYNTHESIS_RATES[a.stars as Exclude<TalentStars, 5>];
  return { ok: true, rate, category: da.category, nextStars: (a.stars + 1) as TalentStars };
}

export interface SynthesisResult {
  success: boolean;
  rate: number;
  category: TalentCategory;
  consumed: [TalentInstance, TalentInstance];
  result?: TalentInstance;
  /** 失败时两颗天赋化为星尘返还。 */
  stardustGained: number;
}

/**
 * 合成同类同星级天赋：
 * - 成功率逐级递减（75% → 50% → 30% → 15%），使用真随机。
 * - 失败时主天赋与材料天赋全部消失，化为星尘。
 */
export function synthesizeTalents(
  inventory: readonly TalentInstance[],
  uidA: string,
  uidB: string,
  random: () => number = trueRandom,
  defs = TALENT_DEFS,
): { inventory: TalentInstance[]; result: SynthesisResult } {
  const a = inventory.find((t) => t.uid === uidA);
  const b = inventory.find((t) => t.uid === uidB);
  if (!a || !b) throw new Error('找不到要合成的天赋');
  const check = checkSynthesis(a, b, defs);
  if (!check.ok) throw new Error(check.reason ?? '无法合成');

  const rate = check.rate!;
  const stars = a.stars;
  const rest = inventory.filter((t) => t.uid !== uidA && t.uid !== uidB);
  const success = random() < rate;

  if (!success) {
    // 全损机制：两颗天赋全部化为星尘。
    const stardustGained = synthesisFailureStardust(a.stars);
    return {
      inventory: rest,
      result: { success: false, rate, category: check.category!, consumed: [a, b], stardustGained },
    };
  }

  // 成功后从同类（同世界观/通用）天赋池中随机得到一颗更高星级天赋。
  const pool = defs.filter((d) => d.category === check.category);
  const def = pool[Math.floor(random() * pool.length) % pool.length] ?? defs.find((d) => d.id === a.defId)!;
  const created = makeTalentInstance(def.id, (stars + 1) as TalentStars);
  return {
    inventory: [...rest, created],
    result: { success: true, rate, category: check.category!, consumed: [a, b], result: created, stardustGained: 0 },
  };
}
