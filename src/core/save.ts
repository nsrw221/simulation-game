import { clampStat, sanitizeEffect } from './rules.js';
import {
  GROWTH_RULES_VERSION, GROWTH_SAVE_VERSION, clampGrowthStatValue, cultivationRequirementUnits,
  failureRecoveryWeeks,
} from './growth-rules.js';
import { VersionedStorage, type StorageReadResult, type StorageWriteResult } from './storage.js';
import { decodeLife } from './life-contract.js';
import { decodeWorldSnapshot } from './world-module.js';
import type {
  ActionCheck, ActionRecord, Character, Choice, GameMode, LogEntry, SocialImpact, SocietyMetrics,
  StatDelta, Stats, TimelineEntry, TimeUnit, TurnPresentation, WorldSnapshot, WorldState, GrowthRecoveryKind, GrowthState,
} from './types.js';
import type { KeyValueStorage } from './storage.js';

export type { KeyValueStorage } from './storage.js';

// 与 world-schema.ts 的事件卡文本上限对齐。
const MAX_EVENT_NARRATION = 8000;
const MAX_EVENT_CHOICE_LABEL = 300;
const MAX_EVENT_CHOICE_OUTCOME = 2000;
const MAX_RULE_MESSAGE = 300;
const MAX_CONSTRAINT_DESCRIPTION = 200;
// 手动结算的 outcome 由“选项标签 + —— + 结果”组成；触发世界铁律时，
// 结果末尾还会追加 "\n\n【触犯铁律】" + 铁律 message。
const MAX_HISTORY_OUTCOME =
  MAX_EVENT_CHOICE_LABEL + '——'.length + MAX_EVENT_CHOICE_OUTCOME
  + '\n\n【触犯铁律】'.length + MAX_RULE_MESSAGE;
// 自由行动触发铁律时，判定原因由 constraint.description + "：" + message 构成。
const MAX_ACTION_CHECK_REASON = MAX_CONSTRAINT_DESCRIPTION + 1 + MAX_RULE_MESSAGE;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number, allowEmpty = true): string | null {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) return null;
  return value;
}

function integer(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

function numberValue(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function stringList(value: unknown, maxLength = 500): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, maxLength)).slice(0, 2000)
    : [];
}

function decodeStats(raw: unknown, growthRealmIndex?: number): Stats | null {
  if (!isRecord(raw)) return null;
  const result = {} as Stats;
  for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    const value = raw[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    result[key] = growthRealmIndex === undefined
      ? clampStat(value)
      : clampGrowthStatValue(growthRealmIndex, value);
  }
  return result;
}

function decodeCharacter(raw: unknown, fallbackId: string, growthRules: boolean): Character | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id, 100, false) ?? fallbackId;
  const name = text(raw.name, 100, false);
  const age = integer(raw.age, 0, 100000);
  const lifespan = integer(raw.lifespan, 1, 1000000);
  const realmIndex = integer(raw.realmIndex, 0, 999);
  if (growthRules && (realmIndex === null || realmIndex > 5)) return null;
  const stats = decodeStats(raw.stats, growthRules && realmIndex !== null ? realmIndex : undefined);
  if (!name || age === null || lifespan === null || realmIndex === null || !stats) return null;
  return {
    id, name, age, lifespan, realmIndex, stats,
    traits: stringList(raw.traits, 80),
    memory: stringList(raw.memory, 500),
    ...(text(raw.goal, 300) !== null ? { goal: text(raw.goal, 300)! } : {}),
    ...(numberValue(raw.affinity, 0, 100) !== null ? { affinity: numberValue(raw.affinity, 0, 100)! } : {}),
    ...(text(raw.lastAction, 500) !== null ? { lastAction: text(raw.lastAction, 500)! } : {}),
    ...(integer(raw.lastActionYear, 0, 1000000) !== null
      ? { lastActionYear: integer(raw.lastActionYear, 0, 1000000)! } : {}),
    ...(isRecord(raw.relationships) ? {
      relationships: Object.fromEntries(
        Object.entries(raw.relationships)
          .map(([id, value]) => [id, numberValue(value, 0, 100)] as const)
          .filter((entry): entry is readonly [string, number] => entry[1] !== null)
          .slice(0, 50),
      ),
    } : {}),
  };
}

const RECOVERY_KINDS: readonly GrowthRecoveryKind[] = ['qi', 'meridian', 'heart'];

function decodeGrowthState(raw: unknown, realmIndex: number): GrowthState | null {
  if (!isRecord(raw)) return null;
  const cultivation = integer(raw.cultivation, 0, cultivationRequirementUnits(realmIndex));
  if (cultivation === null) return null;
  if (typeof raw.prepared !== 'boolean' || typeof raw.consolidated !== 'boolean') return null;
  const breathWeeks = integer(raw.breathWeeks, 0, 3);
  if (breathWeeks === null) return null;
  let recovery: GrowthState['recovery'];
  if (raw.recovery !== undefined) {
    if (!isRecord(raw.recovery)) return null;
    const kind = String(raw.recovery.kind) as GrowthRecoveryKind;
    if (!RECOVERY_KINDS.includes(kind)) return null;
    const remainingWeeks = integer(raw.recovery.remainingWeeks, 1, failureRecoveryWeeks(realmIndex));
    if (remainingWeeks === null) return null;
    recovery = { kind, remainingWeeks };
  }
  return {
    cultivation,
    prepared: raw.prepared,
    consolidated: raw.consolidated,
    breathWeeks,
    ...(recovery ? { recovery } : {}),
  };
}

/** 识别必须保留、禁止当前版本覆盖的存档结构版本。v6 为当前 Phase 1 内部格式,予以支持。 */
export function unsupportedWorldVersion(raw: unknown): number | undefined {
  if (!isRecord(raw)) return undefined;
  const version = raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version)) return undefined;
  return version === 3 || version === 5 || version > 6 ? version : undefined;
}

function decodeChoice(raw: unknown, index: number, minStatDelta: number): Choice | null {
  if (!isRecord(raw)) return null;
  const label = text(raw.label, MAX_EVENT_CHOICE_LABEL, false);
  const outcomeText = text(raw.outcomeText, MAX_EVENT_CHOICE_OUTCOME);
  if (!label || outcomeText === null) return null;
  return {
    id: text(raw.id, 100, false) ?? `choice-${index + 1}`,
    label,
    outcomeText,
    effect: sanitizeEffect(raw.effect, minStatDelta),
    ...(text(raw.eventId, 100) !== null ? { eventId: text(raw.eventId, 100)! } : {}),
  };
}

/** 恢复手动回合中已抽取但尚未抉择的事件，避免刷新后剧情被重抽。 */
function decodePending(raw: unknown): TurnPresentation | undefined {
  if (!isRecord(raw)) return undefined;
  const title = text(raw.title, 200, false);
  const narration = text(raw.narration, MAX_EVENT_NARRATION, false);
  if (!title || !narration || !Array.isArray(raw.choices) || raw.choices.length < 1) return undefined;
  const mode: GameMode = raw.source === 'api' ? 'api' : 'local';
  // 本地内置事件允许 -25 反噬，读档必须保留玩家已经看到的待选效果；API 仍按 -20 收紧。
  const minStatDelta = mode === 'api' ? -20 : -25;
  const choices = raw.choices.map((choice, index) => decodeChoice(choice, index, minStatDelta))
    .filter((c): c is Choice => c !== null);
  if (choices.length === 0) return undefined;
  return {
    title,
    narration,
    choices,
    source: mode,
    ...(text(raw.eventId, 100) !== null ? { eventId: text(raw.eventId, 100)! } : {}),
  };
}

function decodeLog(raw: unknown): LogEntry | null {
  if (!isRecord(raw)) return null;
  const turn = integer(raw.turn, 0, 1000000);
  const year = integer(raw.year, 0, 1000000);
  const month = raw.month === undefined ? undefined : integer(raw.month, 1, 12);
  const week = raw.week === undefined ? undefined : integer(raw.week, 1, 4);
  const entryText = text(raw.text, 4000);
  if (turn === null || year === null || entryText === null) return null;
  return {
    turn, year,
    ...(month !== null && month !== undefined ? { month } : {}),
    ...(week !== null && week !== undefined ? { week } : {}),
    text: entryText,
  };
}

function decodeTimeline(raw: unknown): TimelineEntry | null {
  if (!isRecord(raw)) return null;
  const year = integer(raw.year, 0, 1000000);
  const age = integer(raw.age, 0, 100000);
  const title = text(raw.title, 200, false);
  const narration = text(raw.narration, MAX_EVENT_NARRATION, false);
  if (year === null || age === null || !title || !narration) return null;
  const deltas: StatDelta[] = Array.isArray(raw.deltas)
    ? raw.deltas.filter(isRecord).flatMap((delta) => {
        const key = text(delta.key, 40, false);
        const label = text(delta.label, 40, false);
        const value = numberValue(delta.delta, -1000000, 1000000);
        return key && label && value !== null ? [{ key, label, delta: value }] : [];
      })
    : [];
  return {
    year, age, title, narration, deltas,
    ...(text(raw.outcome, MAX_HISTORY_OUTCOME) !== null ? { outcome: text(raw.outcome, MAX_HISTORY_OUTCOME)! } : {}),
    ...(text(raw.eventId, 100) !== null ? { eventId: text(raw.eventId, 100)! } : {}),
    ...(text(raw.secret, 200) !== null ? { secret: text(raw.secret, 200)! } : {}),
    ...(Array.isArray(raw.news) ? { news: stringList(raw.news, 1000) } : {}),
    ...(decodeActionRecord(raw.action) ? { action: decodeActionRecord(raw.action)! } : {}),
    ...(decodeSocialImpact(raw.social) ? { social: decodeSocialImpact(raw.social)! } : {}),
    ...(raw.month === undefined ? {} : integer(raw.month, 1, 12) === null ? {} : { month: integer(raw.month, 1, 12)! }),
    ...(raw.week === undefined ? {} : integer(raw.week, 1, 4) === null ? {} : { week: integer(raw.week, 1, 4)! }),
  };
}

function decodeSociety(raw: unknown): SocietyMetrics | undefined {
  if (!isRecord(raw)) return undefined;
  const stability = numberValue(raw.stability, 0, 100);
  const prosperity = numberValue(raw.prosperity, 0, 100);
  if (stability === null || prosperity === null) return undefined;
  return { stability, prosperity };
}

function decodeSocialImpact(raw: unknown): SocialImpact | undefined {
  if (!isRecord(raw)) return undefined;
  const rankIndex = integer(raw.rankIndex, 0, 999);
  const rankName = text(raw.rankName, 100, false);
  const multiplier = numberValue(raw.multiplier, 0, 100);
  const summary = text(raw.summary, 500, false);
  if (rankIndex === null || !rankName || multiplier === null || !summary) return undefined;
  const changes: Partial<SocietyMetrics> = {};
  if (isRecord(raw.changes)) {
    for (const key of ['stability', 'prosperity'] as const) {
      const value = numberValue(raw.changes[key], -100, 100);
      if (value !== null) changes[key] = value;
    }
  }
  return { rankIndex, rankName, multiplier, changes, summary };
}

function decodeActionRecord(raw: unknown): ActionRecord | undefined {
  if (!isRecord(raw) || !isRecord(raw.intent) || !isRecord(raw.check)) return undefined;
  const actionText = text(raw.text, 300, false);
  const actionType = ['cultivate', 'explore', 'social', 'fight', 'travel', 'rest', 'other'].includes(String(raw.intent.actionType))
    ? (String(raw.intent.actionType) as ActionRecord['intent']['actionType']) : 'other';
  const approach = text(raw.intent.approach, 200) ?? '';
  const stat = ['health', 'spirit', 'comprehension', 'mindset'].includes(String(raw.check.stat))
    ? (String(raw.check.stat) as ActionCheck['stat']) : 'comprehension';
  const chance = numberValue(raw.check.chance, 0, 1);
  const roll = numberValue(raw.check.roll, 0, 1);
  const outcome = ['success', 'partial', 'failure'].includes(String(raw.check.outcome))
    ? (String(raw.check.outcome) as ActionCheck['outcome']) : 'failure';
  if (!actionText || chance === null || roll === null) return undefined;
  return {
    text: actionText,
    intent: {
      text: actionText, actionType, approach,
      ...(text(raw.intent.target, 80) !== null ? { target: text(raw.intent.target, 80)! } : {}),
    },
    check: { stat, chance, roll, outcome, reasons: stringList(raw.check.reasons, MAX_ACTION_CHECK_REASON) },
    source: raw.source === 'api' ? 'api' : 'local',
  };
}

function decodeEndingRank(raw: unknown): WorldState['endingRank'] | undefined {
  if (!isRecord(raw)) return undefined;
  if (!['S', 'A', 'B', 'C', 'D'].includes(String(raw.rank))) return undefined;
  const score = integer(raw.score, -1000000, 1000000);
  const title = text(raw.title, 200, false);
  const reason = text(raw.reason, 300, false);
  if (score === null || !title || !reason) return undefined;
  return {
    rank: String(raw.rank) as 'S' | 'A' | 'B' | 'C' | 'D',
    score, title, reason,
    ...(text(raw.secretTitle, 200) !== null ? { secretTitle: text(raw.secretTitle, 200)! } : {}),
    ...(integer(raw.bonus, 0, 100000) !== null ? { bonus: integer(raw.bonus, 0, 100000)! } : {}),
  };
}

/** 严格解析存档：拒绝缺字段或数值非法的状态，不用类型断言掩盖损坏数据。 */
export function decodeWorldState(raw: unknown): WorldState | null {
  return decodeState(raw, false);
}

/**
 * v6 待选与开局快照一致性:原始载荷必须与解码结果等值(防清洗漂移),
 * 待选事件 ID 非空,选项 ID 唯一非空,选项 eventId 存在时必须与待选事件一致。
 */
function phase1PayloadConsistent(
  raw: Record<string, unknown>,
  pending: TurnPresentation | undefined,
  worldSnapshot: WorldSnapshot | undefined,
): boolean {
  if (!sameJsonValue(raw.worldSnapshot ?? null, worldSnapshot ?? null)) return false;
  if (raw.pending === undefined) return pending === undefined;
  if (!pending || !isRecord(raw.pending)) return false;
  const rawPending = raw.pending;
  if (typeof rawPending.eventId !== 'string' || rawPending.eventId.length === 0) return false;
  if (rawPending.eventId !== pending.eventId) return false;
  if (!Array.isArray(rawPending.choices) || rawPending.choices.length !== pending.choices.length) return false;
  const seenChoiceIds = new Set<string>();
  for (let index = 0; index < rawPending.choices.length; index += 1) {
    const rawChoice = rawPending.choices[index];
    if (!isRecord(rawChoice)) return false;
    if (typeof rawChoice.id !== 'string' || rawChoice.id.length === 0 || seenChoiceIds.has(rawChoice.id)) {
      return false;
    }
    seenChoiceIds.add(rawChoice.id);
    if (rawChoice.eventId !== undefined && rawChoice.eventId !== pending.eventId) return false;
  }
  return sameJsonValue(rawPending, pending);
}

function decodeState(raw: unknown, allowInternalEventSchema: boolean): WorldState | null {
  if (!isRecord(raw)) return null;
  const phase1Version = raw.version === 6;
  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 4 && !phase1Version) return null;
  const growthRules = raw.version === 4;
  if (growthRules && (raw.growthRules !== GROWTH_RULES_VERSION || raw.scenarioId !== 'cultivation')) return null;
  if (phase1Version && (raw.scenarioId !== 'urban-life' || raw.growthRules !== undefined || raw.growth !== undefined)) {
    return null;
  }
  const scenarioId = text(raw.scenarioId, 100, false);
  const playerId = text(raw.playerId, 100, false);
  const mode = raw.mode === 'local' || raw.mode === 'api' ? raw.mode : null;
  const seed = integer(raw.seed, 0, 0xffffffff);
  const rngState = integer(raw.rngState, 0, 0xffffffff);
  const year = integer(raw.year, 1, 1000000);
  const month = raw.month === undefined ? 1 : integer(raw.month, 1, 12);
  const week = raw.week === undefined ? 1 : integer(raw.week, 1, 4);
  const timeUnit: TimeUnit = ['week', 'month', 'quarter', 'year'].includes(String(raw.timeUnit))
    ? (String(raw.timeUnit) as TimeUnit) : 'month';
  const turn = integer(raw.turn, 0, 1000000);
  if (!scenarioId || !playerId || !mode || seed === null || rngState === null || year === null || month === null || week === null || turn === null || !isRecord(raw.characters)) {
    return null;
  }
  const explicitRunId = raw.runId === undefined ? undefined : text(raw.runId, 240, false);
  if (raw.runId !== undefined && !explicitRunId) return null;
  if (phase1Version && explicitRunId === undefined) return null;
  const entries = Object.entries(raw.characters).slice(0, 200);
  const characters: Record<string, Character> = {};
  for (const [id, value] of entries) {
    const character = decodeCharacter(value, id, growthRules);
    if (character) characters[id] = character;
  }
  if (!characters[playerId]) return null;
  let worldSnapshot: WorldSnapshot | undefined;
  if (raw.worldSnapshot !== undefined) {
    worldSnapshot = decodeWorldSnapshot(raw.worldSnapshot, { allowInternalEventSchema });
    if (!worldSnapshot || worldSnapshot.scenarioId !== scenarioId) return null;
  }
  if (growthRules && worldSnapshot?.source === 'card') return null;
  if (phase1Version && (!worldSnapshot || worldSnapshot.source !== 'card' || worldSnapshot.module === undefined)) {
    return null;
  }
  const growth = growthRules
    ? decodeGrowthState(raw.growth, characters[playerId].realmIndex)
    : undefined;
  if (growthRules && !growth) return null;
  const pending = decodePending(raw.pending);
  const endingRank = decodeEndingRank(raw.endingRank);
  // v6 必须有合法 life;其他版本携带 life 一律拒绝,防止旧规则局被静默切换。
  const life = raw.life === undefined ? undefined : decodeLife(raw.life, turn);
  if (raw.life !== undefined && !life) return null;
  if (phase1Version && !life) return null;
  if (!phase1Version && raw.life !== undefined) return null;
  if (phase1Version && !phase1PayloadConsistent(raw, pending, worldSnapshot)) return null;
  const log = Array.isArray(raw.log) ? raw.log.map(decodeLog).filter((l): l is LogEntry => l !== null).slice(-2000) : [];
  const timeline = Array.isArray(raw.timeline)
    ? raw.timeline.map(decodeTimeline).filter((t): t is TimelineEntry => t !== null).slice(-2000)
    : [];
  return {
    version: growthRules ? GROWTH_SAVE_VERSION : phase1Version ? 6 : 2,
    ...(growthRules ? { growthRules: GROWTH_RULES_VERSION, growth: growth! } : {}),
    ...(life ? { life } : {}),
    scenarioId,
    runId: explicitRunId ?? `${scenarioId}:${seed}:${turn}:${mode}`,
    mode,
    autoPlay: raw.autoPlay === true,
    seed,
    rngState,
    year,
    month,
    week,
    timeUnit,
    turn,
    characters,
    playerId,
    flags: stringList(raw.flags, 80),
    log,
    timeline,
    society: decodeSociety(raw.society) ?? { stability: 50, prosperity: 50 },
    ...(worldSnapshot ? { worldSnapshot } : {}),
    status: raw.status === 'ended' ? 'ended' : 'playing',
    ...(raw.paused === true ? { paused: true } : {}),
    ...(pending ? { pending } : {}),
    ...(text(raw.ending, 2000) !== null ? { ending: text(raw.ending, 2000)! } : {}),
    ...(endingRank ? { endingRank } : {}),
  };
}

/**
 * 识别“版本较新/不受支持但不应覆盖”的载荷:
 * 未知结构版本(3/5/未来)、v6 携带未知非空目录或未来数字契约。
 * 这类存档读为 unsupported、写被拒绝,主档与备份都保持原样。
 */
const LIFE_CATALOG_BY_CONTRACT: Record<number, string> = { 1: 'urban-v1', 2: 'urban-v2' };

function unsupportedWorldPayload(raw: unknown): boolean {
  if (unsupportedWorldVersion(raw) !== undefined) return true;
  if (!isRecord(raw) || raw.version !== 6 || !isRecord(raw.life)) return false;
  const contract = raw.life.contract;
  const catalog = raw.life.catalog;
  // 契约版本与目录唯一配对:未来版本或混配只读保护,不覆盖。
  if (typeof contract === 'number' && Number.isInteger(contract)
    && LIFE_CATALOG_BY_CONTRACT[contract] === undefined) return true;
  return typeof catalog === 'string' && catalog.length > 0
    && LIFE_CATALOG_BY_CONTRACT[contract as number] !== catalog;
}

/** 仅用于提交给存储前的无损校验：对象键顺序无关，显式 undefined 视作缺省。 */
export function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameJsonValue(item, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined);
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) =>
    Object.prototype.hasOwnProperty.call(right, key) && sameJsonValue(left[key], right[key]));
}

/**
 * 解码器为兼容旧档会在读档时过滤坏条目。新提交的存档必须与此相反：
 * 待选（含选项）与时间线若会在存读之间丢失或改写，就拒绝写入而不是静默裁剪。
 * 时间线仍沿用既有“最多保留最近 2000 条”的截断策略，只校验会被保留的尾部。
 */
function preservesSubmittedEventPayload(state: WorldState, decoded: WorldState): boolean {
  if (!sameJsonValue(state.life ?? null, decoded.life ?? null)) return false;
  if (state.pending !== undefined) {
    if (!decoded.pending || !sameJsonValue(state.pending, decoded.pending)) return false;
  } else if (decoded.pending !== undefined) {
    return false;
  }
  if (!Array.isArray(state.timeline)) return false;
  return sameJsonValue(state.timeline.slice(-2000), decoded.timeline);
}

/** 仅供内部事件样例往返测试，权限不来自世界卡或存档字段，数据不落盘。 */
export class InternalEventMemoryStorage implements KeyValueStorage {
  readonly #data = new Map<string, string>();
  getItem(key: string): string | null { return this.#data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.#data.set(key, value); }
  removeItem(key: string): void { this.#data.delete(key); }
}

function storageDecoder(storage: KeyValueStorage) {
  return storage instanceof InternalEventMemoryStorage
    ? (raw: unknown) => decodeState(raw, true)
    : decodeWorldState;
}

function gameStore(storage: KeyValueStorage, key: string): VersionedStorage<WorldState> {
  return new VersionedStorage(storage, key, storageDecoder(storage), unsupportedWorldPayload);
}

export function saveGame(storage: KeyValueStorage, key: string, state: WorldState): StorageWriteResult {
  const validated = storageDecoder(storage)(state);
  if (!validated) return { ok: false, error: '状态校验失败，已阻止覆盖现有存档。' };
  if (!preservesSubmittedEventPayload(state, validated)) {
    return { ok: false, error: '状态校验失败：待选或历史记录无法无损保存，已阻止覆盖现有存档。' };
  }
  return gameStore(storage, key).save(validated);
}

export function loadGameResult(storage: KeyValueStorage, key: string): StorageReadResult<WorldState> {
  return gameStore(storage, key).load();
}

export function loadGame(storage: KeyValueStorage, key: string): WorldState | null {
  return loadGameResult(storage, key).value;
}

export function deleteGame(storage: KeyValueStorage, key: string): StorageWriteResult {
  return gameStore(storage, key).clear();
}
