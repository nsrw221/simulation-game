import type { EventPredicate, Scenario, ScenarioEvent, StatKey, WorldState } from '../core/types.js';
import { fantasyStories, fantasyWave2, fantasyWave3, fantasyWave4, fantasyWave5, fantasyWave6, urbanStories, urbanWave2, urbanWave3, urbanWave4, urbanWave5, urbanWave6, type StoryBlock, type StorySpec2, type StorySpec5 } from './story-text.js';

/** 代码侧新局涌现事件标记；不进入世界卡、世界快照或任何卡 JSON。 */
export const STORY_EVENTS_FLAG = 'story-events-live';

/** 涌现事件标题前缀与回访后缀，覆盖率脚本按此前缀统计。 */
export const STORY_EVENT_PREFIX = 'story-';
export const STORY_RETURN_SUFFIX = '-return';

// 西幻 A 行动的获益属性：战技（spirit）或洞察（comprehension），与 story-text 原始机制约定一致。
const FANTASY_GAIN_STATS: readonly StatKey[] = [
  'spirit', 'comprehension', 'spirit', 'comprehension',
  'spirit', 'spirit', 'comprehension', 'comprehension',
  'comprehension', 'spirit', 'comprehension', 'comprehension',
  'spirit', 'comprehension', 'comprehension', 'comprehension',
];

// 西幻二波 A 行动获益：7 组战技、9 组洞察，按数组顺序对应。
const FANTASY_GAIN_STATS_W2: readonly StatKey[] = [
  'comprehension', 'spirit', 'comprehension', 'comprehension',
  'comprehension', 'spirit', 'spirit', 'comprehension',
  'comprehension', 'comprehension', 'spirit', 'spirit',
  'spirit', 'comprehension', 'comprehension', 'spirit',
];

// 西幻三波 A 行动获益：13 组战技、19 组洞察，按数组顺序对应。
const FANTASY_GAIN_STATS_W3: readonly StatKey[] = [
  'comprehension', 'spirit', 'comprehension', 'spirit',
  'comprehension', 'comprehension', 'comprehension', 'comprehension',
  'spirit', 'comprehension', 'comprehension', 'spirit',
  'comprehension', 'comprehension', 'spirit', 'comprehension',
  'spirit', 'spirit', 'spirit', 'comprehension',
  'comprehension', 'comprehension', 'comprehension', 'spirit',
  'spirit', 'comprehension', 'spirit', 'comprehension',
  'comprehension', 'spirit', 'comprehension', 'spirit',
];

// 西幻四波 A 行动获益：17 组战技、19 组洞察，按数组顺序对应。
const FANTASY_GAIN_STATS_W4: readonly StatKey[] = [
  'comprehension', 'comprehension', 'comprehension', 'spirit',
  'spirit', 'spirit', 'spirit', 'comprehension',
  'comprehension', 'spirit', 'spirit', 'comprehension',
  'spirit', 'comprehension', 'spirit', 'spirit',
  'comprehension', 'comprehension', 'spirit', 'comprehension',
  'spirit', 'comprehension', 'spirit', 'comprehension',
  'spirit', 'comprehension', 'comprehension', 'comprehension',
  'spirit', 'comprehension', 'spirit', 'spirit',
  'spirit', 'comprehension', 'comprehension', 'comprehension',
];

// 西幻五波 A 行动获益：9 组战技、15 组洞察，按数组顺序对应。
const FANTASY_GAIN_STATS_W5: readonly StatKey[] = [
  'spirit', 'comprehension', 'comprehension', 'comprehension',
  'spirit', 'comprehension', 'comprehension', 'comprehension',
  'comprehension', 'comprehension', 'spirit', 'spirit',
  'comprehension', 'spirit', 'comprehension', 'comprehension',
  'spirit', 'comprehension', 'spirit', 'comprehension',
  'spirit', 'comprehension', 'spirit', 'comprehension',
];

// 西幻六波 A 行动获益：9 组战技、7 组洞察，按数组顺序对应。
const FANTASY_GAIN_STATS_W6: readonly StatKey[] = [
  'comprehension', 'spirit', 'spirit', 'spirit',
  'spirit', 'comprehension', 'comprehension', 'comprehension',
  'comprehension', 'comprehension', 'spirit', 'spirit',
  'spirit', 'spirit', 'comprehension', 'spirit',
];

interface StoryWorldSpec {
  scenarioId: string;
  idPrefix: string;
  stories: readonly StoryBlock[];
  wave2: readonly StorySpec2[];
  wave3: readonly StorySpec2[];
  wave4: readonly StorySpec2[];
  wave5: readonly StorySpec5[];
  wave6: readonly StorySpec5[];
  gainStat(index: number): StatKey;
  gainStat2(index: number): StatKey;
  gainStat3(index: number): StatKey;
  gainStat4(index: number): StatKey;
  gainStat5(index: number): StatKey;
  gainStat6(index: number): StatKey;
}

const URBAN_SPEC: StoryWorldSpec = {
  scenarioId: 'urban-life',
  idPrefix: 'story-urban',
  stories: urbanStories,
  wave2: urbanWave2,
  wave3: urbanWave3,
  wave4: urbanWave4,
  wave5: urbanWave5,
  wave6: urbanWave6,
  gainStat: () => 'comprehension',
  gainStat2: () => 'comprehension',
  gainStat3: () => 'comprehension',
  gainStat4: () => 'comprehension',
  gainStat5: () => 'comprehension',
  gainStat6: () => 'comprehension',
};

const FANTASY_SPEC: StoryWorldSpec = {
  scenarioId: 'fantasy-adventure',
  idPrefix: 'story-fantasy',
  stories: fantasyStories,
  wave2: fantasyWave2,
  wave3: fantasyWave3,
  wave4: fantasyWave4,
  wave5: fantasyWave5,
  wave6: fantasyWave6,
  gainStat: (index) => FANTASY_GAIN_STATS[index],
  gainStat2: (index) => FANTASY_GAIN_STATS_W2[index],
  gainStat3: (index) => FANTASY_GAIN_STATS_W3[index],
  gainStat4: (index) => FANTASY_GAIN_STATS_W4[index],
  gainStat5: (index) => FANTASY_GAIN_STATS_W5[index],
  gainStat6: (index) => FANTASY_GAIN_STATS_W6[index],
};

const SPECS: readonly StoryWorldSpec[] = [URBAN_SPEC, FANTASY_SPEC];

/** A 行动接手的标记：回访事件仅在该标记存在时进入候选池。 */
export function storyAcceptedFlag(eventId: string): string {
  return `${eventId}-accepted`;
}

/** 由 12 元组文本生成主事件与回访事件；均为一次性，纯数据、无情境模块。 */
function storyPair(
  id: string,
  block: StoryBlock,
  gain: StatKey,
  requirement?: ScenarioEvent['requirement'],
): [ScenarioEvent, ScenarioEvent] {
  return [
    {
      id, title: block[0], narration: block[1], weight: 3, once: true, ...(requirement ? { requirement } : {}),
      choices: [
        {
          id: 'take', label: block[2], outcomeText: block[3],
          effect: { stats: { health: -2, [gain]: 1 }, setFlags: [storyAcceptedFlag(id)] },
        },
        { id: 'pass', label: block[4], outcomeText: block[5], effect: {} },
      ],
    },
    {
      id: `${id}${STORY_RETURN_SUFFIX}`, title: block[6], narration: block[7], weight: 4, once: true,
      requirement: { requiredFlags: [storyAcceptedFlag(id)] },
      choices: [
        {
          id: 'follow', label: block[8], outcomeText: block[9],
          effect: { stats: { health: -1, spirit: 2 } },
        },
        { id: 'decline', label: block[10], outcomeText: block[11], effect: {} },
      ],
    },
  ];
}

/** 五波随机组合链：任一前置主事件的 A 行动接手即解锁，情境插槽按实际前置补入对应因果叙事。 */
function storyPair5(idPrefix: string, idNum: number, entry: StorySpec5, gain: StatKey): [ScenarioEvent, ScenarioEvent] {
  const id = `${idPrefix}-${String(idNum).padStart(2, '0')}`;
  const [main, ret] = storyPair(id, entry.block, gain, entry.minRealm !== undefined ? { minRealm: entry.minRealm } : undefined);
  if (entry.minTurn !== undefined) {
    main.condition = { op: 'turnGte', value: entry.minTurn };
  }
  if (entry.afterAny && entry.afterAny.length > 0) {
    const flagFor = (n: number) => storyAcceptedFlag(`${idPrefix}-${String(n).padStart(2, '0')}`);
    const accepted: EventPredicate = { op: 'any', nodes: entry.afterAny.map((n): EventPredicate => ({ op: 'hasFlag', flag: flagFor(n) })) };
    main.condition = main.condition ? { op: 'all', nodes: [main.condition, accepted] } : accepted;
    const variants = entry.afterAny
      .filter((n) => entry.origins?.[n] !== undefined)
      .map((n, i) => ({
        id: `origin-${n}`,
        priority: entry.afterAny!.length - i,
        condition: { op: 'hasFlag', flag: flagFor(n) } as EventPredicate,
        bodyAppend: entry.origins![n],
      }));
    if (variants.length > 0) main.slots = [{ id: 'origin', priority: 1, exclusive: true, variants }];
  }
  return [main, ret];
}

/** 一波 16 组无门槛；二/三/四波带职级门槛或链接既有主事件的因果链（after 可挂任意前序序号）。 */
export function storyEventsFor(spec: StoryWorldSpec): ScenarioEvent[] {
  const events: ScenarioEvent[] = [];
  spec.stories.forEach((block, index) => {
    const id = `${spec.idPrefix}-${String(index + 1).padStart(2, '0')}`;
    events.push(...storyPair(id, block, spec.gainStat(index)));
  });
  const waves: readonly { entries: readonly StorySpec2[]; gain: (index: number) => StatKey; offset: number }[] = [
    { entries: spec.wave2, gain: spec.gainStat2, offset: spec.stories.length },
    { entries: spec.wave3, gain: spec.gainStat3, offset: spec.stories.length + spec.wave2.length },
    { entries: spec.wave4, gain: spec.gainStat4, offset: spec.stories.length + spec.wave2.length + spec.wave3.length },
  ];
  for (const { entries, gain, offset } of waves) {
    entries.forEach((entry, index) => {
      const id = `${spec.idPrefix}-${String(offset + index + 1).padStart(2, '0')}`;
      const requiredFlags = entry.after !== undefined
        ? [storyAcceptedFlag(`${spec.idPrefix}-${String(entry.after).padStart(2, '0')}`)]
        : undefined;
      const requirement = requiredFlags || entry.minRealm !== undefined
        ? { ...(requiredFlags ? { requiredFlags } : {}), ...(entry.minRealm !== undefined ? { minRealm: entry.minRealm } : {}) }
        : undefined;
      events.push(...storyPair(id, entry.block, gain(index), requirement));
    });
  }
  const wave5Offset = spec.stories.length + spec.wave2.length + spec.wave3.length + spec.wave4.length;
  spec.wave5.forEach((entry, index) => {
    events.push(...storyPair5(spec.idPrefix, wave5Offset + index + 1, entry, spec.gainStat5(index)));
  });
  const wave6Offset = wave5Offset + spec.wave5.length;
  spec.wave6.forEach((entry, index) => {
    events.push(...storyPair5(spec.idPrefix, wave6Offset + index + 1, entry, spec.gainStat6(index)));
  });
  return events;
}

function isStoryFlag(flag: string): boolean {
  return flag === STORY_EVENTS_FLAG || flag.startsWith(STORY_EVENT_PREFIX);
}

const storyScenarios = new WeakSet<Scenario>();
const storyHooks = new WeakSet<Function>();

/**
 * 给内置都市/西幻场景叠加涌现事件库的代码侧行为：
 * - 仅当状态带有显式新局标记时，才把 story-* 主事件与 story-*-return 回访加入候选池；
 * - 回访仅在对应 A 行动接手标记存在时准入，均为一次性事件；
 * - 事件池、世界卡和快照保持原样，存档不写入任何模块定义；
 * - 未启用标记的旧局与未显式开启的新局保持原事件池不变。
 */
export function withStoryEvents(scenario: Scenario): Scenario {
  const spec = SPECS.find((entry) => entry.scenarioId === scenario.id);
  if (!spec || storyScenarios.has(scenario)
    || (scenario.buildDynamicEvents !== undefined && storyHooks.has(scenario.buildDynamicEvents))) {
    return scenario;
  }
  const events = storyEventsFor(spec);
  const previousBuild = scenario.buildDynamicEvents;
  const previousEnable = scenario.enableStoryEvents;
  const wrapped: Scenario = {
    ...scenario,
    canAcceptApiEffect(state, effect) {
      if ((effect.setFlag && isStoryFlag(effect.setFlag))
        || effect.setFlags?.some(isStoryFlag)) return false;
      return scenario.canAcceptApiEffect?.(state, effect) ?? true;
    },
    buildDynamicEvents(state) {
      const dynamic = previousBuild ? previousBuild.call(scenario, state) : [];
      if (!state.flags.includes(STORY_EVENTS_FLAG)) return dynamic;
      const present = new Set(dynamic.map((event) => event.id));
      return [...dynamic, ...events.filter((event) => !present.has(event.id))];
    },
    enableStoryEvents(state: WorldState) {
      const next = previousEnable ? previousEnable.call(scenario, state) : state;
      if (next.flags.includes(STORY_EVENTS_FLAG)) return next;
      return { ...next, flags: [...next.flags, STORY_EVENTS_FLAG] };
    },
  };
  storyHooks.add(wrapped.buildDynamicEvents!);
  storyScenarios.add(wrapped);
  return wrapped;
}
