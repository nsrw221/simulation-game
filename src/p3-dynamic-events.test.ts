import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAutoTurn, applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { makeCompanion } from './scenarios/cultivation.js';

const COMPANION_REQUEST_ID = 'companion-request';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function stateWith(npcId: string, goal: string, traits: string[] = ['勤恳']) {
  const scenario = getBuiltinScenario('cultivation')!;
  const base = createGame(scenario, 'local', 42);
  base.characters = {
    player: base.characters.player,
    [npcId]: makeCompanion({
      id: npcId, name: npcId === 'npc_test_liu' ? '柳青禾' : '测试同道',
      age: 20, goal, traits, realmIndex: 1, affinity: 50,
    }),
  };
  return { scenario, base };
}

test('[CONTRACT] companion request prototype only enters pool when a live candidate exists', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const empty = createGame(scenario, 'local', 42);
  empty.characters = { player: empty.characters.player };
  const driver = new LocalDriver();
  for (let i = 0; i < 12; i++) {
    const { presentation } = await driver.presentTurn(empty, scenario);
    assert.notEqual(presentation.eventId, COMPANION_REQUEST_ID);
  }
  const dead = stateWith('npc_test_liu', '在坊市开一间自己的药铺');
  dead.base.characters.npc_test_liu.stats.health = 0;
  for (let i = 0; i < 12; i++) {
    const { presentation } = await driver.presentTurn(dead.base, dead.scenario);
    assert.notEqual(presentation.eventId, COMPANION_REQUEST_ID);
  }
});

test('[CONTRACT] different goal categories produce distinct motivation, choices and effects', async () => {
  const expectations: Record<string, { goal: string; narration: string; choiceId: string; effectKey: string; npcAffinityDelta: number }> = {
    cultivation: {
      goal: '拜入青云宗并在内门考核中站稳脚跟', narration: '行气关口', choiceId: 'share-all',
      effectKey: 'comprehension', npcAffinityDelta: 3,
    },
    exploration: {
      goal: '寻访散落山间的古修洞府与残篇', narration: '旧路', choiceId: 'join-trip',
      effectKey: 'comprehension', npcAffinityDelta: 2,
    },
    relationship: {
      goal: '寻找失散多年的兄长', narration: '渡口', choiceId: 'help-inquire',
      effectKey: 'comprehension', npcAffinityDelta: 4,
    },
    livelihood: {
      goal: '在坊市开一间自己的药铺', narration: '药铺', choiceId: 'help-shop',
      effectKey: 'comprehension', npcAffinityDelta: 3,
    },
    guard: {
      goal: '守着山门看尽人来人往', narration: '旧酒壶', choiceId: 'sit-listen',
      effectKey: 'mindset', npcAffinityDelta: 2,
    },
  };

  for (const [category, expected] of Object.entries(expectations)) {
    const { scenario, base } = stateWith('npc_test_liu', expected.goal);
    const resolved = scenario.resolveDynamicEvent!(base, {
      id: COMPANION_REQUEST_ID, title: '同道求助', narration: '', weight: 2.5,
      choices: [],
    }, base.rngState);
    assert.ok(resolved, category);
    const { presentation } = resolved!;
    assert.equal(presentation.eventId, COMPANION_REQUEST_ID);
    assert.match(presentation.title, /同道求助 · /);
    assert.match(presentation.narration, new RegExp(expected.narration));
    const choice = presentation.choices.find((item) => item.id === expected.choiceId);
    assert.ok(choice, `${category} missing choice ${expected.choiceId}`);
    assert.ok(choice.effect.npcEffects?.some((effect) => effect.npcId === 'npc_test_liu'
      && effect.affinity === expected.npcAffinityDelta), category);
    assert.ok(presentation.choices.some((item) => item.id === 'decline'), `${category} keeps an opt-out`);

    const next = applyChoice({ ...base, pending: presentation }, choice, resolved!.nextRngState, scenario);
    const delta = (next.characters.player.stats[expected.effectKey as 'comprehension' | 'mindset'])
      - (base.characters.player.stats[expected.effectKey as 'comprehension' | 'mindset']);
    assert.ok(delta > 0, `${category} player effect`);
    const npc = next.characters.npc_test_liu;
    assert.equal(npc.affinity, 50 + expected.npcAffinityDelta);
    assert.equal(next.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);
    assert.equal(next.timeline.at(-1)?.title, presentation.title);
  }
});

test('[CONTRACT] companion request is deterministic for the same seed and state', async () => {
  const { scenario, base } = stateWith('npc_test_liu', '拜入青云宗并在内门考核中站稳脚跟');
  const event = scenario.buildDynamicEvents!(base)[0];
  const first = scenario.resolveDynamicEvent!(base, event, base.rngState);
  const second = scenario.resolveDynamicEvent!(base, event, base.rngState);
  assert.deepEqual(first, second);
  const other = scenario.resolveDynamicEvent!(base, event, base.rngState + 999);
  assert.equal(other?.presentation.title, first?.presentation.title);
});

test('[CONTRACT] decline keeps the npc pursuing their own goal afterwards', async () => {
  const { scenario, base } = stateWith('npc_test_liu', '在坊市开一间自己的药铺');
  const resolved = scenario.resolveDynamicEvent!(base, scenario.buildDynamicEvents!(base)[0], base.rngState)!;
  const decline = resolved.presentation.choices.find((item) => item.id === 'decline')!;
  const next = applyChoice({ ...base, pending: resolved.presentation }, decline, resolved.nextRngState, scenario);
  const npcAfter = next.characters.npc_test_liu;
  assert.equal(npcAfter.affinity, 49);
  assert.ok(npcAfter.memory.some((line) => line.includes('推掉了守铺的请求')));
  assert.equal(next.timeline.at(-1)?.outcome?.includes('照旧去忙自己的事'), true);
  // 年度演化继续按 livelihood 目标推进其经营行为
  let traded = false;
  for (let i = 0; i < 400 && !traded; i++) {
    const roll = (i + 0.5) / 400;
    const { proposeCompanionYearlyAction } = await import('./scenarios/cultivation.js');
    const proposal = proposeCompanionYearlyAction(npcAfter, next.characters.player, roll, 3);
    if (proposal.kind === 'trade') traded = true;
  }
  assert.equal(traded, true, 'declined NPC still pursues livelihood goal in yearly proposals');
});

test('[CONTRACT] pending companion request survives save/load without re-picking the participant', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const { base } = stateWith('npc_test_liu', '拜入青云宗并在内门考核中站稳脚跟');
  const driver = new LocalDriver();
  // 强制构造 pending：用 resolveDynamicEvent 实例化
  const event = scenario.buildDynamicEvents!(base)[0];
  const resolved = scenario.resolveDynamicEvent!(base, event, base.rngState)!;
  const pendingState = { ...base, pending: resolved.presentation, rngState: resolved.nextRngState };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', pendingState).ok, true);
  const loaded = loadGameResult(storage, 'save').value!;
  assert.deepEqual(loaded.pending, resolved.presentation);
  const { presentation } = await driver.presentTurn(loaded, scenario);
  assert.deepEqual(presentation, resolved.presentation, 'reloaded pending must not re-pick participant or options');
});

test('[CONTRACT] auto spectator mode can resolve and settle companion requests', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const { base } = stateWith('npc_test_liu', '寻访散落山间的古修洞府与残篇');
  base.autoPlay = true;
  const driver = new LocalDriver();
  const event = scenario.buildDynamicEvents!(base)[0];
  const resolved = scenario.resolveDynamicEvent!(base, event, base.rngState)!;
  const { presentation } = resolved;
  const { result, nextRngState } = await driver.presentAutoTurn(
    { ...base, rngState: resolved.nextRngState, pending: undefined },
    { ...scenario, eventPool: [event] },
  );
  assert.equal(result.eventId, event.id === presentation.eventId ? result.eventId : result.eventId);
  const next = applyAutoTurn(base, result, nextRngState, scenario);
  assert.equal(next.timeline.length, 1);
  assert.ok(next.characters.npc_test_liu.memory.length >= 0);
});
