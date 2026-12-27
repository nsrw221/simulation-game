import { settleLifeCommand } from '../core/life-runtime.js';
import { getBuiltinScenario } from './registry.js';
import { urbanLifeRules } from './urban-life-v1.js';
import { decodeOrganization, receiveCapital, settleThrough, type Organization } from '../core/organization.js';
import { decodeWorldState, sameJsonValue } from '../core/save.js';
import { STORAGE_ENVELOPE_VERSION, STORAGE_FORMAT, VersionedStorage, type KeyValueStorage,
  type StorageReadResult, type StorageWriteResult } from '../core/storage.js';
import { MONTHS_PER_YEAR } from '../core/time.js';
import type { WorldState } from '../core/types.js';

export const STUDIO_KEY = 'simulation-game:trial:studio:1';
export interface StudioSnapshot {
  version: 1;
  revision: number;
  world: WorldState;
  organization: Organization;
}

function monthIndex(world: WorldState) {
  return (world.year - 1) * MONTHS_PER_YEAR + (world.month ?? 1) - 1;
}

function unsupported(raw: unknown) {
  const s = raw as Partial<StudioSnapshot> | null;
  return !!s && ((s.version !== undefined && s.version !== 1)
    || (s.organization?.version !== undefined && s.organization.version !== 1)
    || (s.organization?.rules !== undefined && s.organization.rules !== 'studio-1')
    || (s.world?.version !== undefined && s.world.version !== 6)
    || (s.world?.life?.contract !== undefined && s.world.life.contract !== 2)
    || (s.world?.life?.catalog !== undefined && s.world.life.catalog !== 'urban-v2'));
}

function decode(raw: unknown): StudioSnapshot | null {
  try {
    const s = raw as StudioSnapshot;
    if (s.version !== 1 || !Number.isSafeInteger(s.revision) || s.revision < 0 || unsupported(s)) return null;
    const world = decodeWorldState(s.world);
    const organization = decodeOrganization(s.organization);
    if (!world || !world.runId || world.life?.contract !== 2 || world.scenarioId !== 'urban-life'
      || !organization || organization.settledMonth !== monthIndex(world)) return null;
    const decoded: StudioSnapshot = { version: 1, revision: s.revision, world, organization };
    return sameJsonValue(raw,decoded) ? decoded : null;
  } catch { return null; }
}

/** Internal candidate only. Commit once after the complete personal action. */
export function contribute(start: StudioSnapshot, amount: number): StudioSnapshot {
  const world = structuredClone(start.world);
  if (world.status !== 'playing' || !world.life || world.life.cash < amount) throw new Error('Cannot fund');
  const organization = receiveCapital(start.organization,world.playerId,amount);
  world.life.cash -= amount;
  return { ...start, revision: start.revision + 1, world, organization };
}

export function syncMonth(start: StudioSnapshot, world: WorldState): StudioSnapshot {
  if (start.world.runId !== world.runId) throw new Error('Wrong run');
  const {state} = settleThrough(start.organization,monthIndex(world),'background');
  return { ...start, revision: start.revision + 1, world: structuredClone(world), organization: state };
}

/** Replay from the last joint revision, including its own pending choice and RNG. */
export function choosePersonal(start: StudioSnapshot, choiceId: string): StudioSnapshot {
  const world = start.world;
  if (!world.pending?.eventId || !world.runId || world.status !== 'playing') throw new Error('Missing turn');
  const result = settleLifeCommand(world, urbanLifeRules, {
    runId: world.runId, turn: world.turn, eventId: world.pending.eventId, choiceId,
  }, getBuiltinScenario('urban-life')!);
  if (!result.ok) throw new Error(result.reason);
  urbanLifeRules.afterTurn?.(result.state);
  return syncMonth(start,result.state);
}

// At this stage only two organization transitions may cross the storage boundary.
// World actions are supplied by the rules engine, never by an external caller.
function follows(previous: StudioSnapshot, next: StudioSnapshot) {
  try {
    if (previous.world.status !== 'playing' || previous.world.turn > next.world.turn) return false;
    const first = next.organization.history[previous.organization.history.length];
    if (first?.action.kind === 'contribution') {
      return sameJsonValue(contribute(previous,first.delta),next);
    }
    // Never use a submitted world as the source of the next personal balance.
    if (next.world.turn === previous.world.turn) return sameJsonValue(previous.world,next.world)
      && sameJsonValue(syncMonth(previous,previous.world),next);
    const id = next.world.timeline.at(-1)?.eventId;
    if (!id?.startsWith('life-')) return false;
    return sameJsonValue(choosePersonal(previous,'life:' + id.slice(5)),next);
  } catch { return false; }
}

/** Single-session adapter. World and organization share one atomic primary write. */
export function studioSlot(storage: KeyValueStorage) {
  const store = new VersionedStorage(storage,STUDIO_KEY,decode,unsupported);
  function load(): StorageReadResult<StudioSnapshot> {
    for (const key of [STUDIO_KEY, store.backupKey]) {
      let text: string | null;
      try { text = storage.getItem(key); }
      catch { return { status:'corrupted',value:null,recovered:false,source:'empty',error:'读取试验槽失败' }; }
      if (!text) continue;
      try {
        const envelope = JSON.parse(text);
        if (envelope?.format === STORAGE_FORMAT && envelope.envelopeVersion !== STORAGE_ENVELOPE_VERSION) {
          return { status:'unsupported',value:null,recovered:false,source:'empty',error:'保留未知信封' };
        }
      } catch { /* VersionedStorage handles damaged primary and backup fallback. */ }
    }
    return store.load();
  }
  function save(previous: StudioSnapshot | null, candidate: StudioSnapshot): StorageWriteResult {
    const current = load();
    const next = decode(candidate);
    if (!next || (previous === null ? current.status !== 'empty' || next.revision !== 0
      : current.status !== 'ok' || !sameJsonValue(previous,current.value)
        || next.revision !== previous.revision + 1 || next.world.runId !== previous.world.runId
        || next.organization.id !== previous.organization.id
        || next.organization.settledMonth < previous.organization.settledMonth
        || !follows(previous,next))) {
      return {ok:false,error:'试验槽状态无效或已过期'};
    }
    return store.save(next);
  }
  return { load, save };
}
