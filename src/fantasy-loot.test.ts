import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyAutoTurn, applyChoice, createGame } from './core/engine.js';
import { LocalDriver, isEventEligible } from './core/local-driver.js';
import { saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, ScenarioEvent, WorldState } from './core/types.js';
import { compileWorldModule } from './core/world-module.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { fantasyWorld } from './scenarios/fantasy.js';

const DISPOSITION_ID = 'fantasy-loot-disposition';
const HELD_ID = 'fantasy-loot-held';
const GONE_ID = 'fantasy-loot-gone';
const NEW_EVENT_IDS = [DISPOSITION_ID, HELD_ID, GONE_ID];

function eventFrom(pool: readonly ScenarioEvent[], id: string): ScenarioEvent {
  const event = pool.find((item) => item.id === id);
  assert.ok(event, `missing fantasy event ${id}`);
  return event;
}

function stateWithFlags(scenario: Scenario, flags: string[], seed = 42): WorldState {
  const state = createGame(scenario, 'local', seed);
  state.flags = [...flags];
  return state;
}

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function mockApiDriver(content: unknown): ApiDriver {
  const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(content) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new ApiDriver({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'unit-test-key',
    model: 'test-model',
    fetchImpl,
  });
}

function staticApiScene(event: ScenarioEvent) {
  return {
    title: event.title,
    narration: event.narration,
    choices: event.choices.map((choice) => ({
      label: choice.label,
      outcomeText: choice.outcomeText,
      effect: choice.effect,
    })),
  };
}

test('[CONTRACT] fantasy loot chain requires the right prior choice and flags', () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const disposition = eventFrom(scenario.eventPool, DISPOSITION_ID);
  const held = eventFrom(scenario.eventPool, HELD_ID);
  const gone = eventFrom(scenario.eventPool, GONE_ID);

  assert.equal(fantasyWorld.contentVersion, 2);
  assert.equal(scenario.worldCard?.contentVersion, 2);
  assert.equal(disposition.once, true);
  assert.deepEqual(disposition.requirement, {
    requiredFlags: ['ruin-loot'], excludedFlags: ['loot-decided', 'loot-reviewed'],
  });
  assert.deepEqual(disposition.choices.map((choice) => choice.id), ['keep', 'hand-over', 'lose']);
  assert.deepEqual(held.requirement, {
    requiredFlags: ['ruin-loot', 'loot-decided', 'loot-kept'],
    excludedFlags: ['loot-handed', 'loot-lost', 'loot-gone', 'loot-reviewed'],
  });
  assert.deepEqual(gone.requirement, {
    requiredFlags: ['ruin-loot', 'loot-decided', 'loot-gone'],
    excludedFlags: ['loot-kept', 'loot-reviewed'],
  });

  const none = stateWithFlags(scenario, []);
  assert.equal(isEventEligible(none, scenario, disposition), false);
  assert.equal(isEventEligible(none, scenario, held), false);
  assert.equal(isEventEligible(none, scenario, gone), false);

  const loot = stateWithFlags(scenario, ['ruin-loot']);
  assert.equal(isEventEligible(loot, scenario, disposition), true);
  assert.equal(isEventEligible(loot, scenario, held), false);
  assert.equal(isEventEligible(loot, scenario, gone), false);

  for (const flag of ['loot-decided', 'loot-reviewed']) {
    const incomplete = stateWithFlags(scenario, ['ruin-loot', flag]);
    assert.equal(isEventEligible(incomplete, scenario, disposition), false, flag);
  }
  for (const review of [held, gone]) assert.equal(review.once, true);

  const kept = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-kept']);
  assert.equal(isEventEligible(kept, scenario, held), true);
  assert.equal(isEventEligible(kept, scenario, gone), false);

  for (const flag of ['loot-handed', 'loot-lost']) {
    const missingGone = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', flag]);
    assert.equal(isEventEligible(missingGone, scenario, held), false, `${flag} without loot-gone`);
    assert.equal(isEventEligible(missingGone, scenario, gone), false, `${flag} without loot-gone`);
    const goneState = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', flag, 'loot-gone']);
    assert.equal(isEventEligible(goneState, scenario, held), false, `${flag} with loot-gone`);
    assert.equal(isEventEligible(goneState, scenario, gone), true, `${flag} with loot-gone`);
  }

  const contradictory = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-kept', 'loot-handed']);
  assert.equal(isEventEligible(contradictory, scenario, held), false);
  assert.equal(isEventEligible(contradictory, scenario, gone), false);
  const keptButGone = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-kept', 'loot-gone']);
  assert.equal(isEventEligible(keptButGone, scenario, held), false);
  assert.equal(isEventEligible(keptButGone, scenario, gone), false);

  const reviewed = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-kept', 'loot-reviewed']);
  assert.equal(isEventEligible(reviewed, scenario, held), false);
  assert.equal(isEventEligible(reviewed, scenario, gone), false);
});

test('[CONTRACT] loot disposition writes one route flag, appears once and opens only its follow-up', async () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const disposition = eventFrom(scenario.eventPool, DISPOSITION_ID);
  const held = eventFrom(scenario.eventPool, HELD_ID);
  const gone = eventFrom(scenario.eventPool, GONE_ID);
  const forced: Scenario = { ...scenario, eventPool: [disposition] };
  const routes = [
    { choiceId: 'keep', flag: 'loot-kept', gone: false },
    { choiceId: 'hand-over', flag: 'loot-handed', gone: true },
    { choiceId: 'lose', flag: 'loot-lost', gone: true },
  ];
  for (const { choiceId, flag, gone: goneFlag } of routes) {
    const state = stateWithFlags(scenario, ['ruin-loot']);
    const { presentation, nextRngState } = await new LocalDriver().presentTurn(state, forced);
    assert.equal(presentation.eventId, DISPOSITION_ID);
    const choice = presentation.choices.find((item) => item.id === choiceId);
    assert.ok(choice);
    const settled = applyChoice({ ...state, pending: presentation }, choice, nextRngState, scenario);
    assert.ok(settled.flags.includes('loot-decided'));
    assert.ok(settled.flags.includes(flag));
    assert.equal(settled.flags.includes('loot-gone'), goneFlag);
    for (const other of ['loot-kept', 'loot-handed', 'loot-lost'].filter((item) => item !== flag)) {
      assert.equal(settled.flags.includes(other), false, `${choiceId} must not write ${other}`);
    }
    assert.equal(settled.timeline.at(-1)?.eventId, DISPOSITION_ID);
    assert.equal(isEventEligible(settled, scenario, disposition), false, 'disposition appears once');
    assert.equal(isEventEligible(settled, scenario, held), flag === 'loot-kept');
    assert.equal(isEventEligible(settled, scenario, gone), flag !== 'loot-kept');
  }
});

test('[CONTRACT] loot review shares recall/leave, offers present only when held, and closes the chain', async () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const held = eventFrom(scenario.eventPool, HELD_ID);
  const gone = eventFrom(scenario.eventPool, GONE_ID);
  assert.deepEqual(held.choices.map((choice) => choice.id), ['recall', 'leave', 'present']);
  assert.deepEqual(gone.choices.map((choice) => choice.id), ['recall', 'leave']);
  for (const event of [held, gone]) {
    for (const choice of event.choices) {
      assert.ok(choice.effect.setFlags?.includes('loot-reviewed'), `${event.id}:${choice.id}`);
    }
  }
  assert.notEqual(held.choices[0], gone.choices[0], 'composed choices must not share objects');
  assert.notEqual(held.choices[0].effect, gone.choices[0].effect, 'composed effects must not share objects');
  const present = held.choices.find((choice) => choice.id === 'present')!;
  const recall = gone.choices.find((choice) => choice.id === 'recall')!;
  assert.ok((present.effect.stats?.comprehension ?? 0) > (recall.effect.stats?.comprehension ?? 0));
  assert.notEqual(present.outcomeText, recall.outcomeText);

  for (const route of [
    { event: held, flags: ['ruin-loot', 'loot-decided', 'loot-kept'] },
    { event: gone, flags: ['ruin-loot', 'loot-decided', 'loot-handed', 'loot-gone'] },
    { event: gone, flags: ['ruin-loot', 'loot-decided', 'loot-lost', 'loot-gone'] },
  ]) {
    const forced: Scenario = { ...scenario, eventPool: [route.event] };
    for (const choice of route.event.choices) {
      const state = stateWithFlags(scenario, route.flags);
      const { presentation, nextRngState } = await new LocalDriver().presentTurn(state, forced);
      assert.equal(presentation.eventId, route.event.id);
      assert.deepEqual(presentation.choices.map((item) => item.id), route.event.choices.map((item) => item.id));
      const settled = applyChoice({ ...state, pending: presentation }, choice, nextRngState, scenario);
      assert.ok(settled.flags.includes('loot-reviewed'), `${route.event.id}:${choice.id}`);
      assert.equal(isEventEligible(settled, scenario, held), false);
      assert.equal(isEventEligible(settled, scenario, gone), false);
      if (route.event.id === HELD_ID) assert.ok(settled.flags.includes('loot-kept'), 'present does not transfer the relic');
    }
  }

  const goneState = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-handed', 'loot-gone']);
  const { presentation, nextRngState } = await new LocalDriver().presentTurn(goneState, { ...scenario, eventPool: [gone] });
  assert.throws(
    () => applyChoice({ ...goneState, pending: presentation }, present, nextRngState, scenario),
    /不属于当前回合/,
    'without the relic the present choice cannot be applied',
  );
});

test('[CONTRACT] old v1 card snapshot keeps its pending turn and never gains loot events', async () => {
  const legacyCard = structuredClone(fantasyWorld);
  legacyCard.contentVersion = 1;
  legacyCard.eventPool = legacyCard.eventPool.filter((event) => !NEW_EVENT_IDS.includes(event.id));
  const legacyScenario = compileWorldModule(legacyCard);
  const base = createGame(legacyScenario, 'local', 7);
  base.flags.push('scouted');
  const { presentation, nextRngState } = await new LocalDriver().presentTurn(base, legacyScenario);
  const pendingState: WorldState = { ...base, pending: presentation, rngState: nextRngState };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', pendingState).ok, true);

  const session = new GameSession({
    storage,
    saveKey: 'save',
    initialWorldId: 'fantasy-adventure',
    resolveScenario: (worldId, snapshot) => snapshot?.module
      ? compileWorldModule(snapshot.module)
      : getBuiltinScenario(worldId)!,
    createDriver: () => new LocalDriver(),
  });
  try {
    const loaded = session.getState();
    assert.ok(loaded);
    assert.deepEqual(loaded.pending, presentation);
    assert.equal(loaded.worldSnapshot?.contentVersion, 1);
    assert.equal(session.getScenario().eventPool.some((event) => NEW_EVENT_IDS.includes(event.id)), false);
    assert.deepEqual(
      session.getScenario().eventPool.map((event) => event.id),
      legacyCard.eventPool.map((event) => event.id),
    );
    const result = await session.choose(loaded.pending!.choices[0].id);
    assert.equal(result.ok, true);
    const after = session.getState();
    assert.ok(after);
    assert.equal(after.timeline.length, 1);
    assert.equal(after.timeline.at(-1)?.eventId, presentation.eventId);
    assert.equal(session.getScenario().eventPool.some((event) => NEW_EVENT_IDS.includes(event.id)), false);
    assert.deepEqual(
      session.getScenario().eventPool.map((event) => event.id),
      legacyCard.eventPool.map((event) => event.id),
    );
  } finally {
    session.dispose();
  }
});

test('[CONTRACT] static API cannot bypass loot gates or forge loot flags', async () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const disposition = eventFrom(scenario.eventPool, DISPOSITION_ID);
  const held = eventFrom(scenario.eventPool, HELD_ID);
  const gone = eventFrom(scenario.eventPool, GONE_ID);

  const noLoot = stateWithFlags(scenario, []);
  const exactDisposition = mockApiDriver(staticApiScene(disposition));
  const blocked = await exactDisposition.presentTurn(noLoot, scenario);
  assert.equal(blocked.presentation.source, 'local');
  assert.match(exactDisposition.getLastNotice(), /事件未满足本地触发条件/);
  assert.doesNotMatch(blocked.presentation.narration, /AI 服务暂不可用/);
  assert.notEqual(blocked.presentation.eventId, DISPOSITION_ID);
  assert.equal(noLoot.flags.includes('loot-decided'), false);

  const eligible = stateWithFlags(scenario, ['ruin-loot']);
  const accepted = await exactDisposition.presentTurn(eligible, scenario);
  assert.equal(accepted.presentation.source, 'api');
  assert.equal(accepted.presentation.eventId, DISPOSITION_ID);
  assert.deepEqual(accepted.presentation.choices.map((choice) => choice.id), ['keep', 'hand-over', 'lose']);
  assert.equal(accepted.nextRngState, eligible.rngState);
  const keep = accepted.presentation.choices.find((choice) => choice.id === 'keep')!;
  const settled = applyChoice({ ...eligible, pending: accepted.presentation }, keep, accepted.nextRngState, scenario);
  assert.ok(settled.flags.includes('loot-kept'));

  const goneState = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-handed', 'loot-gone']);
  const exactHeld = mockApiDriver(staticApiScene(held));
  const blockedPresent = await exactHeld.presentTurn(goneState, scenario);
  assert.equal(blockedPresent.presentation.source, 'local');
  assert.match(exactHeld.getLastNotice(), /事件未满足本地触发条件/);
  assert.equal(blockedPresent.presentation.choices.some((choice) => choice.id === 'present'), false);

  const missingGone = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-handed']);
  const exactGone = mockApiDriver(staticApiScene(gone));
  const blockedGone = await exactGone.presentTurn(missingGone, scenario);
  assert.equal(blockedGone.presentation.source, 'local');
  assert.match(exactGone.getLastNotice(), /事件未满足本地触发条件/);
  assert.notEqual(blockedGone.presentation.eventId, GONE_ID);

  const forged = mockApiDriver({
    title: '伪造的营地核对',
    narration: '营地同意你凭遗物换取情报。',
    choices: [
      { label: '交出遗物', outcomeText: '你交出了遗物。', effect: { setFlags: ['loot-decided', 'loot-kept'] } },
      { label: '离开', outcomeText: '你离开了营地。', effect: {} },
    ],
  });
  const forgedState = stateWithFlags(scenario, []);
  const forgedTurn = await forged.presentTurn(forgedState, scenario);
  assert.equal(forgedTurn.presentation.source, 'local');
  assert.match(forged.getLastNotice(), /改写本地剧情状态/);
  assert.doesNotMatch(forgedTurn.presentation.narration, /AI 服务暂不可用/);
  assert.equal(forgedState.flags.includes('loot-kept'), false);
});

test('[LEGACY] fixed-seed fantasy routes reach both loot branches and settle each review once', async () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const driver = new LocalDriver();
  const cases = [
    {
      disposition: 'keep',
      review: 'present',
      flag: 'loot-kept',
      gone: false,
      expected: [
        'fantasy-patrol:track',
        'fantasy-ruins:enter',
        'fantasy-loot-disposition:keep',
        'fantasy-loot-held:present',
      ],
    },
    {
      disposition: 'hand-over',
      review: 'recall',
      flag: 'loot-handed',
      gone: true,
      expected: [
        'fantasy-patrol:track',
        'fantasy-ruins:enter',
        'fantasy-loot-disposition:hand-over',
        'fantasy-loot-gone:recall',
      ],
    },
    {
      disposition: 'lose',
      review: 'leave',
      flag: 'loot-lost',
      gone: true,
      expected: [
        'fantasy-patrol:track',
        'fantasy-ruins:enter',
        'fantasy-loot-disposition:lose',
        'fantasy-loot-gone:leave',
      ],
    },
  ];
  for (const testCase of cases) {
    let state = createGame(scenario, 'local', 1);
    const route: string[] = [];
    for (let step = 0; step < 4; step++) {
      const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
      const eventId = presentation.eventId ?? '';
      const choiceId = eventId === 'fantasy-patrol' ? 'track'
        : eventId === 'fantasy-ruins' ? 'enter'
          : eventId === DISPOSITION_ID ? testCase.disposition
            : eventId === HELD_ID ? 'present'
              : eventId === GONE_ID ? testCase.review
                : undefined;
      assert.ok(choiceId, `unexpected event ${eventId} in ${testCase.disposition} route`);
      const choice = presentation.choices.find((item) => item.id === choiceId);
      assert.ok(choice, `missing choice ${eventId}:${choiceId}`);
      route.push(`${eventId}:${choiceId}`);
      state = applyChoice({ ...state, pending: presentation }, choice, nextRngState, scenario);
    }
    assert.deepEqual(route, testCase.expected);
    assert.ok(state.flags.includes('ruin-loot'));
    assert.ok(state.flags.includes('loot-decided'));
    assert.ok(state.flags.includes(testCase.flag));
    assert.equal(state.flags.includes('loot-gone'), testCase.gone);
    assert.ok(state.flags.includes('loot-reviewed'));
    for (const id of NEW_EVENT_IDS) {
      assert.equal(isEventEligible(state, scenario, eventFrom(scenario.eventPool, id)), false, `${id} must not repeat`);
    }
    assert.equal(state.timeline.filter((entry) => NEW_EVENT_IDS.includes(entry.eventId ?? '')).length, 2);
  }
});

test('[CONTRACT] fixed-seed spectator mode settles the loot chain once', async () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', 6);
  state.autoPlay = true;
  const events: string[] = [];
  for (let step = 0; step < 20 && state.status === 'playing' && !state.flags.includes('loot-reviewed'); step++) {
    const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
    events.push(result.eventId ?? '');
    state = applyAutoTurn(state, result, nextRngState, scenario);
  }
  assert.deepEqual(events, [
    'fantasy-patrol',
    'fantasy-ruins',
    DISPOSITION_ID,
    'fantasy-trial',
    HELD_ID,
  ]);
  assert.ok(state.flags.includes('loot-decided'));
  assert.ok(state.flags.includes('loot-reviewed'));
  assert.equal(events.filter((id) => id === DISPOSITION_ID).length, 1);
  assert.equal(events.filter((id) => id === HELD_ID || id === GONE_ID).length, 1);
  for (const id of NEW_EVENT_IDS) {
    assert.equal(isEventEligible(state, scenario, eventFrom(scenario.eventPool, id)), false);
  }
});

test('marking the ruins closes the loot route and a settled oath ending cannot draw a review', async () => {
  const scenario = getBuiltinScenario('fantasy-adventure')!;
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', 1);
  for (const id of ['track', 'mark']) {
    const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
    const choice = presentation.choices.find(item => item.id === id);
    assert.ok(choice);
    state = applyChoice({ ...state, pending: presentation }, choice, nextRngState, scenario);
  }
  assert.ok(!state.flags.includes('ruin-loot'));
  for (const id of ['fantasy-ruins', ...NEW_EVENT_IDS]) {
    assert.equal(isEventEligible(state, scenario, eventFrom(scenario.eventPool, id)), false);
  }

  const before = stateWithFlags(scenario, ['ruin-loot', 'loot-decided', 'loot-kept']);
  before.characters.player.realmIndex = 1;
  const oath = eventFrom(scenario.eventPool, 'fantasy-oath-break');
  const { presentation, nextRngState } = await driver.presentTurn(before, { ...scenario, eventPool: [oath] });
  const ended = applyChoice({ ...before, pending: presentation },
    presentation.choices.find(c => c.id === 'take-coin')!, nextRngState, scenario);
  assert.equal(ended.status, 'ended');
  assert.match(ended.ending ?? '', /背誓者/);
  assert.equal(ended.pending, undefined);
  assert.ok(!ended.flags.includes('loot-reviewed'));
});
