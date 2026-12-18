import { nextRandom, pickWeighted } from '../core/rng.js';
import {
  generateCharacterFromArchetype, type CharacterArchetype, type GoalCategory,
} from '../core/character-gen.js';
import {
  composeChoices, type ChoiceSource, type EventSituation,
} from '../core/event-composition.js';
import { isCharacterDead } from '../core/rules.js';
import { clampGrowthStat } from '../core/stat-capacity.js';
import { GROWTH_RULES_VERSION, GROWTH_SAVE_VERSION } from '../core/growth-rules.js';
import type {
  Character, Choice, ChoiceEffect, GameMode, Scenario, ScenarioEvent, Stats, TurnPresentation, WorldState,
} from '../core/types.js';
import { applyCompanionSceneDisplay } from './companion-scenes.js';
import { cultivationEvents } from './cultivation-events.js';
import { carriesGuardProgress, guardRequestSource } from './guard-request.js';

const CULTIVATION_REALMS = ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'];

function createCultivationInitialState(mode: GameMode, seed: number, growthRules: boolean): WorldState {
  const companions = Object.fromEntries(INITIAL_COMPANIONS.map((template) => [template.id, makeCompanion(template)]));
  return {
    version: growthRules ? GROWTH_SAVE_VERSION : 2,
    ...(growthRules ? {
      growthRules: GROWTH_RULES_VERSION,
      growth: { cultivation: 0, prepared: false, consolidated: false, breathWeeks: 0 },
    } : {}),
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
      ...companions,
    },
    flags: [],
    log: [{ turn: 0, year: 1, text: '你带着半卷残破功法，在晨雾里回头看了一眼山村，踏上了求仙的山道。' }],
    timeline: [],
    society: { stability: 50, prosperity: 50 },
    status: 'playing',
  };
}

/** 作者编写的静态人物定义；不包含局内记忆、气血等运行时状态。 */
export interface CompanionTemplate {
  id: string;
  name: string;
  age: number;
  goal: string;
  traits: readonly string[];
  realmIndex?: number;
  affinity?: number;
  lastAction?: string;
  relationships?: Readonly<Record<string, number>>;
}

export const INITIAL_COMPANIONS: readonly CompanionTemplate[] = [
  {
    id: 'npc_su', name: '苏晚晴', age: 17, goal: '成为青云宗内门弟子', traits: ['好胜', '重情'],
    relationships: { npc_mo: 55 },
  },
  {
    id: 'npc_mo', name: '莫老樵', age: 61, goal: '守着山门看尽人来人往', traits: ['豁达', '健谈'],
    relationships: { npc_su: 55 },
  },
];

export const EMERGENT_NPC_TEMPLATES: readonly CompanionTemplate[] = [
  { id: 'npc_liu', name: '柳青禾', age: 19, goal: '在坊市开一间自己的药铺', traits: ['细心', '倔强'], realmIndex: 1, lastAction: '初来乍到，在坊市打听药材行情。' },
  { id: 'npc_zhao', name: '赵铁山', age: 28, goal: '拜入青云宗外门', traits: ['直率', '好武'], realmIndex: 1, lastAction: '在山门外等了半日，仍未见到执事。' },
  { id: 'npc_bai', name: '白芷', age: 22, goal: '寻找失散多年的兄长', traits: ['沉静', '机敏'], realmIndex: 1, lastAction: '一路打听消息，在茶棚歇脚。' },
  { id: 'npc_shen', name: '沈砚', age: 31, goal: '写一部记载山川灵物的游记', traits: ['博学', '懒散'], realmIndex: 1, lastAction: '在旧书摊前翻看了一下午。' },
];

/** 由静态模板创建独立运行时人物，避免局内状态污染模板。 */
export function makeCompanion(
  template: CompanionTemplate,
  overrides?: Partial<Pick<Character, 'lifespan' | 'stats' | 'lastAction'>>,
): Character {
  return {
    id: template.id,
    name: template.name,
    age: template.age,
    lifespan: overrides?.lifespan ?? 130,
    realmIndex: template.realmIndex ?? 1,
    stats: { health: 80, spirit: 40, comprehension: 55, mindset: 50, ...overrides?.stats },
    traits: [...template.traits],
    memory: [],
    goal: template.goal,
    affinity: template.affinity ?? 50,
    lastAction: overrides?.lastAction ?? template.lastAction ?? '与你初识于山道。',
    ...(template.relationships ? { relationships: { ...template.relationships } } : {}),
  };
}

/** 游历散修原型：固定人物之外的半随机人物小样（代码侧内容，不进入世界卡 JSON）。 */
export const WANDERER_ARCHETYPE: CharacterArchetype = {
  id: 'cultivation-wanderer',
  namePool: ['阿禾', '陈青', '顾舟', '韩山', '林霜', '苏木', '石头', '小满'],
  ageMin: 18,
  ageMax: 32,
  realmIndex: 1,
  lifespan: 120,
  baseStats: { health: 75, spirit: 30, comprehension: 50, mindset: 50 },
  origins: [
    { module: { id: 'mountain-village', label: '山村出身', statBias: { health: 5, mindset: 3 }, traits: ['朴实'] }, weight: 3 },
    { module: { id: 'market-family', label: '坊市商户', statBias: { spirit: 5, comprehension: 5 } }, weight: 2 },
    { module: { id: 'fallen-clan', label: '没落修家', statBias: { comprehension: 8, health: -5 } }, weight: 1 },
  ],
  personalities: [
    { module: { id: 'diligent', trait: '勤恳', goalWeights: { 'sect-ambition': 2, 'herb-shop': 1.5 } }, weight: 3 },
    { module: { id: 'competitive', trait: '好胜', goalWeights: { 'sect-ambition': 2, 'ancient-secrets': 1.5 } }, weight: 2 },
    {
      module: {
        id: 'free-spirited', trait: '散漫',
        compatibleGoals: ['herb-shop', 'ancient-secrets', 'reunite-kin'],
      },
      weight: 1,
    },
  ],
  goals: [
    {
      module: {
        id: 'sect-ambition', text: '拜入青云宗并在内门考核中站稳脚跟', category: 'cultivation',
        statBias: { spirit: 10 },
      },
      weight: 3,
    },
    {
      module: {
        id: 'herb-shop', text: '在坊市开一间自己的药铺', category: 'livelihood',
        statBias: { comprehension: 5, mindset: 5 },
      },
      weight: 2,
    },
    {
      module: {
        id: 'ancient-secrets', text: '寻访散落山间的古修洞府与残篇', category: 'exploration',
        statBias: { comprehension: 8, spirit: 4 },
      },
      weight: 1,
    },
    {
      module: {
        id: 'reunite-kin', text: '寻找失散多年的兄长', category: 'relationship',
        statBias: { health: 5, mindset: 5 },
      },
      weight: 1,
    },
  ],
};

/** 用确定性种子生成一名游历散修；相同种子与内容版本结果一致。 */
export function generateCultivationCompanion(
  id: string,
  seed: number,
): { companion: Character; profileId: string; nextRngState: number } {
  const { profile, nextRngState } = generateCharacterFromArchetype(WANDERER_ARCHETYPE, seed);
  return {
    companion: makeCompanion({
      id, name: profile.name, age: profile.age, goal: profile.goal, traits: profile.traits,
      realmIndex: profile.realmIndex,
    }, { lifespan: profile.lifespan, stats: profile.stats, lastAction: '初到青云山下，在茶棚歇脚。' }),
    profileId: `${profile.archetypeId}:${profile.originId}:${profile.personalityId}:${profile.goalId}`,
    nextRngState,
  };
}

/** 将人物目标归入当前规则支持的五类方向；不改变未识别的作者目标文本。 */
export function classifyCompanionGoal(goal?: string): GoalCategory {
  const text = goal ?? '';
  if (/宗门|内门|外门|修炼|破境|大道|长生/.test(text)) return 'cultivation';
  if (/药铺|坊市|生意|营生|积攒/.test(text)) return 'livelihood';
  if (/游记|山川|洞府|遗迹|寻访/.test(text)) return 'exploration';
  if (/兄长|亲人|旧友|恩人/.test(text)) return 'relationship';
  return 'guard';
}

function hasTrait(npc: Character, ...traits: string[]): boolean {
  return traits.some((trait) => npc.traits.includes(trait));
}

function giftForGoal(category: GoalCategory, npc: Character, player: Character, year: number) {
  if (category === 'livelihood') {
    return {
      actionText: '从药铺挑了一包滋补药草给你送来。',
      news: `${npc.name}送来一包配好的药草（气血 +5，心性 +2）。`,
      memory: `第${year}年：从药铺挑了滋补药草给${player.name}送去。`,
      playerStats: { health: 5, mindset: 2 },
    };
  }
  if (category === 'exploration') {
    return {
      actionText: '把山里采到的一株灵草和笔记给你送来。',
      news: `${npc.name}送来山里采的灵草与见闻（灵力 +6，悟性 +2）。`,
      memory: `第${year}年：把山里采的灵草和笔记送给了${player.name}。`,
      playerStats: { spirit: 6, comprehension: 2 },
    };
  }
  if (category === 'relationship') {
    return {
      actionText: '惦记着你的近况，送来干粮和几句宽慰。',
      news: `${npc.name}送来干粮并宽慰了你一番（气血 +3，心性 +4）。`,
      memory: `第${year}年：惦记着${player.name}，送来干粮宽慰。`,
      playerStats: { health: 3, mindset: 4 },
    };
  }
  return {
    actionText: '得知你的近况，专程送来一匣灵丹。',
    news: `${npc.name}念及旧谊，赠你一匣灵丹（气血 +8）。`,
    memory: `第${year}年：念及旧谊，为${player.name}送来灵丹。`,
    playerStats: { health: 8 },
  };
}

export type CompanionYearlyProposal =
  | { kind: 'gift'; actionText: string; news: string; memory: string; playerStats: Partial<Stats>; affinityDelta: number }
  | { kind: 'rumor'; actionText: string; news: string; memory: string; playerStats: Partial<Stats> }
  | { kind: 'breakthrough'; actionText: string; news: string }
  | {
      kind: 'cultivate' | 'distant' | 'trade' | 'explore' | 'seek-kin' | 'travel' | 'meditate';
      actionText: string;
      npcStats: Partial<Stats>;
      news?: string;
      memory?: string;
    };

/**
 * 目标与性格驱动的年度行动提案：
 * 根据人物目标类别、特质、好感与修为计算四类行动的效用权重，再用既有年度掷骰选择；
 * 不直接修改状态，由 evolveYear 统一结算。
 */
export function proposeCompanionYearlyAction(
  npc: Character,
  player: Character,
  roll: number,
  year = 1,
): CompanionYearlyProposal {
  const affinity = npc.affinity ?? 50;
  const category = classifyCompanionGoal(npc.goal);
  const socialWeight = 18 + (hasTrait(npc, '重情', '健谈') ? 8 : 0) + (hasTrait(npc, '孤僻') ? -6 : 0);
  const growthWeight = Math.max(6,
    24 + (category === 'cultivation' ? 18 : 0)
      + (hasTrait(npc, '勤恳', '好胜') ? 8 : 0) + (hasTrait(npc, '懒散') ? -8 : 0));
  const pursuitWeight = Math.max(6,
    26 + (category === 'livelihood' || category === 'exploration' || category === 'relationship' ? 16 : 0)
      + (category === 'guard' ? 6 : 0) + (hasTrait(npc, '细心', '博学') ? 6 : 0)
      + (hasTrait(npc, '懒散') ? -8 : 0));
  const restWeight = 24 + (hasTrait(npc, '豁达', '懒散') ? 8 : 0) + (npc.stats.mindset < 40 ? 6 : 0);
  const total = socialWeight + growthWeight + pursuitWeight + restWeight;
  const cursor = roll * total;

  if (cursor < socialWeight) {
    if (affinity >= 60) {
      const gift = giftForGoal(category, npc, player, year);
      return { kind: 'gift', ...gift, affinityDelta: 3 };
    }
    if (affinity <= 30) {
      return {
        kind: 'rumor',
        actionText: '在坊市散播对你不利的流言。',
        news: `${npc.name}与你交恶，坊间流言令你的心境蒙尘（心性 -6）。`,
        memory: `第${year}年：在坊市散布关于${player.name}的流言。`,
        playerStats: { mindset: -6 },
      };
    }
    return { kind: 'distant', actionText: '在山道上远远望见你，驻足片刻便离开了。', npcStats: {} };
  }
  if (cursor < socialWeight + growthWeight) {
    if (npc.stats.spirit >= 40 && npc.realmIndex < CULTIVATION_REALMS.length - 1) {
      return {
        kind: 'breakthrough',
        actionText: '闭关多日，境界更进一层。',
        news: `听闻${npc.name}破境成功，宗门上下一片哗然。`,
      };
    }
    return { kind: 'cultivate', actionText: '在静室中吐纳，灵力缓缓增长。', npcStats: { spirit: 12 } };
  }
  if (cursor < socialWeight + growthWeight + pursuitWeight) {
    if (category === 'livelihood') {
      return {
        kind: 'trade', actionText: '在坊市照看药铺，核对新收的药材。',
        npcStats: { comprehension: 3, mindset: 1 },
        news: `${npc.name}在坊市照看药铺，分辨药材的眼力又精进了些。`,
        memory: `第${year}年：在坊市经营药铺，药材眼力有所精进。`,
      };
    }
    if (category === 'exploration') {
      return {
        kind: 'explore', actionText: '背着纸笔进山，记录灵物与旧路。',
        npcStats: { comprehension: 3, spirit: 2 },
        news: `${npc.name}从山里带回新的见闻，游记又厚了一页。`,
        memory: `第${year}年：进山记录灵物与旧路，游记添了新页。`,
      };
    }
    if (category === 'relationship') {
      return {
        kind: 'seek-kin', actionText: '托下山的人打听兄长的消息。',
        npcStats: { mindset: 3, comprehension: 1 },
        news: `${npc.name}托人打听兄长的消息，仍未有回信。`,
        memory: `第${year}年：托下山的人继续打听兄长的消息。`,
      };
    }
    return { kind: 'travel', actionText: '下了一趟山，在坊市换回些山野见闻。', npcStats: {} };
  }
  return { kind: 'meditate', actionText: '在院中打坐，日子平静。', npcStats: { mindset: 1 } };
}

function applyStatDelta(
  state: WorldState,
  target: Character,
  delta: Partial<Stats>,
  scenario?: Scenario,
): void {
  for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    const value = delta[key];
    if (value) {
      target.stats[key] = clampGrowthStat(
        state, target, key, target.stats[key] + value, scenario,
      );
    }
  }
}

/**
 * 组合式事件「同道求助」：从存活且有目标的同行者中确定性抽取一位，
 * 按其目标类别生成有实际差异的动机、选项与后果。玩家拒绝不阻止人物继续追求自己的目标。
 */
const COMPANION_REQUEST_ID = 'companion-request';

function companionRequestCandidates(state: WorldState): Character[] {
  return Object.values(state.characters).filter((character) => (
    character.id !== state.playerId && !isCharacterDead(character)
    && classifyCompanionGoal(character.goal) !== 'guard'
  ));
}

function buildCompanionRequest(state: WorldState): ScenarioEvent[] {
  const pool = companionRequestCandidates(state);
  const guard = Object.values(state.characters).find((character) => (
    character.id !== state.playerId && !isCharacterDead(character)
    && classifyCompanionGoal(character.goal) === 'guard'
  ));
  if (pool.length === 0 && !guard) return [];
  return [{
    id: COMPANION_REQUEST_ID,
    title: '同道求助',
    narration: '一位相熟的同行者似乎有事相求。',
    weight: 2.5,
    choices: [{ id: 'listen', label: '听听再说', outcomeText: '你听他把话说完。', effect: {} }],
  }];
}

interface RequestVariant {
  motivation: string;
  narration: (npc: Character, player: Character) => string;
  choices: (npc: Character, player: Character) => Choice[];
}

function declineChoice(npc: Character, memoryText: string, affinity: number): Choice {
  return {
    id: 'decline',
    label: '婉言推辞，让他另想办法',
    outcomeText: `${npc.name}愣了一下，随即摆摆手说无妨，转身照旧去忙自己的事。他没有停下来等你——每个人都有自己要赶的路。`,
    effect: {
      npcEffects: [{ npcId: npc.id, affinity, memory: memoryText }],
    },
  };
}

const SHARED_INHERITANCE_SPIRIT_COST = 3;
const SHARED_INHERITANCE_MEMORY = '取出与苏晚晴共抄的古修手书，借共同传承替她解开行气关口。';
const SHARED_INHERITANCE_NPC_MEMORY = '与你借共抄的古修手书拆解行气关口。';
const SHARED_INHERITANCE_LAST_ACTION = '借共同传承解开了行气关口。';

function carriesSharedInheritanceExclusive(effect: ChoiceEffect): boolean {
  if (effect.addMemory === SHARED_INHERITANCE_MEMORY) return true;
  return (effect.npcEffects ?? []).some((npcEffect) =>
    npcEffect.memory === SHARED_INHERITANCE_NPC_MEMORY
    || npcEffect.lastAction === SHARED_INHERITANCE_LAST_ACTION);
}

function sharedInheritanceChoice(npc: Character): Choice {
  return {
    id: 'use-shared-inheritance',
    label: '取出共抄的古修手书，借共同传承替她拆解关口',
    outcomeText: `你从箱底翻出两人各抄一份的古修手书，把其中关于行气关口的旧注逐条指给她看。她顺着批注推演了半日，忽而闭目调息，再睁眼时眉眼都松开了。你陪她核对到深夜，丹田有些发虚，那几处旧注却看得更透。`,
    effect: {
      stats: { spirit: -SHARED_INHERITANCE_SPIRIT_COST, comprehension: 3, mindset: 1 },
      addMemory: SHARED_INHERITANCE_MEMORY,
      npcEffects: [{
        npcId: npc.id,
        affinity: 3,
        memory: SHARED_INHERITANCE_NPC_MEMORY,
        lastAction: SHARED_INHERITANCE_LAST_ACTION,
      }],
    },
  };
}

function isSharedInheritanceRequest(situation: Readonly<EventSituation>): boolean {
  if (situation.archetypeId !== COMPANION_REQUEST_ID || situation.motive !== 'cultivation') return false;
  if (!situation.participants.some((participant) => participant.id === 'npc_su' && participant.alive)) return false;
  const flags = situation.facts.flags;
  const spirit = situation.facts.playerSpirit;
  return Array.isArray(flags) && flags.includes('shared-inheritance')
    && typeof spirit === 'number' && spirit >= SHARED_INHERITANCE_SPIRIT_COST;
}

function requestVariant(category: GoalCategory): RequestVariant {
  if (category === 'cultivation') {
    return {
      motivation: '交流修炼心得',
      narration: (npc, player) =>
        `${npc.name}揣着一卷密密麻麻的笔记来找你：「这处行气关口我琢磨了好几日，越琢磨越觉得还差一层窗户纸。你肯不肯同我对一对各自的路数？」他盯着你的眼神里有较劲，也有真切的求教。`,
      choices: (npc, player) => [
        {
          id: 'share-all',
          label: '摊开手札，把自己的心得倾囊相授',
          outcomeText: `你们从日上三竿说到掌灯，笔记摊了一桌。${npc.name}越听眼睛越亮，末了郑重地把你的手札还回来：「这一课我记下了。」你自己也累得嗓子发干，思路却被逼得更清楚了。`,
          effect: {
            stats: { spirit: -2, comprehension: 4 },
            addMemory: `与${npc.name}对谈修炼心得，互为印证。`,
            npcEffects: [{ npcId: npc.id, affinity: 3, memory: `与${player.name}对谈修炼心得，获益良多。`, lastAction: '与你对谈修炼心得。' }],
          },
        },
        {
          id: 'share-brief',
          label: '点到为止，只挑两处要害提点',
          outcomeText: `你没有把自己的路数全数交出，只挑了两处最容易走岔的地方说了说。${npc.name}若有所思地记下，告辞时脚步明显快了些。`,
          effect: {
            stats: { comprehension: 2 },
            npcEffects: [{ npcId: npc.id, affinity: 1, memory: `听${player.name}点了两处行气要害。` }],
          },
        },
        declineChoice(npc, `${player.name}婉拒了讨教心得的请求。`, -1),
      ],
    };
  }
  if (category === 'exploration') {
    return {
      motivation: '结伴探查旧路',
      narration: (npc, player) =>
        `${npc.name}把一张画满记号的旧图铺在你面前：「这条旧路我打听了半年，一个人去心里没底。你若得空，咱们结伴走一趟？所得见闻一人一半。」图上的墨迹还很新。`,
      choices: (npc, player) => [
        {
          id: 'join-trip',
          label: '收拾行囊，与他结伴走这一趟',
          outcomeText: `你们沿旧路走了三日，攀上断崖时${npc.name}抢先替你探了落脚的石缝。夜里守火时他把见闻分你一半，天亮时你们都对这座山有了新的认识。`,
          effect: {
            stats: { health: -3, comprehension: 5 },
            addMemory: `与${npc.name}结伴探查山外旧路。`,
            npcEffects: [{ npcId: npc.id, affinity: 2, memory: `与${player.name}结伴探查旧路，互有照拂。`, lastAction: '与你结伴探路归来。' }],
          },
        },
        {
          id: 'scout-first',
          label: '让他先去探明前段，你随后接应',
          outcomeText: `你们约好标记，${npc.name}先行半日。入夜时你循着记号赶上他，前段的路已被探得七七八八，省了你不少脚力。他嘴上抱怨你来得慢，递水囊的动作却不慢。`,
          effect: {
            stats: { health: -1, comprehension: 3, mindset: 1 },
            npcEffects: [{ npcId: npc.id, affinity: -1, memory: `${player.name}让他先行探路，入夜才赶上。` }],
          },
        },
        declineChoice(npc, `${player.name}推掉了结伴探路的邀约。`, -1),
      ],
    };
  }
  if (category === 'relationship') {
    return {
      motivation: '协助打听亲人消息',
      narration: (npc, player) =>
        `${npc.name}在你面前站了很久才开口：「我打听到，南边渡口有人见过像我兄长的人。我走不开……你常下山，能不能替我带句话、问一声？」他把一个旧布包攥得发皱。`,
      choices: (npc, player) => [
        {
          id: 'help-inquire',
          label: '应下这件事，下次下山替他打听',
          outcomeText: `你记下了那人的样貌和渡口的名字。${npc.name}听到你应下，长长松了口气，郑重地把布包里的旧物件交给你认看。这份托付很重，你把它收好了。`,
          effect: {
            stats: { comprehension: 2, mindset: 2 },
            addMemory: `应下替${npc.name}打听亲人下落的托付。`,
            npcEffects: [{ npcId: npc.id, affinity: 4, memory: `${player.name}应下替他打听亲人的下落。`, lastAction: '托你打听亲人的下落。' }],
          },
        },
        declineChoice(npc, `${player.name}没有应下打听亲人的请求。`, -2),
      ],
    };
  }
  if (category === 'livelihood') {
    return {
      motivation: '帮忙照看铺面',
      narration: (npc, player) =>
        `${npc.name}风风火火地拦住你：「邻县的药商今日到货，我得亲自去验，铺子没人看。你能不能替我守一日？工钱照付，出了岔子也不怪你。」他身后的药铺门板才上了一半。`,
      choices: (npc, player) => [
        {
          id: 'help-shop',
          label: '替他守一日铺面',
          outcomeText: `你守在铺子里，按他留的单子给人抓药，认错了两味相近的草，赔了笑脸才送走客人。傍晚${npc.name}回来，清点完没说什么，只把一串铜钱和一包新茶推了过来。`,
          effect: {
            stats: { health: -2, mindset: 2, comprehension: 2 },
            addMemory: `替${npc.name}守了一日药铺，学着认了几味药。`,
            npcEffects: [{ npcId: npc.id, affinity: 3, memory: `${player.name}替他守了一日铺面。`, lastAction: '验完货回来，谢你看铺。' }],
          },
        },
        declineChoice(npc, `${player.name}推掉了守铺的请求。`, -1),
      ],
    };
  }
  return {
    motivation: '闲话家常',
    narration: (npc, player) =>
      `${npc.name}提着旧酒壶在门口朝你招手：「忙什么，过来坐会儿。今年山上的事、山下的事，总得有个人说道说道。」门槛被太阳晒得温热。`,
    choices: (npc, player) => [
      {
        id: 'sit-listen',
        label: '挨着门槛坐下，听他讲一讲今年的事',
        outcomeText: `${npc.name}讲山下谁家添了丁、哪条溪今年水浅，讲到兴起处把酒壶塞给你。你喝了一口，辣得直咳嗽，他笑得胡子直颤。这一坐，就是半个时辰。`,
        effect: {
          stats: { mindset: 3, health: 1 },
          addMemory: `听${npc.name}讲今年山里山外的事。`,
          npcEffects: [{ npcId: npc.id, affinity: 2, memory: `与${player.name}门槛闲话半日。`, lastAction: '与你门槛闲话。' }],
        },
      },
      declineChoice(npc, `${player.name}赶着修炼，没留下闲话。`, -1),
    ],
  };
}

function resolveCompanionRequest(
  state: WorldState,
  event: ScenarioEvent,
  rngState: number,
): { presentation: TurnPresentation; nextRngState: number } | undefined {
  if (event.id !== COMPANION_REQUEST_ID) return undefined;
  const player = state.characters[state.playerId];
  const pool = companionRequestCandidates(state);
  const guardPool = Object.values(state.characters).filter((character) => (
    character.id !== state.playerId && !isCharacterDead(character)
    && classifyCompanionGoal(character.goal) === 'guard'
  ));
  const candidates = [...pool, ...guardPool];
  if (candidates.length === 0) return undefined;
  const { value, nextState } = nextRandom(rngState);
  const weighted = candidates.map((npc) => ({
    npc, weight: Math.max(1, 20 + (npc.affinity ?? 50) / 2),
  }));
  const npc = pickWeighted(weighted, value).npc;
  const category = classifyCompanionGoal(npc.goal);
  const variant = requestVariant(category);
  const situation: EventSituation = {
    archetypeId: event.id,
    participants: [{
      id: npc.id,
      name: npc.name,
      goal: npc.goal,
      traits: [...npc.traits],
      memory: [...npc.memory],
      alive: !isCharacterDead(npc),
    }],
    motive: category,
    facts: {
      flags: [...state.flags],
      year: state.year,
      playerSpirit: player.stats.spirit,
      playerRealm: player.realmIndex,
      playerHealth: player.stats.health,
      prosperity: state.society?.prosperity ?? 50,
    },
  };
  const baseSource: ChoiceSource = {
    id: 'base',
    applies: () => true,
    choices: () => variant.choices(npc, player),
  };
  const experienceSource: ChoiceSource = {
    id: 'experience',
    applies: isSharedInheritanceRequest,
    choices: () => [sharedInheritanceChoice(npc)],
  };
  const sharedInheritanceApplies = isSharedInheritanceRequest(situation);
  const composed = composeChoices(situation, [baseSource, experienceSource, guardRequestSource]);
  const displayed = applyCompanionSceneDisplay({
    category,
    realmIndex: player.realmIndex,
    npcName: npc.name,
    fallbackNarration: variant.narration(npc, player),
    choices: composed,
    sharedInheritanceApplies,
  });
  return {
    presentation: {
      eventId: event.id,
      title: displayed.title,
      narration: displayed.narration,
      choices: displayed.choices.map((choice) => ({ ...choice, eventId: event.id })),
      source: 'local',
    },
    nextRngState: nextState,
  };
}

/** 每年结算后演化同行者：应用候选行动提案、更新关系与涌现人物，返回当年动态。 */
export function evolveYear(state: WorldState, _effect?: ChoiceEffect, scenario?: Scenario): string[] {
  const news: string[] = [];
  const player = state.characters[state.playerId];
  for (const npc of Object.values(state.characters)) {
    if (npc.id === state.playerId) continue;
    if (isCharacterDead(npc)) {
      // 已死亡/坐化人物不再成长或参与年度行为；补齐旧档寿终状态，避免普通文本覆盖后“复活”。
      if (npc.age >= npc.lifespan) {
        npc.stats.health = 0;
        if (!npc.lastAction?.includes('坐化')) npc.lastAction = '寿元已尽，安然坐化。';
      }
      continue;
    }
    npc.age += 1;
    const actedByPlayer = npc.lastActionYear === state.year;
    const updateAction = (text: string) => {
      if (!actedByPlayer) npc.lastAction = text;
    };
    npc.lastActionYear = state.year;
    npc.affinity = Math.max(0, Math.min(100, (npc.affinity ?? 50)));

    if (npc.age >= npc.lifespan) {
      npc.stats.health = 0;
      npc.lastAction = '寿元已尽，安然坐化。';
      news.push(`${npc.name}坐化了，你想起与他的最后一面。`);
      player.stats.mindset = clampGrowthStat(
        state, player, 'mindset', player.stats.mindset - 4, scenario,
      );
      continue;
    }

    const { value, nextState } = nextRandom(state.rngState);
    state.rngState = nextState;
    const proposal = proposeCompanionYearlyAction(npc, player, value, state.year);
    updateAction(proposal.actionText);
    if (proposal.kind === 'gift') {
      applyStatDelta(state, player, proposal.playerStats, scenario);
      npc.affinity = Math.max(0, Math.min(100, (npc.affinity ?? 50) + proposal.affinityDelta));
      npc.memory.push(proposal.memory);
      news.push(proposal.news);
    } else if (proposal.kind === 'rumor') {
      applyStatDelta(state, player, proposal.playerStats, scenario);
      npc.memory.push(proposal.memory);
      news.push(proposal.news);
    } else if (proposal.kind === 'breakthrough') {
      npc.realmIndex += 1;
      npc.lifespan += 30;
      npc.stats.spirit = 10;
      npc.stats.health = clampGrowthStat(
        state, npc, 'health', npc.stats.health + 10, scenario,
      );
      news.push(proposal.news);
    } else {
      applyStatDelta(state, npc, proposal.npcStats, scenario);
      if ('memory' in proposal && proposal.memory) npc.memory.push(proposal.memory);
      if ('news' in proposal && proposal.news) news.push(proposal.news);
    }
    // 好感随共同经历缓慢漂移：玩家顺遂则有人亲近，有人嫉妒。
    const currentAffinity = npc.affinity ?? 50;
    if (player.realmIndex > npc.realmIndex) npc.affinity = Math.max(0, currentAffinity - 1);
    else if (player.realmIndex < npc.realmIndex) npc.affinity = Math.min(100, currentAffinity + 1);
  }

  // 同行者之间的关系随时间缓慢变化；极端变化会进入当年动态。
  const livingNpcs = Object.values(state.characters).filter((npc) => npc.id !== state.playerId && !isCharacterDead(npc));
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

  // NPC 涌现：优先按作者顺序遇到 4 位固定涌现人物；全部出现后，小概率生成组合式游历散修。
  if (Object.keys(state.characters).length < 7) {
    const { value, nextState } = nextRandom(state.rngState);
    state.rngState = nextState;
    if (value < 0.2) {
      const template = EMERGENT_NPC_TEMPLATES.find((item) => !state.characters[item.id]);
      if (template) {
        const newcomer = makeCompanion(template);
        newcomer.lastActionYear = state.year;
        newcomer.relationships = {};
        for (const other of Object.values(state.characters)) {
          if (other.id === state.playerId || other.id === newcomer.id || isCharacterDead(other)) continue;
          newcomer.relationships[other.id] = 50;
          other.relationships = { ...(other.relationships ?? {}), [newcomer.id]: 50 };
        }
        state.characters[newcomer.id] = newcomer;
        news.push(`${template.name}出现在你的生活里：${template.goal}。`);
      }
    }
  } else if (!state.characters.npc_gen_wanderer
    && Object.values(state.characters).filter((c) => c.id !== state.playerId && !isCharacterDead(c)).length < 7) {
    const { value, nextState } = nextRandom(state.rngState);
    state.rngState = nextState;
    if (value < 0.2) {
      const generated = generateCultivationCompanion('npc_gen_wanderer', state.rngState);
      state.rngState = generated.nextRngState;
      const newcomer = generated.companion;
      newcomer.lastActionYear = state.year;
      newcomer.relationships = {};
      for (const other of Object.values(state.characters)) {
        if (other.id === state.playerId || other.id === newcomer.id || isCharacterDead(other)) continue;
        newcomer.relationships[other.id] = 50;
        other.relationships = { ...(other.relationships ?? {}), [newcomer.id]: 50 };
      }
      state.characters[newcomer.id] = newcomer;
      news.push(`${newcomer.name}出现在你的生活里：${newcomer.goal}。`);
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
  canPresentEvent(state, eventId) {
    const requiredNpc: Record<string, string> = {
      'old-friend': 'npc_mo',
      'rival-duel': 'npc_su',
      'cave-return': 'npc_su',
      'inheritance-study': 'npc_su',
      'sect-exam': 'npc_su',
      'old-friend-letter': 'npc_mo',
      'su-sparring-note': 'npc_su',
    };
    const npcId = requiredNpc[eventId];
    if (!npcId) return true;
      const npc = state.characters[npcId];
    return Boolean(npc && !isCharacterDead(npc));
  },
  canAcceptApiEffect(_state, effect) {
    return !carriesSharedInheritanceExclusive(effect) && !carriesGuardProgress(effect);
  },
  buildDynamicEvents: buildCompanionRequest,
  resolveDynamicEvent: resolveCompanionRequest,
  createInitialState(mode, seed) {
    return createCultivationInitialState(mode, seed, false);
  },
  createGrowthInitialState(mode, seed) {
    return createCultivationInitialState(mode, seed, true);
  },
  eventPool: cultivationEvents,
};
