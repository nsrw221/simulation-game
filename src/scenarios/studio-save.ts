import { createGame } from '../core/engine.js';
import { advanceBusiness, BUSINESS_RULES, enterBusiness, performBusiness, type StudioAction } from './studio-business.js';
import { sealOrganizationArchive, type OrganizationArchive } from '../core/organization-archive.js';
import { claimStudioReward, createStudioRewardLedger, markStudioRewardReady,
  prepareStudioReward, type StudioRewardLedger } from './studio-reward.js';
import { forcedRestPresentation, isLifeChoiceId, settleLifeCommand, withLifeOffers } from '../core/life-runtime.js';
import { LocalDriver } from '../core/local-driver.js';
import { GameSession } from '../core/session.js';
import { compileWorldModule, restoreBuiltinScenario } from '../core/world-module.js';
import { getBuiltinScenario, withBuiltinScenarioExtensions } from './registry.js';
import { urbanLifeRules, urbanLifePriority } from './urban-life-v1.js';
import { decodeOrganization, receiveCapital, type Organization } from '../core/organization.js';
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
  archive?: OrganizationArchive;
  rewards?: StudioRewardLedger;
}

function monthIndex(world: WorldState) {
  return (world.year - 1) * MONTHS_PER_YEAR + (world.month ?? 1) - 1;
}

function unsupported(raw: unknown) {
  const s = raw as Partial<StudioSnapshot> | null;
  return !!s && ((s.version !== undefined && s.version !== 1)
    || (s.archive?.version !== undefined && s.archive.version !== 1)
    || (s.archive?.organization?.version !== undefined && s.archive.organization.version !== 1)
    || (s.archive?.organization?.rules !== undefined && !['studio-1',BUSINESS_RULES].includes(s.archive.organization.rules))
    || (s.rewards?.version !== undefined && s.rewards.version !== 2)
    || (s.organization?.version !== undefined && s.organization.version !== 1)
    || (s.organization?.rules !== undefined && !['studio-1',BUSINESS_RULES].includes(s.organization.rules))
    || (s.world?.version !== undefined && s.world.version !== 6)
    || (s.world?.life?.contract !== undefined && s.world.life.contract !== 2)
    || (s.world?.life?.catalog !== undefined && s.world.life.catalog !== 'urban-v2'));
}

// Ready becomes visible only after the entire ending commits. Rebuild the
// single-run ledger from rules on read, trusting only the player's selection.
function finalize(snapshot: StudioSnapshot, selected?: string[]): StudioSnapshot {
  const {world,organization} = snapshot;
  if (world.status !== 'ended') return snapshot;
  const runId = world.runId!;
  const archive = sealOrganizationArchive(organization,runId,monthIndex(world));
  const prepared = prepareStudioReward(createStudioRewardLedger(),world);
  const ready = markStudioRewardReady(prepared.ledger,runId).ledger;
  const rewards = selected ? claimStudioReward(ready,runId,selected).ledger : ready;
  return {...snapshot,archive,rewards};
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
    // Earlier trial endings have neither field. Upgrade in memory only.
    if (sameJsonValue(raw,decoded)) return finalize(decoded);
    const selected = s.rewards?.claimedRunIds?.includes(world.runId)
      ? s.rewards.talents.map(item => item.defId) : undefined;
    const complete = finalize(decoded,selected);
    return sameJsonValue(raw,complete) ? complete : null;
  } catch { return null; }
}

/** Internal candidate only. Commit once after the complete personal action. */
export function contribute(start: StudioSnapshot, amount: number): StudioSnapshot {
  const world = structuredClone(start.world);
  if (world.status !== 'playing' || !world.life || world.life.cash < amount) throw new Error('Cannot fund');
  const organization = receiveCapital(start.organization,world.playerId,amount);
  world.life.cash -= amount;
  if (world.pending && !forcedRestPresentation(world)) {
    const pending = world.pending;
    const choices = pending.choices.filter(choice => !isLifeChoiceId(choice.id));
    world.pending = withLifeOffers({ ...pending, choices }, world, urbanLifeRules, urbanLifePriority);
  }
  return { ...start, revision: start.revision + 1, world, organization };
}

export function syncMonth(start: StudioSnapshot, world: WorldState): StudioSnapshot {
  if (start.world.runId !== world.runId) throw new Error('Wrong run');
  const state = advanceBusiness(start.organization,monthIndex(world));
  return finalize({ ...start, revision: start.revision + 1, world: structuredClone(world), organization: state });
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

type StudioCommand =
  | { kind: 'resume' | 'step' }
  | { kind: 'choose'; id: string }
  | { kind: 'action'; text: string }
  | { kind: 'auto'; enabled: boolean };

// The existing session saves both settlement and presentation. Stage those writes
// privately until we can commit the final world and its organization together.
function stageSession(world: WorldState) {
  const staging = new Map([['world', JSON.stringify(world)]]);
  return new GameSession({
    storage: {
      getItem: key => staging.get(key) ?? null,
      setItem: (key, value) => { staging.set(key, value); },
      removeItem: key => { staging.delete(key); },
    },
    saveKey: 'world', initialWorldId: 'urban-life',
    resolveScenario(id, snapshot) {
      if (id !== 'urban-life' || !snapshot) throw new Error('缺少都市快照');
      if (snapshot.source === 'card' && !snapshot.module) throw new Error('缺少都市模块');
      const base = snapshot.source === 'card' ? compileWorldModule(snapshot.module!)
        : restoreBuiltinScenario(getBuiltinScenario(id)!, snapshot);
      return withBuiltinScenarioExtensions(base);
    },
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  });
}

async function dispatch(session: GameSession, command: StudioCommand) {
  const world = session.getState();
  if (!world || world.status !== 'playing' || world.mode !== 'local') throw new Error('试验仅支持进行中的本地局');
  switch (command.kind) {
    case 'resume': return session.resume();
    case 'auto': return session.setAutoPlay(command.enabled);
    case 'step':
      if (world.paused) throw new Error('看海已暂停');
      return session.stepAuto();
    case 'choose':
      if (world.autoPlay) throw new Error('请先切回手动');
      return session.choose(command.id);
    case 'action': return session.submitAction(command.text);
    default: throw new Error('试验指令无效');
  }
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
    if (!next || (previous === null ? next.organization.rules === BUSINESS_RULES || current.status !== 'empty' || next.world.status !== 'playing' || next.revision !== 0
      : current.status !== 'ok' || !sameJsonValue(previous,current.value)
        || next.revision !== previous.revision + 1 || next.world.runId !== previous.world.runId
        || next.organization.id !== previous.organization.id
        || next.organization.settledMonth < previous.organization.settledMonth
        || !follows(previous,next))) {
      return {ok:false,error:'试验槽状态无效或已过期'};
    }
    return store.save(next);
  }
  async function execute(expected: StudioSnapshot, command: StudioCommand): Promise<StorageWriteResult> {
    const current = load();
    const start = current.value;
    if (!start || !sameJsonValue(start,expected)) return {ok:false,error:'试验槽已变化，请重新读取'};
    let session: GameSession | undefined;
    try {
      session = stageSession(start.world);
      const result = await dispatch(session,command);
      if (!result.ok) return {ok:false,error:result.error ?? '行动失败'};
      const world = session.getState();
      if (!world || !sameJsonValue(load().value,start)) return {ok:false,error:'行动已过期'};
      if (sameJsonValue(world,start.world)) return {ok:true};
      const candidate = syncMonth(start,world);
      // The save codec represents an unpaused session by an absent flag.
      if (candidate.world.paused === false) delete candidate.world.paused;
      const next = decode(candidate);
      if (!next) return {ok:false,error:'无法无损保存试验回合'};
      return store.save(next);
    } catch (error) {
      return {ok:false,error:error instanceof Error ? error.message : '无法提交试验回合'};
    } finally {
      session?.dispose();
    }
  }
  function claim(expected: StudioSnapshot, ids: string[]): StorageWriteResult {
    const current = load().value;
    if (!current?.rewards || !sameJsonValue(current,expected)) return {ok:false,error:'试验奖励已过期'};
    try {
      const result = claimStudioReward(current.rewards,current.world.runId!,ids);
      if (result.claimed) {
        const next = decode({...current,revision:current.revision+1,rewards:result.ledger});
        if (next) return store.save(next);
      }
    } catch { /* Invalid selection leaves both copies untouched. */ }
    return {ok:false,error:'试验奖励不可领取'};
  }
  function open(source: WorldState, direct: boolean): StorageWriteResult {
    try {
      if (load().status !== 'empty') throw Error('试验槽已占用');
      const clean = decodeWorldState(source);
      if (!clean || !sameJsonValue(clean,source)) throw Error('来源局无效');
      const {world,organization} = enterBusiness(clean,direct);
      const next = decode(finalize({version:1,revision:0,world,
        organization:advanceBusiness(organization,monthIndex(world))}));
      if (!next) throw Error('无法保存创办结果');
      return store.save(next);
    } catch (error) { return {ok:false,error:error instanceof Error ? error.message : '创办失败'}; }
  }
  function direct(seed: number): StorageWriteResult {
    if (!Number.isSafeInteger(seed)) return {ok:false,error:'种子无效'};
    return open(createGame(getBuiltinScenario('urban-life')!,'local',seed,{phase1Rules:true}),true);
  }
  function manage(expected: StudioSnapshot, action: StudioAction): StorageWriteResult {
    try {
      const start = load().value;
      if (!start || !sameJsonValue(start,expected)) throw Error('经营回合已过期');
      const {world,organization} = performBusiness(start.world,start.organization,action);
      const next = decode(finalize({...start,revision:start.revision+1,world,
        organization:advanceBusiness(organization,monthIndex(world),action==='hire')}));
      if (!next) throw Error('无法保存经营结果');
      return store.save(next);
    } catch (error) { return {ok:false,error:error instanceof Error ? error.message : '经营失败'}; }
  }
  return { load, save, execute, claim, direct, found:(world: WorldState)=>open(world,false), manage };
}
