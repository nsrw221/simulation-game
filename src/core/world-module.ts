import type {
  Choice,
  ChoiceEffect,
  ChoiceRequirement,
  HiddenBranch,
  LoreEntry,
  Scenario,
  ScenarioEvent,
  Stats,
  WorldRules,
  WorldInfoConfig,
  WorldState,
} from './types.js';
import { nextRandom } from './rng.js';

/** 自定义世界观 / 剧情插入模块 */
export interface WorldModule {
  version: 1;
  id: string;
  name: string;
  description: string;
  background: string;
  realms: string[];
  /** 社会层级名称；省略时沿用 realms。 */
  socialRanks?: string[];
  playerName: string;
  initialAge: number;
  initialLifespan: number;
  initialStats: Stats;
  traits: string[];
  lorebook: LoreEntry[];
  eventPool: ScenarioEvent[];
  /** 结局评级风格：古代谥号 / 道教仙神 / 西幻传奇 / 现代评级。 */
  rankStyle?: 'ancient' | 'cultivation' | 'fantasy' | 'modern';
  /** 世界观硬约束与隐藏分支。 */
  worldRules?: WorldRules;
  hiddenBranches?: HiddenBranch[];
}

const DEFAULT_REALMS = ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'];

export function newWorldId(): string {
  return `world-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// 不执行任意导入的正则。仅允许有界子集：文字、点、字符类、分支、锚点、最多两个可选原子。
function simplePattern(key: string): RegExp | null {
  const slash = key.lastIndexOf('/');
  const source = key.slice(1, slash);
  const flags = key.slice(slash + 1);
  if (!source || source.length > 96 || !/^[imu]*$/.test(flags)
    || /[(){}*+]/.test(source) || /\\[^dDsSwWbBnt.\/|?\[\]\\^-]/.test(source)
    || source.split('?').length > 3 || source.split('|').length > 9) return null;
  try {
    const re = new RegExp(source, flags);
    return re.test('') ? null : re;
  } catch {
    return null;
  }
}

export function matchKey(key: string, text: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    return simplePattern(trimmed)?.test(text.slice(-8192)) ?? false;
  }
  return text.toLowerCase().includes(trimmed.toLowerCase());
}

/**
 * SillyTavern 风格的世界书匹配：
 * 常驻优先，其次关键词触发；支持 Order 排序、字数预算、概率与 Inclusion Group。
 */
export function matchLorebook(
  entries: readonly LoreEntry[],
  scanText: string,
  options: { maxChars?: number; random?: number } = {},
): LoreEntry[] {
  const maxChars = options.maxChars ?? 1500;
  let rand = options.random ?? Math.random();
  const active = entries.filter((e) => e.enabled && e.content.trim())
    .sort((a, b) => Number(b.constant) - Number(a.constant) || b.order - a.order);
  const sample = scanText.slice(-8192);
  const lower = sample.toLowerCase();

  const usedGroups = new Set<string>();
  const picked: LoreEntry[] = [];
  let usedChars = 0;

  for (const entry of active) {
    if (usedChars + entry.content.length > maxChars) continue;
    const groups = splitList(entry.group ?? '');
    if (groups.some((group) => usedGroups.has(group))) continue;
    if (!entry.constant && !entry.keys.some((key) => key.trim().startsWith('/')
      ? matchKey(key, sample) : !!key.trim() && lower.includes(key.trim().toLowerCase()))) continue;
    if (entry.probability !== undefined && entry.probability < 100) {
      const roll = rand;
      rand = nextRandom(Math.floor(rand * 1e9)).value;
      if (roll * 100 >= entry.probability) continue;
    }
    picked.push(entry);
    usedChars += entry.content.length;
    groups.forEach((group) => usedGroups.add(group));
  }

  return picked.sort((a, b) => a.order - b.order);
}

/** 将自定义世界观模块编译成游戏引擎可直接使用的 Scenario */
export function compileWorldModule(input: WorldModule): Scenario {
  const mod = importWorldJson(input);
  const realms = mod.realms.filter(Boolean);
  const safeRealms = realms.length >= 2 ? realms : DEFAULT_REALMS;
  const fallbackEvents = buildFallbackEvents(mod.name);

    return {
      id: mod.id,
      title: mod.name,
      description: mod.description || '自定义世界观剧本',
      realms: safeRealms,
      ...(mod.socialRanks?.length ? { socialRanks: mod.socialRanks } : {}),
      rankStyle: mod.rankStyle,
      ...(mod.worldRules ? { worldRules: mod.worldRules } : {}),
      ...(mod.hiddenBranches ? { hiddenBranches: mod.hiddenBranches } : {}),
      world: { background: mod.background, lorebook: mod.lorebook },
      createInitialState(mode, seed) {
      return {
        version: 2,
        scenarioId: mod.id,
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
            name: mod.playerName || '无名旅人',
            age: mod.initialAge,
            lifespan: mod.initialLifespan,
            realmIndex: 0,
            stats: { ...mod.initialStats },
            traits: [...mod.traits],
            memory: [`来到${mod.name}，命运就此展开。`],
          },
        },
        flags: [],
        log: [{ turn: 0, year: 1, text: mod.background.slice(0, 80) || `你踏入了${mod.name}。` }],
        timeline: [],
        society: { stability: 50, prosperity: 50 },
        status: 'playing',
      };
    },
    eventPool: mod.eventPool.length > 0 ? mod.eventPool : fallbackEvents,
  };
}

function buildFallbackEvents(worldName: string): ScenarioEvent[] {
  return [
    {
      id: 'wander',
      title: '旅途见闻',
      narration: `你在${worldName}的旅途中遇到一段小插曲，不妨随心而行。`,
      weight: 1,
      choices: [
        {
          id: 'explore',
          label: '上前探索',
          outcomeText: '收获了一些历练，也消耗了些许精力。',
          effect: { stats: { spirit: 8, health: -3 } },
        },
        {
          id: 'rest',
          label: '静观其变',
          outcomeText: '心平气和，有所感悟。',
          effect: { stats: { mindset: 5 } },
        },
      ],
    },
  ];
}

const DEFAULT_STATS: Stats = { health: 80, spirit: 30, comprehension: 50, mindset: 50 };

function text(value: unknown, limit = 8000): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function numberIn(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

function splitList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，\n]/) : [];
  return items.map((item) => text(item, 200)).filter(Boolean).slice(0, 64);
}

function safeId(value: unknown): string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
    && !(value in Object.prototype) && value !== 'prototype' ? value : '';
}

function uniqueId(value: unknown, prefix: string, used: Set<string>): string {
  let id = safeId(value);
  let n = used.size;
  while (!id || used.has(id)) id = `${prefix}-${++n}`;
  used.add(id);
  return id;
}

/** 常用 SillyTavern 角色卡（V2/V3 JSON）、世界书 JSON 或本游戏模块 JSON。 */
export function importWorldJson(raw: unknown): WorldModule {
  if (!isRecord(raw)) throw new Error('JSON 根节点必须是对象');
  const card = isRecord(raw.data) ? raw.data : raw;
  const native = Array.isArray(raw.lorebook) || Array.isArray(raw.eventPool);
  if (native && raw.version !== undefined && raw.version !== 1) throw new Error('世界模块版本不受支持');
  const book = isRecord(card.character_book) ? card.character_book : card;
  const entries = native ? raw.lorebook ?? [] : book.entries ?? raw.entries;
  if (!native && entries === undefined && ![card.description, card.personality, card.scenario, card.first_mes].some((v) => text(v))) {
    throw new Error('未找到角色卡、世界书或本游戏世界模块');
  }
  const lorebook = importLoreEntries(entries ?? []);
  const name = text(card.name, 100) || text(book.name, 100) || '导入的世界';
  const description = [text(card.description), text(card.personality)].filter(Boolean).join('\n');
  const background = [text(card.scenario), description].filter(Boolean).join('\n');
  const firstMes = text(card.first_mes);
  const realms = splitList(raw.realms);
  const socialRanks = splitList(raw.socialRanks);
  const age = numberIn(raw.initialAge, 0, 99999, 16);
  const stats = { ...DEFAULT_STATS };
  if (native && isRecord(raw.initialStats)) {
    for (const key of Object.keys(stats) as (keyof Stats)[]) {
      stats[key] = numberIn(raw.initialStats[key], key === 'health' ? 1 : 0, 100, stats[key]);
    }
  }
  const id = native && safeId(raw.id);
  const traits = native ? raw.traits : card.tags;
  const rankStyle = native && ['ancient', 'cultivation', 'fantasy', 'modern'].includes(String(raw.rankStyle))
    ? (String(raw.rankStyle) as 'ancient' | 'cultivation' | 'fantasy' | 'modern')
    : undefined;
  const worldRules = native ? importWorldRules(raw.worldRules) : undefined;
  const hiddenBranches = native ? importHiddenBranches(raw.hiddenBranches) : undefined;

  return {
    version: 1,
    id: id && id !== 'cultivation' ? id : newWorldId(),
    name,
    description: native ? text(raw.description, 500) : description.slice(0, 120),
    background: native ? text(raw.background) : background.slice(0, 8000) || `${name}的世界`,
    realms: native && realms.length >= 2 ? realms : [...DEFAULT_REALMS],
    ...(native && socialRanks.length >= 2 ? { socialRanks } : {}),
    playerName: native && text(raw.playerName, 80) || '无名旅人',
    initialAge: age,
    initialLifespan: Math.max(age + 1, numberIn(raw.initialLifespan, 1, 100000, 80)),
    initialStats: stats,
    traits: traits === undefined ? ['初入世界'] : splitList(traits),
    lorebook,
    ...(rankStyle ? { rankStyle } : {}),
    ...(worldRules ? { worldRules } : {}),
    ...(hiddenBranches ? { hiddenBranches } : {}),
    eventPool: native ? importEvents(raw.eventPool ?? [], realms.length >= 2 ? realms.length : DEFAULT_REALMS.length) : firstMes
      ? [{
          id: 'first-mes',
          title: '开端',
          narration: firstMes,
          weight: 10,
          choices: [
            { id: 'a', label: '迎接命运', outcomeText: '故事翻开了第一页。', effect: { stats: { mindset: 3 } } },
            { id: 'b', label: '谨慎观察', outcomeText: '你记下了周围的细节。', effect: { stats: { comprehension: 3 } } },
          ],
        }]
      : [],
  };
}

function importLoreEntries(rawEntries: unknown): LoreEntry[] {
  const list = Array.isArray(rawEntries) ? rawEntries : isRecord(rawEntries) ? Object.values(rawEntries) : null;
  if (!list || list.length > 1000) throw new Error('世界书 entries 应为数组或对象，最多 1000 条');
  const ids = new Set<string>();
  let patterns = 0;
  return list.map((item, index) => {
    if (!isRecord(item) || typeof item.content !== 'string') throw new Error(`第 ${index + 1} 条世界书缺少文本内容`);
    const ext = isRecord(item.extensions) ? item.extensions : {};
    const keys = splitList(item.keys ?? item.key);
    patterns += keys.filter((key) => key.startsWith('/') && key.lastIndexOf('/') > 0).length;
    if (patterns > 128) throw new Error('为避免手机卡顿，每个世界最多支持 128 个正则关键词');
    const probability = item.probability ?? ext.probability;
    const group = text(item.group ?? ext.group, 200);
    const entry: LoreEntry = {
      id: uniqueId(item.id ?? item.uid?.toString(), 'lore', ids),
      comment: text(item.comment ?? item.name, 200),
      keys,
      content: text(item.content, 16000),
      constant: bool(item.constant ?? ext.constant),
      enabled: !bool(item.disable) && !bool(item.disabled) && !bool(ext.disable) && bool(item.enabled ?? ext.enabled, true),
      order: numberIn(item.order ?? item.insertion_order ?? ext.order, -100000, 100000, 100),
    };
    if (probability != null && bool(item.useProbability ?? ext.useProbability, true)) {
      entry.probability = numberIn(probability, 0, 100, 100);
    }
    if (group) entry.group = group;
    return entry;
  });
}

function importEffect(input: unknown): ChoiceEffect {
  const effect: ChoiceEffect = {};
  if (!isRecord(input)) return effect;
  if (isRecord(input.stats)) {
    effect.stats = {};
    for (const key of Object.keys(DEFAULT_STATS) as (keyof Stats)[]) {
      if (typeof input.stats[key] === 'number' && Number.isFinite(input.stats[key])) {
        effect.stats[key] = numberIn(input.stats[key], -100, 100, 0);
      }
    }
  }
  if (typeof input.lifespan === 'number' && Number.isFinite(input.lifespan)) {
    effect.lifespan = numberIn(input.lifespan, -100, 100, 0);
  }
  if (text(input.addMemory)) effect.addMemory = text(input.addMemory, 120);
  if (text(input.setFlag)) effect.setFlag = text(input.setFlag, 40);
  if (Array.isArray(input.setFlags)) effect.setFlags = splitList(input.setFlags).slice(0, 8);
  if (isRecord(input.society)) {
    const society: NonNullable<ChoiceEffect['society']> = {};
    for (const key of ['stability', 'prosperity'] as const) {
      if (typeof input.society[key] === 'number' && Number.isFinite(input.society[key])) {
        society[key] = numberIn(input.society[key], -100, 100, 0);
      }
    }
    effect.society = society;
  }
  return effect;
}

function importRequirement(raw: unknown): ChoiceRequirement | undefined {
  if (!isRecord(raw)) return undefined;
  const req: ChoiceRequirement = {};
  if (raw.minRealm != null) req.minRealm = numberIn(raw.minRealm, 0, 99, 0);
  if (raw.maxRealm != null) req.maxRealm = numberIn(raw.maxRealm, 0, 99, 99);
  if (raw.minAge != null) req.minAge = numberIn(raw.minAge, 0, 100000, 0);
  if (raw.maxAge != null) req.maxAge = numberIn(raw.maxAge, 0, 100000, 100000);
  if (raw.dead === true) req.dead = true;
  if (isRecord(raw.stats)) {
    req.stats = {};
    for (const key of Object.keys(DEFAULT_STATS) as (keyof Stats)[]) {
      if (typeof raw.stats[key] === 'number' && Number.isFinite(raw.stats[key])) {
        req.stats[key] = numberIn(raw.stats[key], 0, 100, 0);
      }
    }
  }
  if (Array.isArray(raw.requiredFlags)) req.requiredFlags = splitList(raw.requiredFlags).slice(0, 20);
  if (Array.isArray(raw.excludedFlags)) req.excludedFlags = splitList(raw.excludedFlags).slice(0, 20);
  if (Array.isArray(raw.requiredTraits)) req.requiredTraits = splitList(raw.requiredTraits).slice(0, 20);
  if (isRecord(raw.society)) {
    req.society = {};
    for (const key of ['stability', 'prosperity'] as const) {
      if (typeof raw.society[key] === 'number' && Number.isFinite(raw.society[key])) {
        req.society[key] = numberIn(raw.society[key], 0, 100, 0);
      }
    }
  }
  return req;
}

function importWorldRules(raw: unknown): WorldRules | undefined {
  if (!isRecord(raw)) return undefined;
  const taboo = splitList(raw.taboo).map((t) => t.slice(0, 300)).slice(0, 30);
  const constraints: WorldRules['constraints'] = [];
  if (Array.isArray(raw.constraints)) {
    for (const item of raw.constraints.slice(0, 40)) {
      if (!isRecord(item)) continue;
      const id = text(item.id, 80) || `rule-${constraints.length + 1}`;
      const description = text(item.description, 200);
      const message = text(item.message, 300);
      if (!description || !message) continue;
      const constraint: WorldRules['constraints'][number] = { id, description, message };
      if (Array.isArray(item.forbiddenFlags)) constraint.forbiddenFlags = splitList(item.forbiddenFlags).slice(0, 20);
      if (Array.isArray(item.forbiddenKeywords)) constraint.forbiddenKeywords = splitList(item.forbiddenKeywords).slice(0, 20);
      const unless = importRequirement(item.unless);
      if (unless) constraint.unless = unless;
      if (isRecord(item.penalty)) constraint.penalty = importEffect(item.penalty);
      constraints.push(constraint);
    }
  }
  if (taboo.length === 0 && constraints.length === 0) return undefined;
  return { ...(taboo.length ? { taboo } : {}), constraints };
}

function importHiddenBranches(raw: unknown): HiddenBranch[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: HiddenBranch[] = [];
  for (const item of raw.slice(0, 60)) {
    if (!isRecord(item)) continue;
    const id = text(item.id, 80) || `branch-${out.length + 1}`;
    const title = text(item.title, 120);
    const narration = text(item.narration, 800);
    if (!title || !narration) continue;
    const requirement = importRequirement(item.requirement);
    if (!requirement) continue;
    out.push({
      id,
      title,
      narration,
      requirement,
      reward: importEffect(item.reward),
      ...(typeof item.rankBonus === 'number' && Number.isFinite(item.rankBonus)
        ? { rankBonus: numberIn(item.rankBonus, 0, 500, 0) } : {}),
      ...(text(item.secretTitle) ? { secretTitle: text(item.secretTitle, 120) } : {}),
      ...(item.ending === 'immediate' ? { ending: 'immediate' as const } : {}),
    });
  }
  return out.length ? out : undefined;
}

function importEvents(pool: unknown, realmCount: number): ScenarioEvent[] {
  if (!Array.isArray(pool) || pool.length > 250) throw new Error('本地事件应为数组，最多 250 个');
  const ids = new Set<string>();
  return pool.map((raw, i) => {
    if (!isRecord(raw) || !text(raw.title) || !text(raw.narration)) throw new Error(`事件 ${i + 1} 需要标题和剧情`);
    if (!Array.isArray(raw.choices) || !raw.choices.length || raw.choices.length > 12) {
      throw new Error(`事件 ${i + 1} 需要 1–12 个选项`);
    }
    const choiceIds = new Set<string>();
    const event: ScenarioEvent = {
      id: uniqueId(raw.id, 'event', ids),
      title: text(raw.title, 120),
      narration: text(raw.narration),
      weight: numberIn(raw.weight, 1, 10000, 1),
      choices: raw.choices.map((choice: unknown, j: number): Choice => {
        if (!isRecord(choice) || !text(choice.label) || !text(choice.outcomeText)) {
          throw new Error(`事件 ${i + 1} 的选项 ${j + 1} 需要行动和结果`);
        }
        return {
          id: uniqueId(choice.id, 'choice', choiceIds), label: text(choice.label, 300),
          outcomeText: text(choice.outcomeText, 2000), effect: importEffect(choice.effect),
        };
      }),
    };
    if (raw.minRealm != null) event.minRealm = numberIn(raw.minRealm, 0, realmCount - 1, 0);
    if (text(raw.requiredFlag)) event.requiredFlag = text(raw.requiredFlag, 40);
    return event;
  });
}

export function getWorldInfo(scenario: Scenario): WorldInfoConfig | undefined {
  return scenario.world;
}

/** 使用独立随机流，检查设定不推进游戏随机状态。 */
export function matchWorldLore(scenario: Scenario, state: WorldState, extra = ''): LoreEntry[] {
  if (!scenario.world) return [];
  const player = state.characters[state.playerId];
  const scanText = [
    scenario.realms[player.realmIndex],
    ...player.traits,
    ...player.memory.slice(-3),
    ...state.log.slice(-4).map((l) => l.text),
    ...state.timeline.slice(-3).map((t) => `${t.title} ${t.narration} ${t.outcome ?? ''}`),
    extra,
  ].join('\n');
  const random = nextRandom(state.rngState ^ Math.imul(state.turn + 1, 0x9e3779b1)).value;
  return matchLorebook(scenario.world.lorebook, scanText, { maxChars: 1500, random });
}

export function buildWorldPrompt(scenario: Scenario, state: WorldState): string {
  if (!scenario.world) return '';
  const matched = matchWorldLore(scenario, state);
  const parts: string[] = [];
  if (scenario.world.background.trim()) {
    parts.push(`【世界观背景】\n${scenario.world.background}`);
  }
  if (matched.length > 0) {
    parts.push(`【触发的世界设定】\n${matched.map((e) => `- ${e.content}`).join('\n')}`);
  }
  return parts.join('\n');
}
