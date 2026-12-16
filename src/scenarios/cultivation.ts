import { nextRandom } from '../core/rng.js';
import type { Character, Scenario, WorldState } from '../core/types.js';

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
        npc.lastAction = '得知你的近况，专程送来一匣灵丹。';
        player.stats.health = Math.min(100, player.stats.health + 8);
        npc.affinity = Math.min(100, affinity + 3);
        news.push(`${npc.name}念及旧谊，赠你一匣灵丹（气血 +8）。`);
      } else if (affinity <= 30) {
        npc.lastAction = '在坊市散播对你不利的流言。';
        player.stats.mindset = Math.max(0, player.stats.mindset - 6);
        news.push(`${npc.name}与你交恶，坊间流言令你的心境蒙尘（心性 -6）。`);
      }
    } else if (value < 0.45) {
      // 各自修行：境界缓慢追赶或拉开差距。
      if (npc.stats.spirit >= 40 && npc.realmIndex < 3) {
        npc.realmIndex += 1;
        npc.stats.spirit = 10;
        npc.lastAction = '闭关多日，境界更进一层。';
        news.push(`听闻${npc.name}破境成功，宗门上下一片哗然。`);
      } else {
        npc.stats.spirit = Math.min(100, npc.stats.spirit + 12);
      }
    }
    // 好感随共同经历缓慢漂移：玩家顺遂则有人亲近，有人嫉妒。
    if (player.realmIndex > npc.realmIndex) npc.affinity = Math.max(0, affinity - 1);
    else if (player.realmIndex < npc.realmIndex) npc.affinity = Math.min(100, affinity + 1);
  }
  return news;
}

export const cultivationScenario: Scenario = {
  id: 'cultivation',
  title: '缥缈仙途',
  description: '从凡人散修起步，在宗门倾轧、雷劫心魔间求一线长生。',
  realms: ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'],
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
      narration: '演武场上经年磨砺，你终于在一招一式间窥见剑心本质。',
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
      narration: '一缕残魂未散，执念牵引你在奈何桥前停下了脚步。',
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
      narration: '霞光万道，紫气东来，你历经磨砺终于功德圆满，踏云而去。',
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
    return {
      version: 2,
      scenarioId: 'cultivation',
      mode,
      autoPlay: false,
      seed,
      rngState: seed,
      year: 1,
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
        npc_su: makeNpc('npc_su', '苏晚晴', 17, '成为青云宗内门弟子', ['好胜', '重情']),
        npc_mo: makeNpc('npc_mo', '莫老樵', 61, '守着山门看尽人来人往', ['豁达', '健谈']),
      },
      flags: [],
      log: [{ turn: 0, year: 1, text: '你带着半卷残破功法，踏入修仙界。' }],
      timeline: [],
      society: { stability: 50, prosperity: 50 },
      status: 'playing',
    };
  },
  eventPool: [
    {
      id: 'herb-valley',
      title: '灵药谷奇遇',
      narration: '你在后山采药时，发现一株被妖兽看守的三百年份的紫灵芝。',
      weight: 3,
      choices: [
        {
          id: 'sneak',
          label: '趁妖兽沉睡偷偷采摘',
          outcomeText: '侥幸得手，炼化后灵力大涨，但受了些轻伤。',
          effect: { stats: { spirit: 15, health: -5 }, addMemory: '灵药谷采得紫灵芝' },
        },
        {
          id: 'fight',
          label: '正面击杀妖兽夺取灵药',
          outcomeText: '一番苦战险胜，气血受损，却磨砺了心性。',
          effect: { stats: { spirit: 10, health: -20, mindset: 8 } },
        },
        {
          id: 'leave',
          label: '不冒风险，转身离去',
          outcomeText: '平安无事，心中略有遗憾。',
          effect: { stats: { mindset: 2 } },
        },
      ],
    },
    {
      id: 'sect-invite',
      title: '宗门招新',
      narration: '青云宗开山收徒，执事看你根骨尚可，递来一张入门符诏。苏晚晴也在应试的人群中。',
      weight: 2,
      choices: [
        {
          id: 'join',
          label: '拜入宗门，领取月例资源',
          outcomeText: '得授基础吐纳法，灵力渐稳，寿命亦有所增。',
          effect: { stats: { spirit: 12, mindset: 5 }, lifespan: 5, setFlag: 'sect-member', society: { stability: 2 } },
        },
        {
          id: 'refuse',
          label: '婉拒，继续做个逍遥散修',
          outcomeText: '无拘无束，于市井中磨炼悟性。',
          effect: { stats: { comprehension: 6 } },
        },
      ],
    },
    {
      id: 'inner-demon',
      title: '心魔滋生',
      narration: '连续闭关后，你发现自己急于求成，识海中泛起一丝走火入魔的征兆。',
      weight: 2,
      minRealm: 1,
      choices: [
        {
          id: 'meditate',
          label: '停止修炼，静坐观想清心咒',
          outcomeText: '灵台重归清明，心性与悟性均有精进。',
          effect: { stats: { mindset: 12, comprehension: 5, spirit: -5 } },
        },
        {
          id: 'force',
          label: '强压心魔，继续冲击瓶颈',
          outcomeText: '经脉受损，气血大亏，好在撑住了道心。',
          effect: { stats: { health: -25, spirit: 10, mindset: -8 } },
        },
      ],
    },
    {
      id: 'ancient-cave',
      title: '古修洞府',
      narration: '一次山雨冲刷出古老的石门，门后似有强大的禁制波动。',
      weight: 1,
      minRealm: 2,
      choices: [
        {
          id: 'explore',
          label: '破解禁制，探索洞府',
          outcomeText: '觅得上古丹方与极品灵石，修为更进一层。',
          effect: { stats: { spirit: 20, comprehension: 10, health: -5 }, addMemory: '古修洞府觅得丹方' },
        },
        {
          id: 'seal',
          label: '重新封好石门，不泄机缘',
          outcomeText: '你决定独守这份秘密，日后另寻时机。',
          effect: { setFlag: 'cave-secret', stats: { mindset: 5 } },
        },
      ],
    },
    {
      id: 'cave-return',
      title: '重返洞府',
      narration: '你按当年记下的暗记重回古修洞府，禁制已被岁月磨去大半。',
      weight: 3,
      minRealm: 2,
      requiredFlag: 'cave-secret',
      once: true,
      choices: [
        {
          id: 'open',
          label: '开启尘封的内室',
          outcomeText: '内室中竟是一位坐化前辈的完整传承，你受益匪浅。',
          effect: { stats: { comprehension: 15, spirit: 15 }, setFlag: 'inheritance', addMemory: '获得古修传承' },
        },
        {
          id: 'share',
          label: '邀苏晚晴一同开启',
          outcomeText: '她欠你一个大人情，你们的关系更近了一步。',
          effect: { stats: { comprehension: 8 }, setFlag: 'shared-inheritance' },
        },
      ],
    },
    {
      id: 'world-event',
      title: '天地异象',
      narration: '夜观天象，东方紫气东来三万里，似有仙人讲道。',
      weight: 1,
      choices: [
        {
          id: 'listen',
          label: '远赴东方聆听大道之音',
          outcomeText: '道韵洗礼神魂，悟性大增。',
          effect: { stats: { comprehension: 12, spirit: 8 }, society: { prosperity: 3 } },
        },
        {
          id: 'cultivate',
          label: '闭门感悟自身功法',
          outcomeText: '厚积薄发，灵力充盈。',
          effect: { stats: { spirit: 14, mindset: 3 } },
        },
        {
          id: 'fly',
          label: '御剑飞行赶去东方',
          outcomeText: '你祭起飞剑踏空而行，引得路人纷纷侧目。',
          effect: { stats: { spirit: 12, health: 2 }, addMemory: '初次御剑飞行' },
        },
      ],
    },
    {
      id: 'old-friend',
      title: '故人来访',
      narration: '莫老樵拎着一壶浊酒来访，笑说山下的桃树又开了一轮。',
      weight: 2,
      choices: [
        {
          id: 'drink',
          label: '与他对饮，听他讲旧年掌故',
          outcomeText: '老人的故事里藏着修行的道理，你听得入神。',
          effect: { stats: { mindset: 6, comprehension: 4 }, addMemory: '听莫老樵讲古' },
        },
        {
          id: 'decline',
          label: '以修炼为由婉拒',
          outcomeText: '老人也不恼，留下一句「弦太紧易断」便走了。',
          effect: { stats: { spirit: 6, mindset: -3 } },
        },
      ],
    },
    {
      id: 'rival-duel',
      title: '同门论剑',
      narration: '苏晚晴在演武场上当众邀你切磋，说想看看这些年你到底长进了多少。',
      weight: 2,
      minRealm: 1,
      requiredFlag: 'sect-member',
      choices: [
        {
          id: 'accept',
          label: '全力应战',
          outcomeText: '一番酣战不分胜负，两人都对彼此刮目相看。',
          effect: { stats: { health: -8, mindset: 6, comprehension: 4 } },
        },
        {
          id: 'yield',
          label: '三招之后含笑认输',
          outcomeText: '她愣了一下，收剑时嘴角却翘了起来。',
          effect: { stats: { mindset: 4 } },
        },
      ],
    },
    {
      id: 'tribulation',
      title: '雷劫将至',
      narration: '你体内灵力鼓荡如沸，天边劫云低垂——突破大境界的雷劫躲不过去了。',
      weight: 3,
      minRealm: 3,
      requiredFlag: 'inheritance',
      once: true,
      choices: [
        {
          id: 'face',
          label: '依传承法门硬抗天雷',
          outcomeText: '九道紫雷劈落，你浴雷而立，道基愈发凝实。',
          effect: { stats: { health: -15, spirit: 20, mindset: 8 }, setFlag: 'thunder-tempered', society: { stability: 3 } },
        },
        {
          id: 'array',
          label: '布下避雷大阵分流',
          outcomeText: '大阵替你挡下大半雷威，只是灵石消耗一空。',
          effect: { stats: { health: -5, spirit: -8, mindset: 3 } },
        },
      ],
    },
  ],
};
