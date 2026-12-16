import type { Scenario, Stats, WorldState } from './types.js';

export type Rank = 'S' | 'A' | 'B' | 'C' | 'D';
export type RankStyle = 'ancient' | 'cultivation' | 'fantasy' | 'modern';

export interface EndingRank {
  rank: Rank;
  score: number;
  title: string;
  reason: string;
}

const RANK_THRESHOLDS: { min: number; rank: Rank }[] = [
  { min: 550, rank: 'S' },
  { min: 450, rank: 'A' },
  { min: 350, rank: 'B' },
  { min: 250, rank: 'C' },
  { min: -Infinity, rank: 'D' },
];

const STYLE_NAMES: Record<RankStyle, string> = {
  ancient: '帝王谥号',
  cultivation: '道教仙神封号',
  fantasy: '西幻传奇称号',
  modern: '现代人生评级',
};

/** 根据世界标题、背景自动推断评级风格。 */
export function detectRankStyle(title: string, background = ''): RankStyle {
  const text = `${title} ${background}`;
  const lower = text.toLowerCase();
  if (/修仙|仙途|长生|筑基|金丹|元婴|化神|宗门|灵根|道友|飞升|渡劫|真君|真人/.test(text)) return 'cultivation';
  if (/魔法|法师|骑士|龙|精灵|矮人|兽人|魔王|勇者|地下城|西幻|奇幻|剑与|史诗/.test(lower)) return 'fantasy';
  if (/皇帝|王朝|帝国|诸侯|天子|丞相|将军|谥号|庙号|登基|一统|天下/.test(text)) return 'ancient';
  return 'modern';
}

export function resolveRankStyle(scenario: Scenario): RankStyle {
  return scenario.rankStyle ?? detectRankStyle(scenario.title, scenario.description);
}

function highestStat(stats: Stats): keyof Stats {
  let key: keyof Stats = 'health';
  let max = -Infinity;
  for (const k of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    if (stats[k] > max) { max = stats[k]; key = k; }
  }
  return key;
}

/** 确定性选择：同一局同一评级始终得到相同称号，便于分享。 */
function pickTitle(list: readonly string[], seed: number): string {
  if (list.length === 0) return '无名之辈';
  let sum = 0;
  for (let i = 0; i < 8; i++) sum = (sum * 31 + ((seed >>> (i * 4)) & 0xff)) >>> 0;
  return list[sum % list.length];
}

function rankTitle(style: RankStyle, rank: Rank, dominant: keyof Stats, seed: number): string {
  const titles: Record<RankStyle, Record<Rank, string[]>> = {
    ancient: {
      S: ['文皇帝（经纬天地）', '武皇帝（威强睿德）', '明皇帝（照临四方）', '宣皇帝（圣善周闻）'],
      A: ['景皇帝（布义行刚）', '昭皇帝（明德有功）', '懿皇帝（温柔贤善）', '惠皇帝（爱民好与）'],
      B: ['恭皇帝（尊贤贵义）', '靖皇帝（柔德安众）', '定皇帝（大虑静民）', '安皇帝（好和不争）'],
      C: ['炀皇帝（逆天虐民）', '灵皇帝（乱而不损）', '幽皇帝（壅遏不通）', '厉皇帝（杀戮无辜）'],
      D: ['废帝（不尸其位）', '荒帝（凶年无度）', '暴帝（残仁多杀）', '末帝（国破身亡）'],
    },
    cultivation: {
      S: ['大罗金仙', '混元圣人', '太乙救苦天尊', '玄都大法师'],
      A: ['真人', '天师', '真君', '元君'],
      B: ['散仙', '地仙', '灵官', '护法'],
      C: ['阴神', '鬼仙', '游魂', '精怪'],
      D: ['身死道消', '堕入轮回', '化为劫灰', '道消神散'],
    },
    fantasy: {
      S: ['传奇英雄（Legendary Hero）', '圣骑士之王', '大法师（Archmage）', '龙裔君主'],
      A: ['王国骑士', '高阶法师', '精灵游侠', '矮人领主'],
      B: ['冒险者', '佣兵队长', '见习法师', '圣殿侍从'],
      C: ['农夫', '逃犯', '学徒', '流浪汉'],
      D: ['哥布林口粮', '骷髅兵', '史莱姆', '被诅咒者'],
    },
    modern: {
      S: ['传奇人生', '时代楷模', '社会精英', '行业传奇'],
      A: ['成功人士', '行业翘楚', '知名人士', '人生赢家'],
      B: ['普通人', '上班族', '小职员', '平凡度日'],
      C: ['潦倒者', '边缘人', '失意者', '落魄中年'],
      D: ['流浪汉', '被遗忘者', '失败者', '社会弃子'],
    },
  };

  // 修仙背景按主导属性做语义微调：不替换评级，只影响同评级内的具体封号。
  if (style === 'cultivation' && rank !== 'D') {
    const prefix: Record<keyof Stats, string[]> = {
      health: ['肉身成圣·', '护法金刚·', '不坏真身·'],
      spirit: ['雷部正神·', '丹鼎真人·', '三昧真火·'],
      comprehension: ['悟道', '通玄', '天师'],
      mindset: ['清修', '心斋', '静虚'],
    };
    const pool = titles.cultivation[rank];
    const prefixList = prefix[dominant];
    // 把前缀与称号组合，保持列表长度。
    const combined = prefixList.flatMap((p) => pool.slice(0, 2).map((t) => `${p}${t}`));
    return pickTitle(combined, seed);
  }

  return pickTitle(titles[style][rank], seed);
}

export function evaluateEnding(state: WorldState, scenario: Scenario): EndingRank {
  const player = state.characters[state.playerId];
  const avgStat = (player.stats.health + player.stats.spirit + player.stats.comprehension + player.stats.mindset) / 4;
  const realmScore = player.realmIndex * 70;
  const statScore = avgStat * 2.5;
  const longevityScore = Math.min(100, (player.age / Math.max(1, player.lifespan)) * 100);

  let endingScore = 50;
  let reason = '未竟之路';
  if (state.ending?.includes('飞升') || state.ending?.includes('圆满')) {
    endingScore = 400;
    reason = '登临至高';
  } else if (state.ending?.includes('寿终')) {
    endingScore = 250;
    reason = '寿终正寝';
  } else if (state.ending?.includes('陨落')) {
    endingScore = 50;
    reason = '中途陨落';
  } else {
    endingScore = 350;
    reason = '命运转折';
  }

  // 汇总已解锁隐藏分支的加成与专属称号。
  let bonus = 0;
  let secretTitle: string | undefined;
  for (const branch of scenario.hiddenBranches ?? []) {
    if (!state.flags.includes(`secret:${branch.id}`)) continue;
    bonus += branch.rankBonus ?? 0;
    if (branch.secretTitle) {
      secretTitle = branch.secretTitle;
      reason = `隐藏分支「${branch.title}」`;
    }
  }
  if (state.ending && !/飞升|圆满|寿终|陨落/.test(state.ending)) {
    const hidden = (scenario.hiddenBranches ?? []).find((b) => b.ending === 'immediate' && state.flags.includes(`secret:${b.id}`));
    if (hidden) {
      endingScore = 420;
      reason = `隐藏结局「${hidden.title}」`;
    }
  }

  const score = Math.round(endingScore + realmScore + statScore + longevityScore + bonus);
  const rank = RANK_THRESHOLDS.find((t) => score >= t.min)!.rank;
  const style = resolveRankStyle(scenario);
  const dominant = highestStat(player.stats);
  const title = rankTitle(style, rank, dominant, state.seed);

  return {
    rank, score, title, reason,
    ...(secretTitle ? { secretTitle } : {}),
    ...(bonus ? { bonus } : {}),
  };
}

export function rankStyleName(scenario: Scenario): string {
  return STYLE_NAMES[resolveRankStyle(scenario)];
}
