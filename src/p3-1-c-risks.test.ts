import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver, parseAutoPayload, parseTurnPayload } from './core/api-driver.js';
import { applyAutoTurn, applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, ScenarioEvent, WorldSnapshot, WorldState } from './core/types.js';
import {
  compileWorldModule,
  decodeWorldSnapshot,
  importWorldJson,
} from './core/world-module.js';
import { loadCustomWorldList, saveCustomWorldList } from './core/world-store.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import { resolveScenario } from './ui/world-editor.js';
import { urbanWorld } from './scenarios/urban.js';

const SEED = 20261217;

type MemoryStorage = KeyValueStorage & { map: Map<string, string> };

function memoryStorage(): MemoryStorage {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

function resolveWithCurrentWorlds(customStorage: KeyValueStorage) {
  return (worldId: string, snapshot?: WorldSnapshot): Scenario => {
    if (snapshot?.source === 'card' && snapshot.module) return compileWorldModule(snapshot.module);
    const custom = loadCustomWorldList(customStorage).worlds.find((world) => world.id === worldId);
    if (custom) return compileWorldModule(custom);
    return cultivationScenario;
  };
}

function customCard(id: string, name: string, contentVersion: number) {
  return importWorldJson({
    ...structuredClone(urbanWorld),
    id,
    name,
    contentVersion,
  });
}

// A-04：内置修仙旧档用更新后的内置内容加载。
const OLD_BUILTIN_TITLE = '旧版内置修仙';

function builtinVariant(title: string, eventTitle: string): Scenario {
  return {
    ...cultivationScenario,
    title,
    description: `${title}的旧版描述`,
    realms: ['旧凡', '旧炼', '旧筑', '旧金', '旧婴', '旧神'],
    rankStyle: 'ancient',
    autoBreakthrough: false,
    worldRules: {
      taboo: ['旧版禁忌'],
      constraints: [
        {
          id: 'old-builtin-rule',
          description: '旧版铁律',
          forbiddenKeywords: ['旧版禁术'],
          unless: { minRealm: 2 },
          penalty: { stats: { health: -25, mindset: -8 }, addMemory: '旧版铁律反噬' },
          message: '旧版铁律反噬。',
        },
      ],
    },
    hiddenBranches: [
      {
        id: 'old-builtin-branch',
        title: '旧版隐藏分支',
        narration: '这是旧版内置内容的隐藏分支。',
        requirement: { minRealm: 1 },
        reward: { stats: { comprehension: 5 } },
      },
    ],
    eventPool: [
      {
        id: 'builtin-version-probe',
        title: eventTitle,
        narration: `${title}的版本探针事件。`,
        weight: 1,
        choices: [
          { id: 'probe-a', label: '继续', outcomeText: '继续前行。', effect: { stats: { health: -25 } } },
          { id: 'probe-b', label: '停留', outcomeText: '原地停留。', effect: {} },
        ],
      },
    ],
  };
}

test('[A-04][CONTRACT] builtin cultivation content freezes across normal save/load and keeps builtin functions', (t) => {
  const oldScenario = builtinVariant(OLD_BUILTIN_TITLE, '旧版事件');
  const storage = memoryStorage();
  const state = createGame(oldScenario, 'local', SEED);
  assert.equal(state.worldSnapshot?.source, 'builtin');
  assert.equal(state.worldSnapshot?.scenarioId, 'cultivation');
  const frozen = state.worldSnapshot?.content;
  assert.ok(frozen);
  assert.equal(frozen.title, OLD_BUILTIN_TITLE);
  assert.equal(Object.prototype.hasOwnProperty.call(frozen, 'evolveYear'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(frozen, 'createInitialState'), false);
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const loaded = loadGameResult(storage, 'save');
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.value?.worldSnapshot?.content?.title, OLD_BUILTIN_TITLE);

  const session = new GameSession({
    storage,
    saveKey: 'save',
    initialWorldId: 'cultivation',
    resolveScenario,
    createDriver: () => new LocalDriver(),
  });

  t.after(() => session.dispose());
  assert.equal(session.getState()?.runId, state.runId);
  const restored = session.getScenario();
  assert.equal(restored.id, 'cultivation');
  assert.notEqual(restored.title, cultivationScenario.title);
  assert.equal(restored.title, OLD_BUILTIN_TITLE);
  assert.equal(restored.description, oldScenario.description);
  assert.deepEqual(restored.realms, oldScenario.realms);
  assert.deepEqual(restored.eventPool, oldScenario.eventPool);
  assert.deepEqual(restored.worldRules, oldScenario.worldRules);
  assert.deepEqual(restored.hiddenBranches, oldScenario.hiddenBranches);
  assert.equal(restored.rankStyle, 'ancient');
  assert.equal(restored.autoBreakthrough, false);
  assert.equal(restored.evolveYear, cultivationScenario.evolveYear);
  assert.equal(restored.createInitialState, cultivationScenario.createInitialState);
  const probe = structuredClone(session.getState());
  assert.ok(probe);
  assert.ok(Array.isArray(restored.evolveYear?.(probe, {})));
});

test('[A-04][RISK] corrupted builtin content snapshot is rejected instead of falling back', () => {
  const state = createGame(cultivationScenario, 'local', SEED);
  assert.ok(state.worldSnapshot?.content);

  const extraField = structuredClone(state.worldSnapshot);
  (extraField.content as unknown as Record<string, unknown>).evolveYear = 'stored-code';
  assert.equal(decodeWorldSnapshot(extraField), undefined);

  const outOfRange = structuredClone(state.worldSnapshot);
  outOfRange.content!.eventPool[0].choices[0].effect.stats = { health: -26 };
  assert.equal(decodeWorldSnapshot(outOfRange), undefined);

  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const raw = storage.map.get('save');
  assert.ok(raw);
  const envelope = JSON.parse(raw) as { payload: { worldSnapshot: WorldSnapshot } };
  const savedContent = envelope.payload.worldSnapshot.content;
  assert.ok(savedContent);
  savedContent.title = 123 as unknown as string;
  storage.map.set('save', JSON.stringify(envelope));

  const loaded = loadGameResult(storage, 'save');
  assert.equal(loaded.status, 'corrupted');
  assert.equal(loaded.value, null);
  assert.match(loaded.error ?? '', /损坏/);
});

test('[A-04][COMPAT] legacy builtin marker without content still restores the current registry scenario', (t) => {
  const storage = memoryStorage();
  const state = createGame(cultivationScenario, 'local', SEED);
  const legacySnapshot: WorldSnapshot = {
    schemaVersion: 2,
    contentVersion: 1,
    source: 'builtin',
    scenarioId: 'cultivation',
  };
  assert.equal(saveGame(storage, 'save', { ...state, worldSnapshot: legacySnapshot }).ok, true);
  assert.equal(decodeWorldSnapshot(legacySnapshot)?.content, undefined);

  const session = new GameSession({
    storage,
    saveKey: 'save',
    initialWorldId: 'cultivation',
    resolveScenario,
    createDriver: () => new LocalDriver(),
  });

  t.after(() => session.dispose());
  assert.equal(session.getSnapshot().loadStatus, 'ok');
  const restored = session.getScenario();
  assert.equal(restored.title, cultivationScenario.title);
  assert.equal(restored.eventPool[0]?.title, cultivationScenario.eventPool[0]?.title);
  assert.equal(restored.evolveYear, cultivationScenario.evolveYear);
  assert.equal(session.getState()?.worldSnapshot?.source, 'builtin');
});

// A-05：损坏卡快照与旧档缺失分开验证。
test('[A-05][CONTRACT] old save without snapshot still loads compatibly and fills a snapshot from the current card', () => {
  const card = customCard('p3-1-c-old-save-world', '旧档缺失快照世界', 3);
  const customStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  assert.equal(saveCustomWorldList(customStorage, [card]).ok, true);

  const oldScenario = compileWorldModule(card);
  const state = createGame(oldScenario, 'local', SEED);
  delete state.worldSnapshot;
  assert.equal(saveGame(sessionStorage, 'save', state).ok, true);
  const loaded = loadGameResult(sessionStorage, 'save');
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.error, undefined);
  assert.equal(loaded.value?.worldSnapshot, undefined);

  const session = new GameSession({
    storage: sessionStorage,
    saveKey: 'save',
    initialWorldId: card.id,
    resolveScenario: resolveWithCurrentWorlds(customStorage),
    createDriver: () => new LocalDriver(),
  });
  const snapshot = session.getSnapshot();
  assert.equal(snapshot.loadStatus, 'ok');
  assert.doesNotMatch(snapshot.warning, /损坏/);
  assert.equal(snapshot.scenario.id, card.id);
  assert.equal(snapshot.scenario.title, card.name);
  const filled = session.getState()?.worldSnapshot;
  assert.equal(filled?.source, 'card');
  assert.equal(filled?.module?.id, card.id);
  assert.equal(filled?.contentVersion, card.contentVersion);
  session.dispose();
});

test('[A-05][RISK] corrupted card snapshot must be surfaced instead of silently treated as a missing old save', async (t) => {
  const card = customCard('p3-1-c-corrupt-snapshot-world', '损坏快照世界', 2);
  const customStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  assert.equal(saveCustomWorldList(customStorage, [card]).ok, true);

  const scenario = compileWorldModule(card);
  const state = createGame(scenario, 'local', SEED);
  assert.equal(saveGame(sessionStorage, 'save', state).ok, true);

  const raw = sessionStorage.map.get('save');
  assert.ok(raw);
  const envelope = JSON.parse(raw) as { payload: { worldSnapshot?: WorldSnapshot } };
  const storedSnapshot = envelope.payload.worldSnapshot;
  assert.ok(storedSnapshot?.module, '前置条件：存档中应包含卡快照');
  storedSnapshot.schemaVersion = 999;
  assert.equal(decodeWorldSnapshot(storedSnapshot), undefined);
  const corruptedRaw = JSON.stringify(envelope);
  sessionStorage.map.set('save', corruptedRaw);

  const session = new GameSession({
    storage: sessionStorage,
    saveKey: 'save',
    initialWorldId: card.id,
    resolveScenario: resolveWithCurrentWorlds(customStorage),
    createDriver: () => new LocalDriver(),
  });

  t.after(() => session.dispose());
  const snapshot = session.getSnapshot();
  assert.equal(snapshot.loadStatus, 'corrupted');
  assert.equal(snapshot.state, null);
  assert.equal(session.getState(), null);
  assert.match(snapshot.warning, /损坏/);
  assert.match(snapshot.warning, /没有可用备份/);
  assert.equal(sessionStorage.map.has('save:backup'), false);
  assert.equal(sessionStorage.map.get('save'), corruptedRaw);

  const started = await session.start('local');
  assert.equal(started.ok, false);
  assert.match(started.error ?? '', /损坏/);
  assert.equal(sessionStorage.map.get('save'), corruptedRaw, '损坏状态不能覆盖原档');
});

test('[A-05][RISK] null or mismatched scenarioId snapshot is rejected instead of degrading to a missing snapshot', () => {
  const card = customCard('p3-1-c-invalid-snapshot-world', '非法快照世界', 2);
  const storage = memoryStorage();
  const state = createGame(compileWorldModule(card), 'local', SEED);
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const originalRaw = storage.map.get('save');
  assert.ok(originalRaw);
  assert.equal(storage.map.has('save:backup'), false);

  const mutations: Array<{ name: string; mutate: (payload: Record<string, unknown>) => void }> = [
    { name: 'null', mutate: (payload) => { payload.worldSnapshot = null; } },
    { name: 'mismatched scenarioId', mutate: (payload) => { payload.scenarioId = 'p3-1-c-other-world'; } },
  ];
  for (const { name, mutate } of mutations) {
    const envelope = JSON.parse(originalRaw) as { payload: Record<string, unknown> };
    mutate(envelope.payload);
    storage.map.set('save', JSON.stringify(envelope));
    const loaded = loadGameResult(storage, 'save');
    assert.equal(loaded.status, 'corrupted', `${name} 快照不能静默回退`);
    assert.equal(loaded.value, null, `${name} 快照不能产生可用状态`);
    assert.match(loaded.error ?? '', /损坏/);
  }
});

test('[A-05][CONTRACT] invalid snapshot state cannot overwrite the existing save', () => {
  const card = customCard('p3-1-c-save-guard-world', '写入保护世界', 2);
  const storage = memoryStorage();
  const state = createGame(compileWorldModule(card), 'local', SEED);
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const originalRaw = storage.map.get('save');
  assert.ok(originalRaw);
  assert.ok(state.worldSnapshot);

  const invalidStates: WorldState[] = [
    { ...state, worldSnapshot: null as unknown as WorldSnapshot },
    { ...state, worldSnapshot: { ...state.worldSnapshot, scenarioId: 'p3-1-c-mismatch' } },
  ];
  for (const invalid of invalidStates) {
    const saved = saveGame(storage, 'save', invalid);
    assert.equal(saved.ok, false);
    assert.match(saved.error ?? '', /校验失败|阻止覆盖/);
    assert.equal(storage.map.get('save'), originalRaw);
    assert.equal(storage.map.has('save:backup'), false);
  }
});

test('[A-05][CONTRACT] corrupted primary save recovers from a valid backup and reports the recovery', (t) => {
  const card = customCard('p3-1-c-backup-world', '备份恢复世界', 2);
  const customStorage = memoryStorage();
  const storage = memoryStorage();
  assert.equal(saveCustomWorldList(customStorage, [card]).ok, true);

  const scenario = compileWorldModule(card);
  const stateA = createGame(scenario, 'local', SEED);
  const stateB = createGame(scenario, 'local', SEED + 1);
  assert.equal(saveGame(storage, 'save', stateA).ok, true);
  assert.equal(saveGame(storage, 'save', stateB).ok, true);

  const backupRaw = storage.map.get('save:backup');
  assert.ok(backupRaw);
  const backupEnvelope = JSON.parse(backupRaw) as { payload: { seed: number } };
  assert.equal(backupEnvelope.payload.seed, stateA.seed);

  const envelope = JSON.parse(storage.map.get('save')!) as { payload: { worldSnapshot: WorldSnapshot } };
  envelope.payload.worldSnapshot.schemaVersion = 999;
  const corruptedRaw = JSON.stringify(envelope);
  storage.map.set('save', corruptedRaw);

  const loaded = loadGameResult(storage, 'save');
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.source, 'backup');
  assert.equal(loaded.recovered, true);
  assert.match(loaded.error ?? '', /备份/);
  assert.equal(loaded.value?.seed, stateA.seed);
  assert.equal(loaded.value?.worldSnapshot?.source, 'card');
  assert.equal(storage.map.get('save'), corruptedRaw, '读取恢复不应覆盖损坏主档');

  const session = new GameSession({
    storage,
    saveKey: 'save',
    initialWorldId: card.id,
    resolveScenario: resolveWithCurrentWorlds(customStorage),
    createDriver: () => new LocalDriver(),
  });
  t.after(() => session.dispose());
  const snapshot = session.getSnapshot();
  assert.equal(snapshot.loadStatus, 'ok');
  assert.match(snapshot.warning, /备份/);
  assert.equal(snapshot.scenario.id, card.id);
  assert.equal(session.getState()?.seed, stateA.seed);
});

// A-06：本地与模拟 ApiDriver 对同一受限事件的对照（手动与看海）。
const RESTRICTED_FLAG = 'secret-invite';

const restrictedEvent: ScenarioEvent = {
  id: 'restricted-heritage',
  title: '秘境传承',
  narration: '只有满足条件的人才能踏入这处秘境。',
  weight: 1,
  minRealm: 2,
  requiredFlag: RESTRICTED_FLAG,
  choices: [
    { id: 'enter', label: '踏入秘境', outcomeText: '你取得秘境传承。', effect: { stats: { comprehension: 5 } } },
    { id: 'leave', label: '转身离开', outcomeText: '你暂不涉足。', effect: {} },
  ],
};

const restrictedScenario: Scenario = {
  ...cultivationScenario,
  title: 'A-06 事件门槛对照',
  eventPool: [restrictedEvent],
  worldRules: undefined,
  hiddenBranches: undefined,
  evolveYear: undefined,
  autoBreakthrough: false,
};

function restrictedTurnContent(): string {
  return JSON.stringify({
    title: restrictedEvent.title,
    narration: restrictedEvent.narration,
    choices: restrictedEvent.choices.map((choice) => ({
      label: choice.label,
      outcomeText: choice.outcomeText,
      effect: choice.effect,
    })),
  });
}

function restrictedAutoContent(): string {
  const outcome = restrictedEvent.choices[0];
  return JSON.stringify({
    title: restrictedEvent.title,
    narration: restrictedEvent.narration,
    outcome: outcome.outcomeText,
    effect: outcome.effect,
  });
}

function makeRestrictedApiDriver(kind: 'turn' | 'auto', calls: string[], override?: string): ApiDriver {
  const mockFetch: typeof fetch = async () => {
    calls.push(kind);
    const content = override ?? (kind === 'auto' ? restrictedAutoContent() : restrictedTurnContent());
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return new ApiDriver({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: mockFetch,
  });
}

test('[A-06][CONTRACT] local manual and auto turns exclude the restricted event before its conditions are met', async () => {
  const state = createGame(restrictedScenario, 'local', SEED);
  const player = state.characters[state.playerId];
  assert.equal(player.realmIndex, 0);
  assert.equal(state.flags.includes(RESTRICTED_FLAG), false);

  const driver = new LocalDriver();
  const manual = await driver.presentTurn(state, restrictedScenario);
  assert.notEqual(manual.presentation.eventId, restrictedEvent.id);
  assert.notEqual(manual.presentation.title, restrictedEvent.title);

  const auto = await driver.presentAutoTurn({ ...state, autoPlay: true }, restrictedScenario);
  assert.notEqual(auto.result.eventId, restrictedEvent.id);
  assert.notEqual(auto.result.title, restrictedEvent.title);
});

test('[A-06][CONTRACT] mocked API manual turn rejects the event local gating excludes', async () => {
  const fixture = parseTurnPayload(restrictedTurnContent());
  assert.equal(fixture.title, restrictedEvent.title);

  const localState = createGame(restrictedScenario, 'local', SEED);
  const local = await new LocalDriver().presentTurn(localState, restrictedScenario);
  assert.notEqual(local.presentation.title, restrictedEvent.title);

  const state = createGame(restrictedScenario, 'api', SEED);
  const calls: string[] = [];
  const driver = makeRestrictedApiDriver('turn', calls);
  const { presentation, nextRngState } = await driver.presentTurn(state, restrictedScenario);
  assert.deepEqual(calls, ['turn']);
  assert.equal(presentation.source, 'local');
  assert.notEqual(presentation.title, restrictedEvent.title);
  assert.match(driver.getLastNotice(), /事件未满足本地触发条件/);
  assert.doesNotMatch(presentation.narration, /AI 服务暂不可用/);
  assert.equal(nextRngState, local.nextRngState);
});

test('[A-06][CONTRACT] mocked API auto turn rejects the event local gating excludes', async () => {
  const fixture = parseAutoPayload(restrictedAutoContent());
  assert.equal(fixture.title, restrictedEvent.title);

  const localState = createGame(restrictedScenario, 'local', SEED);
  const local = await new LocalDriver().presentAutoTurn({ ...localState, autoPlay: true }, restrictedScenario);
  assert.notEqual(local.result.title, restrictedEvent.title);

  const state = createGame(restrictedScenario, 'api', SEED);
  const calls: string[] = [];
  const driver = makeRestrictedApiDriver('auto', calls);
  const { result, nextRngState } = await driver.presentAutoTurn({ ...state, autoPlay: true }, restrictedScenario);
  assert.deepEqual(calls, ['auto']);
  assert.notEqual(result.title, restrictedEvent.title);
  assert.notEqual(result.outcome, restrictedEvent.choices[0].outcomeText);
  assert.match(driver.getLastNotice(), /事件未满足本地触发条件/);
  assert.doesNotMatch(result.narration, /AI 服务暂不可用/);
  assert.equal(nextRngState, local.nextRngState);
});


test('[A-06][CONTRACT] mocked API manual turn allows a matching event when its conditions are met', async () => {
  const state = createGame(restrictedScenario, 'api', SEED);
  state.characters[state.playerId].realmIndex = 2;
  state.flags.push(RESTRICTED_FLAG);
  const calls: string[] = [];

  const { presentation, nextRngState } = await makeRestrictedApiDriver('turn', calls).presentTurn(state, restrictedScenario);
  assert.deepEqual(calls, ['turn']);
  assert.equal(presentation.source, 'api');
  assert.equal(presentation.eventId, restrictedEvent.id);
  assert.equal(presentation.title, restrictedEvent.title);
  assert.deepEqual(presentation.choices.map(choice => choice.id), ['enter', 'leave']);
  assert.ok(presentation.choices.every(choice => choice.eventId === restrictedEvent.id));
  assert.equal(nextRngState, state.rngState);
  state.pending = presentation;
  const next = applyChoice(state, presentation.choices[0], nextRngState, restrictedScenario);
  assert.equal(next.characters[next.playerId].stats.comprehension, 55);
  assert.equal(next.timeline.at(-1)?.eventId, restrictedEvent.id);
});

test('[A-06][CONTRACT] mocked API auto turn allows a matching event when its conditions are met', async () => {
  const state = createGame(restrictedScenario, 'api', SEED);
  state.characters[state.playerId].realmIndex = 2;
  state.flags.push(RESTRICTED_FLAG);
  state.autoPlay = true;
  const calls: string[] = [];

  const { result, nextRngState } = await makeRestrictedApiDriver('auto', calls).presentAutoTurn(state, restrictedScenario);
  assert.deepEqual(calls, ['auto']);
  assert.equal(result.eventId, restrictedEvent.id);
  assert.equal(result.title, restrictedEvent.title);
  assert.equal(result.label, restrictedEvent.choices[0].label);
  assert.equal(result.outcome, restrictedEvent.choices[0].outcomeText);
  assert.equal(nextRngState, state.rngState);
  const next = applyAutoTurn(state, result, nextRngState, restrictedScenario);
  assert.equal(next.characters[next.playerId].stats.comprehension, 55);
  assert.equal(next.timeline.at(-1)?.eventId, restrictedEvent.id);
});

test('[A-06][CONTRACT] original API scenes are not rejected by title alone', async () => {
  const state = createGame(restrictedScenario, 'api', SEED);
  const manualContent = JSON.parse(restrictedTurnContent()) as { narration: string };
  manualContent.narration = '你在山道边发现一块普通石碑，这与受限的秘境事件无关。';
  const autoContent = JSON.parse(restrictedAutoContent()) as { narration: string; outcome: string; effect: object };
  autoContent.narration = manualContent.narration;
  autoContent.outcome = '你记下碑文，继续赶路。';
  autoContent.effect = {};
  const calls: string[] = [];

  const manual = await makeRestrictedApiDriver('turn', calls, JSON.stringify(manualContent))
    .presentTurn(state, restrictedScenario);
  const auto = await makeRestrictedApiDriver('auto', calls, JSON.stringify(autoContent))
    .presentAutoTurn({ ...state, autoPlay: true }, restrictedScenario);

  assert.deepEqual(calls, ['turn', 'auto']);
  assert.equal(manual.presentation.source, 'api');
  assert.equal(manual.presentation.title, restrictedEvent.title);
  assert.equal(manual.presentation.eventId, undefined);
  assert.equal(auto.result.title, restrictedEvent.title);
  assert.equal(auto.result.eventId, undefined);
  assert.equal(auto.result.outcome, autoContent.outcome);
  assert.doesNotMatch(auto.result.narration, /事件未满足本地触发条件/);
});

test('[A-06][CONTRACT] original API scenes cannot write local story flags or stage', async () => {
  const state = createGame(restrictedScenario, 'api', SEED);
  const manualContent = JSON.parse(restrictedTurnContent()) as {
    narration: string;
    choices: Array<{ effect: object }>;
  };
  manualContent.narration = '你在山道边听见一段与秘境无关的传闻。';
  manualContent.choices = manualContent.choices.map((choice) => ({
    ...choice,
    effect: { setFlag: RESTRICTED_FLAG },
  }));
  const autoContent = JSON.parse(restrictedAutoContent()) as {
    narration: string;
    outcome: string;
    effect: object;
  };
  autoContent.narration = '你在山道边听见一段与秘境无关的传闻。';
  autoContent.outcome = '你继续赶路。';
  autoContent.effect = { setStage: 2 };
  const calls: string[] = [];

  const manualDriver = makeRestrictedApiDriver('turn', calls, JSON.stringify(manualContent));
  const manual = await manualDriver.presentTurn(state, restrictedScenario);
  const autoDriver = makeRestrictedApiDriver('auto', calls, JSON.stringify(autoContent));
  const auto = await autoDriver.presentAutoTurn({ ...state, autoPlay: true }, restrictedScenario);

  assert.equal(manual.presentation.source, 'local');
  assert.match(manualDriver.getLastNotice(), /试图改写本地剧情状态/);
  assert.match(autoDriver.getLastNotice(), /试图改写本地剧情状态/);
  assert.doesNotMatch(manual.presentation.narration, /AI 服务暂不可用/);
  assert.doesNotMatch(auto.result.narration, /AI 服务暂不可用/);
  assert.notEqual(auto.result.title, restrictedEvent.title);
  assert.equal(state.flags.includes(RESTRICTED_FLAG), false);
  assert.equal(state.characters[state.playerId].realmIndex, 0);
});
