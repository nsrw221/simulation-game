import { nextRandom } from '../core/rng.js';
import type { Character, Scenario, WorldState } from '../core/types.js';
import { cultivationEvents } from './cultivation-events.js';

const CULTIVATION_REALMS = ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'];

interface EmergentNpcTemplate {
  id: string;
  name: string;
  age: number;
  goal: string;
  traits: string[];
  realmIndex: number;
  lastAction: string;
}

const EMERGENT_NPC_TEMPLATES: EmergentNpcTemplate[] = [
  { id: 'npc_liu', name: '柳青禾', age: 19, goal: '在坊市开一间自己的药铺', traits: ['细心', '倔强'], realmIndex: 1, lastAction: '初来乍到，在坊市打听药材行情。' },
  { id: 'npc_zhao', name: '赵铁山', age: 28, goal: '拜入青云宗外门', traits: ['直率', '好武'], realmIndex: 1, lastAction: '在山门外等了半日，仍未见到执事。' },
  { id: 'npc_bai', name: '白芷', age: 22, goal: '寻找失散多年的兄长', traits: ['沉静', '机敏'], realmIndex: 1, lastAction: '一路打听消息，在茶棚歇脚。' },
  { id: 'npc_shen', name: '沈砚', age: 31, goal: '写一部记载山川灵物的游记', traits: ['博学', '懒散'], realmIndex: 1, lastAction: '在旧书摊前翻看了一下午。' },
];

function isNpcDead(npc: Character): boolean {
  return npc.stats.health <= 0 || (npc.lastAction ?? '').includes('坐化');
}

/** 同行者：有目标、好感与记忆的 NPC，随年份自主演化。 */
function makeNpc(id: string, name: string, age: number, goal: string, traits: string[]): Character {
  return {
    id,
    name,
    age,
    lifespan: 130,
    realmIndex: 1,
    stats: { health: 80, spirit: 40, comprehension: 55, mindset: 50 },
    traits,
    memory: [],
    goal,
    affinity: 50,
    lastAction: '与你初识于山道。',
  };
}

/** 每年结算后演化同行者：好感变化、自主修行、与玩家交互，返回当年动态。 */
function evolveYear(state: WorldState): string[] {
  const news: string[] = [];
  const player = state.characters[state.playerId];
  for (const npc of Object.values(state.characters)) {
    if (npc.id === state.playerId) continue;
    npc.age += 1;
    const actedByPlayer = npc.lastActionYear === state.year;
    const updateAction = (text: string) => {
      if (!actedByPlayer) npc.lastAction = text;
    };
    npc.lastActionYear = state.year;
    npc.affinity = Math.max(0, Math.min(100, (npc.affinity ?? 50)));
    const { value, nextState } = nextRandom(state.rngState);
    state.rngState = nextState;

    if (npc.age >= npc.lifespan) {
      if (!npc.lastAction?.includes('坐化')) {
        npc.lastAction = '寿元已尽，安然坐化。';
        news.push(`${npc.name}坐化了，你想起与他的最后一面。`);
        player.stats.mindset = Math.max(0, player.stats.mindset - 4);
      }
      continue;
    }

    const affinity = npc.affinity ?? 50;
    if (value < 0.18) {
      // 高好感相助，低好感疏远，关系真正改写你的年份。
      if (affinity >= 60) {
        updateAction('得知你的近况，专程送来一匣灵丹。');
        player.stats.health = Math.min(100, player.stats.health + 8);
        npc.affinity = Math.min(100, affinity + 3);
        npc.memory.push(`第${state.year}年：念及旧谊，为${player.name}送来灵丹。`);
        news.push(`${npc.name}念及旧谊，赠你一匣灵丹（气血 +8）。`);
      } else if (affinity <= 30) {
        updateAction('在坊市散播对你不利的流言。');
        player.stats.mindset = Math.max(0, player.stats.mindset - 6);
        npc.memory.push(`第${state.year}年：在坊市散布关于${player.name}的流言。`);
        news.push(`${npc.name}与你交恶，坊间流言令你的心境蒙尘（心性 -6）。`);
      } else {
        updateAction('在山道上远远望见你，驻足片刻便离开了。');
      }
    } else if (value < 0.45) {
      // 各自修行：境界缓慢追赶或拉开差距。
      if (npc.stats.spirit >= 40 && npc.realmIndex < CULTIVATION_REALMS.length - 1) {
        npc.realmIndex += 1;
        npc.lifespan += 30;
        npc.stats.spirit = 10;
        npc.stats.health = Math.min(100, npc.stats.health + 10);
        updateAction('闭关多日，境界更进一层。');
        news.push(`听闻${npc.name}破境成功，宗门上下一片哗然。`);
      } else {
        npc.stats.spirit = Math.min(100, npc.stats.spirit + 12);
        updateAction('在静室中吐纳，灵力缓缓增长。');
      }
    } else if (value < 0.75) {
      updateAction('下了一趟山，在坊市换回些山野见闻。');
    } else {
      updateAction('在院中打坐，日子平静。');
    }
    // 好感随共同经历缓慢漂移：玩家顺遂则有人亲近，有人嫉妒。
    const currentAffinity = npc.affinity ?? affinity;
    if (player.realmIndex > npc.realmIndex) npc.affinity = Math.max(0, currentAffinity - 1);
    else if (player.realmIndex < npc.realmIndex) npc.affinity = Math.min(100, currentAffinity + 1);
  }

  // 同行者之间的关系随时间缓慢变化；极端变化会进入当年动态。
  const livingNpcs = Object.values(state.characters).filter((npc) => npc.id !== state.playerId && !isNpcDead(npc));
  for (let i = 0; i < livingNpcs.length; i++) {
    for (let j = i + 1; j < livingNpcs.length; j++) {
      const a = livingNpcs[i];
      const b = livingNpcs[j];
      const previous = a.relationships?.[b.id] ?? 50;
      const { value, nextState } = nextRandom(state.rngState);
      state.rngState = nextState;
      const delta = value < 0.18 ? 1 : value > 0.86 ? -1 : 0;
      if (delta === 0) continue;
      const nextA = Math.max(0, Math.min(100, previous + delta));
      const nextB = Math.max(0, Math.min(100, (b.relationships?.[a.id] ?? 50) + delta));
      a.relationships = { ...(a.relationships ?? {}), [b.id]: nextA };
      b.relationships = { ...(b.relationships ?? {}), [a.id]: nextB };
      const pairKey = [a.id, b.id].sort().join(':');
      if (previous < 75 && nextA >= 75 && !state.flags.includes(`bond:${pairKey}`)) {
        state.flags.push(`bond:${pairKey}`);
        news.push(`${a.name}与${b.name}意气相投，成了至交。`);
      } else if (previous > 25 && nextA <= 25 && !state.flags.includes(`rift:${pairKey}`)) {
        state.flags.push(`rift:${pairKey}`);
        news.push(`${a.name}与${b.name}之间起了嫌隙。`);
      }
    }
  }

  // NPC 涌现：每年有一定机会遇到新人物，最多保留 4 位涌现同行者。
  if (Object.keys(state.characters).length < 7) {
    const { value, nextState } = nextRandom(state.rngState);
    state.rngState = nextState;
    if (value < 0.2) {
      const template = EMERGENT_NPC_TEMPLATES.find((item) => !state.characters[item.id]);
      if (template) {
        const newcomer = makeNpc(template.id, template.name, template.age, template.goal, template.traits);
        newcomer.realmIndex = template.realmIndex;
        newcomer.lastAction = template.lastAction;
        newcomer.lastActionYear = state.year;
        newcomer.relationships = {};
        for (const other of Object.values(state.characters)) {
          if (other.id === state.playerId || other.id === newcomer.id || isNpcDead(other)) continue;
          newcomer.relationships[other.id] = 50;
          other.relationships = { ...(other.relationships ?? {}), [newcomer.id]: 50 };
        }
        state.characters[newcomer.id] = newcomer;
        news.push(`${template.name}出现在你的生活里：${template.goal}。`);
      }
    }
  }
  return news;
}

export const cultivationScenario: Scenario = {
  id: 'cultivation',
  title: '缥缈仙途',
  description: '从凡人散修起步，在宗门倾轧、雷劫心魔间求一线长生。',
  realms: CULTIVATION_REALMS,
  rankStyle: 'cultivation',
  autoBreakthrough: true,
  evolveYear,
  worldRules: {
    taboo: [
      '凡人无灵根，不可御空飞行或凭空呼风唤雨。',
      '未得古修传承或前辈指点，不可凭空知晓上古禁制解法。',
      '气血垂危时不可强行突破大境界。',
    ],
    constraints: [
      {
        id: 'mortal-flight',
        description: '凡人不可御空',
        forbiddenKeywords: ['凡人御空', '御剑飞行', '凭空飞行', '踏空而行'],
        unless: { minRealm: 2 },
        penalty: { stats: { health: -15 }, addMemory: '强御虚空，摔落受伤' },
        message: '灵气未足便强御虚空，反被罡风摔落，气血大损。',
      },
      {
        id: 'forbidden-tribulation',
        description: '重伤不可渡劫',
        forbiddenFlags: ['thunder-tempered', 'inheritance'],
        forbiddenKeywords: ['强行渡劫', '硬抗天雷'],
        unless: { stats: { health: 25 } },
        penalty: { stats: { health: -25, mindset: -8 }, addMemory: '重伤强渡雷劫，经脉寸断' },
        message: '重伤之躯强抗天雷，雷火入体，道基几乎崩毁。',
      },
    ],
  },
  hiddenBranches: [
    {
      id: 'sword-heart',
      title: '剑心通明',
      narration:
        '演武场上经年磨砺，你终于在一招一式间窥见剑心本质。那些曾让你困惑的招式忽然安静下来，像被一只手轻轻按在了该在的位置。',
      requirement: {
        requiredFlags: ['sect-member'],
        stats: { mindset: 65, comprehension: 55 },
        minRealm: 1,
      },
      reward: { stats: { comprehension: 8, mindset: 5 }, setFlag: 'sword-heart', addMemory: '悟出剑心通明' },
      rankBonus: 45,
      secretTitle: '剑心通明的问道者',
    },
    {
      id: 'reincarnate',
      title: '轮回逆命',
      narration:
        '一缕残魂未散，执念牵引你在奈何桥前停下了脚步。忘川的水雾漫过脚踝，你没有接过那碗汤，转身走回了来路。',
      requirement: {
        dead: true,
        stats: { mindset: 55 },
      },
      reward: { stats: { mindset: 10 }, setFlag: 'reincarnated', addMemory: '轮回未饮孟婆汤' },
      ending: 'immediate',
      rankBonus: 80,
      secretTitle: '逆命轮回者',
    },
    {
      id: 'ascend',
      title: '白日飞升',
      narration:
        '霞光万道，紫气东来，你历经磨砺终于功德圆满，踏云而去。山下的城门、渡口与旧院在脚下渐渐缩成一片模糊的灯火。',
      requirement: {
        minRealm: 5,
        stats: { spirit: 60, mindset: 60 },
      },
      reward: { setFlag: 'ascended' },
      rankBonus: 60,
      secretTitle: '白日飞升的谪仙人',
    },
  ],
  createInitialState(mode, seed) {
    const npcSu = makeNpc('npc_su', '苏晚晴', 17, '成为青云宗内门弟子', ['好胜', '重情']);
    const npcMo = makeNpc('npc_mo', '莫老樵', 61, '守着山门看尽人来人往', ['豁达', '健谈']);
    npcSu.relationships = { npc_mo: 55 };
    npcMo.relationships = { npc_su: 55 };
    return {
      version: 2,
      scenarioId: 'cultivation',
      mode,
      autoPlay: false,
      seed,
      rngState: seed,
      year: 1,
      month: 1,
      week: 1,
      timeUnit: 'month',
      turn: 0,
      playerId: 'player',
      characters: {
        player: {
          id: 'player',
          name: '无名散修',
          age: 16,
          lifespan: 80,
          realmIndex: 0,
          stats: { health: 80, spirit: 30, comprehension: 50, mindset: 50 },
          traits: ['勤恳', '谨慎'],
          memory: ['离开山村，踏上求仙之路。'],
        },
        npc_su: npcSu,
        npc_mo: npcMo,
      },
      flags: [],
      log: [{ turn: 0, year: 1, text: '你带着半卷残破功法，在晨雾里回头看了一眼山村，踏上了求仙的山道。' }],
      timeline: [],
      society: { stability: 50, prosperity: 50 },
      status: 'playing',
    };
  },
  eventPool: cultivationEvents,
};
