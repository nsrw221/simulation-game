import type {
  Choice,
  ChoiceEffect,
  ChoiceRequirement,
  BuiltinWorldContent,
  EventPredicate,
  EventSlot,
  EventVariant,
  HiddenBranch,
  LoreEntry,
  NpcEffect,
  Scenario,
  ScenarioEvent,
  StatKey,
  Stats,
  AttributeDef,
  WorldModule,
  WorldCardParseOptions,
  WorldNpcDef,
  WorldSnapshot,
  WorldRules,
  WorldInfoConfig,
  WorldState,
} from './types.js';
import { nextRandom } from './rng.js';
import { defaultAttributes, defaultStatsMap, STAT_KEYS } from './attributes.js';
import { MAX_WORLD_CARD_CHARS, validateBuiltinWorldContent, validateWorldCardV2 } from './world-schema.js';
import { WORLD_CARD_FORMAT, WORLD_SCHEMA_VERSION } from './types.js';

export type { WorldModule, WorldSnapshot, AttributeDef, WorldNpcDef, BuiltinWorldContent } from './types.js';
export { WORLD_SCHEMA_VERSION, WORLD_CARD_FORMAT } from './types.js';
export { MAX_WORLD_CARD_CHARS } from './world-schema.js';

/** 内置世界 ID 保留；自定义世界存储与注册表不得占用。 */
export const BUILTIN_WORLD_IDS = ['cultivation', 'urban-life', 'fantasy-adventure'] as const;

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
export function compileWorldModule(input: WorldModule, options: WorldCardParseOptions = {}): Scenario {
  const mod = importWorldJson(input, options);
  const realms = mod.realms.filter(Boolean);
  const safeRealms = realms.length >= 2 ? realms : DEFAULT_REALMS;
  const fallbackEvents = buildFallbackEvents(mod.name);
  const attributes = mod.attributes?.length ? mod.attributes : defaultAttributes();
  const playerStats = { ...mod.initialStats };

  return {
      id: mod.id,
      title: mod.name,
      description: mod.description || '自定义世界观剧本',
      realms: safeRealms,
      ...(mod.socialRanks?.length ? { socialRanks: mod.socialRanks } : {}),
      attributes,
      ...(mod.lifespanLabel ? { lifespanLabel: mod.lifespanLabel } : {}),
      ...(mod.allowBreakthrough !== undefined ? { allowBreakthrough: mod.allowBreakthrough } : {}),
      rankStyle: mod.rankStyle,
      ...(mod.worldRules ? { worldRules: mod.worldRules } : {}),
      ...(mod.hiddenBranches ? { hiddenBranches: mod.hiddenBranches } : {}),
      world: { background: mod.background, lorebook: mod.lorebook },
      worldCard: mod,
      createInitialState(mode, seed) {
        const worldSnapshot: WorldSnapshot = {
          schemaVersion: mod.schemaVersion,
          contentVersion: mod.contentVersion,
          source: 'card',
          scenarioId: mod.id,
          module: structuredClone(mod),
        };
        const characters: WorldState['characters'] = {
          player: {
            id: 'player',
            name: mod.playerName || '无名旅人',
            age: mod.initialAge,
            lifespan: mod.initialLifespan,
            realmIndex: 0,
            stats: { ...playerStats },
            traits: [...mod.traits],
            memory: [`来到${mod.name}，命运就此展开。`],
          },
        };
        for (const npc of mod.npcs ?? []) {
          characters[npc.id] = {
            id: npc.id,
            name: npc.name,
            age: npc.age,
            lifespan: Math.max(mod.initialLifespan, npc.age + 1),
            realmIndex: 0,
            stats: { ...playerStats },
            traits: [...(npc.traits ?? [])],
            memory: [],
            goal: npc.goal,
            affinity: npc.affinity ?? 50,
            ...(npc.lastAction ? { lastAction: npc.lastAction } : {}),
          };
        }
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
        characters,
        flags: [...(mod.startingFlags ?? [])],
        log: [{ turn: 0, year: 1, text: mod.background.slice(0, 80) || `你踏入了${mod.name}。` }],
        timeline: [],
        society: { stability: 50, prosperity: 50 },
        worldSnapshot,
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
  if (id && used.has(id)) throw new Error(`ID 重复：${id}`);
  let n = used.size;
  while (!id || used.has(id)) id = `${prefix}-${++n}`;
  used.add(id);
  return id;
}

/**
 * 导入纯 JSON 世界卡：schemaVersion 2 严格校验；旧版本世界卡与 SillyTavern
 * 角色卡/世界书走兼容适配器，并升级为当前结构。绝不执行脚本或 HTML。
 */
export function importWorldJson(raw: unknown, options: WorldCardParseOptions = {}): WorldModule {
  if (!isRecord(raw)) throw new Error('JSON 根节点必须是对象');
  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    throw new Error('世界卡必须是可序列化的纯 JSON 对象');
  }
  if (typeof serialized !== 'string') throw new Error('世界卡必须是可序列化的纯 JSON 对象');
  if (serialized.length > MAX_WORLD_CARD_CHARS) {
    throw new Error(`世界卡 JSON 过大，超过上限 ${MAX_WORLD_CARD_CHARS} 字符`);
  }
  if (raw.schemaVersion !== undefined) {
    if (raw.schemaVersion !== WORLD_SCHEMA_VERSION) {
      throw new Error(`不支持的世界卡 schemaVersion：${String(raw.schemaVersion)}`);
    }
    const errors = validateWorldCardV2(raw, options);
    if (errors.length > 0) {
      const shown = errors.slice(0, 8).join('；');
      const more = errors.length > 8 ? `；另有 ${errors.length - 8} 项错误` : '';
      throw new Error(`世界卡校验失败：${shown}${more}`);
    }
    return importWorldCardV2(raw, options);
  }
  const looksExternal = 'spec' in raw || 'data' in raw || 'character_book' in raw || 'entries' in raw;
  if (raw.version !== undefined && raw.version !== 1 && !looksExternal) {
    throw new Error(`世界模块版本不受支持：${String(raw.version)}`);
  }
  return importLegacyWorldJson(raw);
}

function importLegacyWorldJson(raw: Record<string, unknown>): WorldModule {
  const card = isRecord(raw.data) ? raw.data : raw;
  const native = Array.isArray(raw.lorebook) || Array.isArray(raw.eventPool);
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
    format: WORLD_CARD_FORMAT,
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: 1,
    id: id && id !== 'cultivation' ? id : newWorldId(),
    name,
    description: native ? text(raw.description, 500) : description.slice(0, 120),
    background: native ? (text(raw.background) || `${name}的世界`) : background.slice(0, 8000) || `${name}的世界`,
    realms: native && realms.length >= 2 ? realms : [...DEFAULT_REALMS],
    ...(native && socialRanks.length >= 2 ? { socialRanks } : {}),
    playerName: native && text(raw.playerName, 80) || '无名旅人',
    initialAge: age,
    initialLifespan: Math.max(age + 1, numberIn(raw.initialLifespan, 1, 100000, 80)),
    initialStats: stats,
    traits: traits === undefined ? ['初入世界'] : splitList(traits),
    attributes: defaultAttributes(),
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

function importWorldCardV2(raw: Record<string, unknown>, options: WorldCardParseOptions): WorldModule {
  const realms = (raw.realms as unknown[]).map((value) => text(value, 60)).filter(Boolean);
  const socialRanks = Array.isArray(raw.socialRanks)
    ? raw.socialRanks.map((value) => text(value, 60)).filter(Boolean) : [];
  const attributes: AttributeDef[] = (raw.attributes as unknown[]).filter(isRecord).map((item) => ({
    key: item.key as AttributeDef['key'],
    label: text(item.label, 40),
    ...(text(item.description, 160) ? { description: text(item.description, 160) } : {}),
  }));
  const initialStats: Stats = { ...defaultStatsMap() };
  const rawStats = isRecord(raw.initialStats) ? raw.initialStats : {};
  for (const key of STAT_KEYS) {
    if (rawStats[key] !== undefined) initialStats[key] = numberIn(rawStats[key], 0, 100, initialStats[key]);
  }
  const traits = splitList(raw.traits);
  const lorebook = importLoreEntries(raw.lorebook);
  const eventPool = importEvents(raw.eventPool, realms.length, options.allowInternalEventSchema === true);
  const worldRules = raw.worldRules !== undefined ? importWorldRules(raw.worldRules) : undefined;
  const hiddenBranches = raw.hiddenBranches !== undefined ? importHiddenBranches(raw.hiddenBranches) : undefined;
  const npcs = importNpcs(raw.npcs);
  const startingFlags = Array.isArray(raw.startingFlags) ? splitList(raw.startingFlags) : [];
  const dependencies = Array.isArray(raw.dependencies) ? splitList(raw.dependencies).slice(0, 10) : [];
  const author = text(raw.author, 100);
  const lifespanLabel = text(raw.lifespanLabel, 20);
  const rankStyle = ['ancient', 'cultivation', 'fantasy', 'modern'].includes(String(raw.rankStyle))
    ? (String(raw.rankStyle) as WorldModule['rankStyle']) : undefined;
  return {
    format: WORLD_CARD_FORMAT,
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: Number(raw.contentVersion),
    id: String(raw.id),
    name: text(raw.name, 100),
    description: text(raw.description, 500),
    ...(author ? { author } : {}),
    background: text(raw.background, 8000),
    realms,
    ...(socialRanks.length >= 2 ? { socialRanks } : {}),
    attributes,
    playerName: text(raw.playerName, 80) || '无名旅人',
    initialAge: numberIn(raw.initialAge, 0, 100000, 16),
    initialLifespan: numberIn(raw.initialLifespan, 1, 1000000, 80),
    initialStats,
    traits,
    lorebook,
    eventPool,
    ...(rankStyle ? { rankStyle } : {}),
    ...(worldRules ? { worldRules } : {}),
    ...(hiddenBranches ? { hiddenBranches } : {}),
    ...(startingFlags.length ? { startingFlags } : {}),
    ...(raw.allowBreakthrough === true || raw.allowBreakthrough === false
      ? { allowBreakthrough: raw.allowBreakthrough } : {}),
    ...(lifespanLabel ? { lifespanLabel } : {}),
    ...(npcs.length ? { npcs } : {}),
    ...(dependencies.length ? { dependencies } : {}),
  };
}

function importNpcs(raw: unknown): WorldNpcDef[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((item) => ({
    id: String(item.id),
    name: text(item.name, 100),
    age: numberIn(item.age, 0, 100000, 20),
    goal: text(item.goal, 300),
    ...(item.affinity !== undefined ? { affinity: numberIn(item.affinity, 0, 100, 50) } : {}),
    ...(Array.isArray(item.traits) ? { traits: splitList(item.traits) } : {}),
    ...(text(item.lastAction, 300) ? { lastAction: text(item.lastAction, 300) } : {}),
  }));
}

/** 从当前 Scenario 生成可序列化快照；卡世界保存完整模块，内置世界保存白名单纯数据内容。 */
export function snapshotForScenario(scenario: Scenario): WorldSnapshot {
  if (scenario.worldCard) {
    return {
      schemaVersion: scenario.worldCard.schemaVersion,
      contentVersion: scenario.worldCard.contentVersion,
      source: 'card',
      scenarioId: scenario.id,
      module: structuredClone(scenario.worldCard),
    };
  }
  const content: BuiltinWorldContent = {
    title: scenario.title,
    description: scenario.description,
    realms: [...scenario.realms],
    eventPool: structuredClone(scenario.eventPool),
    ...(scenario.worldRules ? { worldRules: structuredClone(scenario.worldRules) } : {}),
    ...(scenario.hiddenBranches ? { hiddenBranches: structuredClone(scenario.hiddenBranches) } : {}),
    ...(scenario.rankStyle ? { rankStyle: scenario.rankStyle } : {}),
    ...(typeof scenario.autoBreakthrough === 'boolean' ? { autoBreakthrough: scenario.autoBreakthrough } : {}),
  };
  const errors = validateBuiltinWorldContent(content);
  if (errors.length > 0) {
    throw new Error(`内置世界内容校验失败：${errors.slice(0, 8).join('；')}`);
  }
  return {
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: 1,
    source: 'builtin',
    scenarioId: scenario.id,
    content,
  };
}

/** 存档中的快照必须能重新通过同一套世界卡校验；无效快照返回 undefined。 */
export function decodeWorldSnapshot(raw: unknown, options: WorldCardParseOptions = {}): WorldSnapshot | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.schemaVersion !== WORLD_SCHEMA_VERSION) return undefined;
  if (!Number.isInteger(raw.contentVersion) || (raw.contentVersion as number) < 1) return undefined;
  if (raw.source !== 'builtin' && raw.source !== 'card') return undefined;
  if (!safeId(raw.scenarioId)) return undefined;
  const scenarioId = String(raw.scenarioId);
  const contentVersion = Number(raw.contentVersion);
  if (raw.source === 'builtin') {
    if (raw.content === undefined) {
      return { schemaVersion: WORLD_SCHEMA_VERSION, contentVersion, source: 'builtin', scenarioId };
    }
    if (validateBuiltinWorldContent(raw.content).length > 0) return undefined;
    try {
      return {
        schemaVersion: WORLD_SCHEMA_VERSION,
        contentVersion,
        source: 'builtin',
        scenarioId,
        content: cloneBuiltinContent(raw.content as BuiltinWorldContent),
      };
    } catch {
      return undefined;
    }
  }
  if (!isRecord(raw.module)) return undefined;
  try {
    const module = importWorldJson(raw.module, options);
    if (module.id !== scenarioId || module.schemaVersion !== raw.schemaVersion || module.contentVersion !== contentVersion) {
      return undefined;
    }
    return {
      schemaVersion: module.schemaVersion,
      contentVersion: module.contentVersion,
      source: 'card',
      scenarioId,
      module,
    };
  } catch {
    return undefined;
  }
}

/** 只复制白名单内的纯数据字段，不携带任何函数或额外属性。 */
function cloneBuiltinContent(content: BuiltinWorldContent): BuiltinWorldContent {
  return {
    title: content.title,
    description: content.description,
    realms: [...content.realms],
    eventPool: structuredClone(content.eventPool),
    ...(content.worldRules ? { worldRules: structuredClone(content.worldRules) } : {}),
    ...(content.hiddenBranches ? { hiddenBranches: structuredClone(content.hiddenBranches) } : {}),
    ...(content.rankStyle ? { rankStyle: content.rankStyle } : {}),
    ...(typeof content.autoBreakthrough === 'boolean' ? { autoBreakthrough: content.autoBreakthrough } : {}),
  };
}

/** 将内置快照中冻结的纯数据字段按白名单覆盖当前注册表剧本，保留内置函数。 */
export function restoreBuiltinScenario(scenario: Scenario, snapshot: WorldSnapshot): Scenario {
  if (snapshot.source !== 'builtin' || !snapshot.content) return scenario;
  if (validateBuiltinWorldContent(snapshot.content).length > 0) return scenario;
  const content = snapshot.content;
  const restored: Scenario = {
    ...scenario,
    title: content.title,
    description: content.description,
    realms: [...content.realms],
    eventPool: structuredClone(content.eventPool),
  };
  if (content.worldRules) restored.worldRules = structuredClone(content.worldRules);
  else delete restored.worldRules;
  if (content.hiddenBranches) restored.hiddenBranches = structuredClone(content.hiddenBranches);
  else delete restored.hiddenBranches;
  if (content.rankStyle) restored.rankStyle = content.rankStyle;
  else delete restored.rankStyle;
  if (typeof content.autoBreakthrough === 'boolean') restored.autoBreakthrough = content.autoBreakthrough;
  else delete restored.autoBreakthrough;
  return restored;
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
  if (typeof input.setStage === 'number' && Number.isFinite(input.setStage)) {
    effect.setStage = numberIn(input.setStage, 0, 99, 0);
  }
  if (Array.isArray(input.npcEffects)) {
    const npcEffects: NpcEffect[] = [];
    for (const item of input.npcEffects.slice(0, 6)) {
      if (!isRecord(item)) continue;
      const npcId = text(item.npcId, 100);
      if (!npcId) continue;
      const npcEffect: NpcEffect = { npcId };
      if (typeof item.affinity === 'number' && Number.isFinite(item.affinity)) {
        npcEffect.affinity = numberIn(item.affinity, -20, 20, 0);
      }
      if (text(item.memory, 120)) npcEffect.memory = text(item.memory, 120);
      if (text(item.lastAction, 120)) npcEffect.lastAction = text(item.lastAction, 120);
      npcEffects.push(npcEffect);
    }
    effect.npcEffects = npcEffects;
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
  const constraintIds = new Set<string>();
  if (Array.isArray(raw.constraints)) {
    for (const item of raw.constraints.slice(0, 40)) {
      if (!isRecord(item)) continue;
      const id = text(item.id, 80) || `rule-${constraints.length + 1}`;
      if (constraintIds.has(id)) throw new Error(`铁律 ID 重复：${id}`);
      constraintIds.add(id);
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
  const branchIds = new Set<string>();
  for (const item of raw.slice(0, 60)) {
    if (!isRecord(item)) continue;
    const id = text(item.id, 80) || `branch-${out.length + 1}`;
    if (branchIds.has(id)) throw new Error(`隐藏分支 ID 重复：${id}`);
    branchIds.add(id);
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

function importEventPredicate(raw: unknown): EventPredicate {
  if (!isRecord(raw)) throw new Error('内部事件条件格式错误');
  switch (raw.op) {
    case 'all':
    case 'any':
      if (!Array.isArray(raw.nodes)) throw new Error('内部事件条件缺少 nodes');
      return { op: raw.op, nodes: raw.nodes.map(importEventPredicate) };
    case 'hasFlag':
    case 'notFlag':
      return { op: raw.op, flag: text(raw.flag, 40) };
    case 'npcPresent':
    case 'npcAbsent':
      return { op: raw.op, npcId: String(raw.npcId) };
    case 'npcAffinityGte':
    case 'npcAffinityLte':
      return { op: raw.op, npcId: String(raw.npcId), value: Number(raw.value) };
    case 'statGte':
    case 'statLte':
      return { op: raw.op, stat: raw.stat as StatKey, value: Number(raw.value) };
    case 'stageGte':
    case 'stageLte':
    case 'turnGte':
      return { op: raw.op, value: Number(raw.value) };
    case 'eventOccurred':
      return { op: raw.op, eventId: String(raw.eventId) };
    default:
      throw new Error('内部事件条件使用了未知操作');
  }
}

function importChoiceList(raw: unknown, where: string, choiceIds: Set<string>): Choice[] {
  if (!Array.isArray(raw)) throw new Error(`${where} 的选项格式错误`);
  return raw.map((choice, index) => {
    if (!isRecord(choice) || !text(choice.label) || !text(choice.outcomeText)) {
      throw new Error(`${where} 的选项 ${index + 1} 需要行动和结果`);
    }
    return {
      id: uniqueId(choice.id, 'choice', choiceIds),
      label: text(choice.label, 300),
      outcomeText: text(choice.outcomeText, 2000),
      effect: importEffect(choice.effect),
    };
  });
}

function importEventSlots(rawSlots: unknown, choiceIds: Set<string>, where: string): EventSlot[] {
  if (!Array.isArray(rawSlots)) throw new Error(`${where} 的插槽格式错误`);
  return rawSlots.map((slot, slotIndex) => {
    if (!isRecord(slot) || !Array.isArray(slot.variants)) {
      throw new Error(`${where} 的第 ${slotIndex + 1} 个插槽格式错误`);
    }
    const slotLabel = `${where} 第 ${slotIndex + 1} 个插槽`;
    return {
      id: String(slot.id),
      priority: numberIn(slot.priority, -100, 100, 0),
      exclusive: slot.exclusive === true,
      variants: slot.variants.map((variant, variantIndex): EventVariant => {
        if (!isRecord(variant)) {
          throw new Error(`${slotLabel} 的第 ${variantIndex + 1} 个变体格式错误`);
        }
        return {
          id: String(variant.id),
          priority: numberIn(variant.priority, -100, 100, 0),
          ...(variant.fallback !== undefined ? { fallback: variant.fallback === true } : {}),
          ...(variant.condition !== undefined ? { condition: importEventPredicate(variant.condition) } : {}),
          ...(variant.bodyOverride !== undefined ? { bodyOverride: text(variant.bodyOverride, 8000) } : {}),
          ...(variant.bodyAppend !== undefined ? { bodyAppend: text(variant.bodyAppend, 8000) } : {}),
          ...(variant.extraChoices !== undefined
            ? { extraChoices: importChoiceList(variant.extraChoices, `${slotLabel} 的变体 ${variantIndex + 1}`, choiceIds) }
            : {}),
          ...(variant.hideChoiceIds !== undefined
            ? { hideChoiceIds: Array.isArray(variant.hideChoiceIds) ? variant.hideChoiceIds.map(String) : [] }
            : {}),
        };
      }),
    };
  });
}

function importEvents(pool: unknown, realmCount: number, allowInternalEventSchema = false): ScenarioEvent[] {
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
      choices: importChoiceList(raw.choices, `事件 ${i + 1}`, choiceIds),
    };
    if (raw.minRealm != null) event.minRealm = numberIn(raw.minRealm, 0, realmCount - 1, 0);
    if (text(raw.requiredFlag)) event.requiredFlag = text(raw.requiredFlag, 40);
    if (text(raw.excludedFlag)) event.excludedFlag = text(raw.excludedFlag, 40);
    if (raw.once === true) event.once = true;
    if (raw.requirement !== undefined) {
      const requirement = importRequirement(raw.requirement);
      if (requirement) event.requirement = requirement;
    }
    if (allowInternalEventSchema) {
      if (raw.condition !== undefined) event.condition = importEventPredicate(raw.condition);
      if (raw.slots !== undefined) event.slots = importEventSlots(raw.slots, choiceIds, `事件 ${i + 1}`);
      if (raw.cooldownTurns !== undefined) event.cooldownTurns = Number(raw.cooldownTurns);
      if (raw.exitChoiceId !== undefined) event.exitChoiceId = String(raw.exitChoiceId);
    }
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
