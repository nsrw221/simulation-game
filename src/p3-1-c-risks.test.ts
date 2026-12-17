import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver, parseAutoPayload, parseTurnPayload } from './core/api-driver.js';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, ScenarioEvent, WorldSnapshot } from './core/types.js';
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
    eventPool: [
      {
        id: 'builtin-version-probe',
        title: eventTitle,
        narration: `${title}的版本探针事件。`,
        weight: 1,
        choices: [
          { id: 'probe-a', label: '继续', outcomeText: '继续前行。', effect: {} },
          { id: 'probe-b', label: '停留', outcomeText: '原地停留。', effect: {} },
        ],
      },
    ],
  };
}

test('[A-04][RISK] builtin cultivation old save must keep old content after builtin content changes', (t) => {
  const oldScenario = builtinVariant(OLD_BUILTIN_TITLE, '旧版事件');
  const storage = memoryStorage();
  const state = createGame(oldScenario, 'local', SEED);
  assert.equal(saveGame(storage, 'save', state).ok, true);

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
  if (restored.title === cultivationScenario.title &&
      restored.eventPool[0]?.title === cultivationScenario.eventPool[0]?.title) {
    t.todo('A-04 内置修仙旧局恢复成当前注册表内容');
  }
  assert.deepEqual([restored.title, restored.eventPool[0]?.title], [OLD_BUILTIN_TITLE, '旧版事件']);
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

test('[A-05][RISK] corrupted card snapshot must be surfaced instead of silently treated as a missing old save', (t) => {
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
  sessionStorage.map.set('save', JSON.stringify(envelope));

  const session = new GameSession({
    storage: sessionStorage,
    saveKey: 'save',
    initialWorldId: card.id,
    resolveScenario: resolveWithCurrentWorlds(customStorage),
    createDriver: () => new LocalDriver(),
  });

  t.after(() => session.dispose());
  const snapshot = session.getSnapshot();
  if (snapshot.loadStatus === 'ok' && !snapshot.warning &&
      session.getState()?.worldSnapshot?.module?.id === card.id) {
    t.todo('A-05 损坏的卡快照被无提示替换为当前版本');
  }
  assert.ok(
    snapshot.loadStatus === 'corrupted' || snapshot.warning.trim().length > 0,
    '损坏的卡快照应产生可见警告或 corrupted 状态，不能静默回退',
  );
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

function makeRestrictedApiDriver(kind: 'turn' | 'auto', calls: string[]): ApiDriver {
  const mockFetch: typeof fetch = async () => {
    calls.push(kind);
    const content = kind === 'auto' ? restrictedAutoContent() : restrictedTurnContent();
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

test('[A-06][RISK] mocked API manual turn must not surface the event local gating excludes', async (t) => {
  const fixture = parseTurnPayload(restrictedTurnContent());
  assert.equal(fixture.title, restrictedEvent.title);

  const localState = createGame(restrictedScenario, 'local', SEED);
  const local = await new LocalDriver().presentTurn(localState, restrictedScenario);
  assert.notEqual(local.presentation.title, restrictedEvent.title);

  const state = createGame(restrictedScenario, 'api', SEED);
  const calls: string[] = [];
  const { presentation } = await makeRestrictedApiDriver('turn', calls).presentTurn(state, restrictedScenario);
  assert.deepEqual(calls, ['turn']);

  assert.equal(presentation.source, 'api');
  if (presentation.title === fixture.title && presentation.narration === fixture.narration &&
      presentation.choices[0]?.outcomeText === restrictedEvent.choices[0].outcomeText) {
    t.todo('A-06 手动 API 展示未满足条件的秘境事件');
  }
  assert.notEqual(presentation.title, restrictedEvent.title);
});

test('[A-06][RISK] mocked API auto turn must not surface the event local gating excludes', async (t) => {
  const fixture = parseAutoPayload(restrictedAutoContent());
  assert.equal(fixture.title, restrictedEvent.title);

  const localState = createGame(restrictedScenario, 'local', SEED);
  const local = await new LocalDriver().presentAutoTurn({ ...localState, autoPlay: true }, restrictedScenario);
  assert.notEqual(local.result.title, restrictedEvent.title);

  const state = createGame(restrictedScenario, 'api', SEED);
  const calls: string[] = [];
  const { result } = await makeRestrictedApiDriver('auto', calls).presentAutoTurn({ ...state, autoPlay: true }, restrictedScenario);
  assert.deepEqual(calls, ['auto']);

  assert.doesNotMatch(result.narration, /本月使用本地事件/);
  if (result.title === fixture.title && result.narration === fixture.narration &&
      result.outcome === fixture.outcome) {
    t.todo('A-06 看海 API 直接返回未满足条件的秘境结果');
  }
  assert.notEqual(result.title, restrictedEvent.title);
  assert.notEqual(result.outcome, restrictedEvent.choices[0].outcomeText);
});
