import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAutoTurn, applyChoice, attemptBreakthrough, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { GameSession } from './core/session.js';
import { saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, TurnPresentation, WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';

/**
 * v0.6.0 组合事件发布后回归（固定种子 5 正常路线）。
 * 已有测试覆盖直接 save/load + presentTurn/applyChoice 与旧 pending 冻结；
 * 这里补的是通过 GameSession 刷新后的冻结选项选择、恰好一次结算与看海路径。
 */
const COMPANION_REQUEST_ID = 'companion-request';
const SHARED_INHERITANCE_CHOICE_ID = 'use-shared-inheritance';
const LEGACY_NARRATION_SUFFIX = '你忽然想起，洞府里那卷古修手书你们各抄了一份；眼前卡住的关口，正合手书里的旧注。';
const SAVE_KEY = 'save';
const ROUTE_CHOICES: Record<string, string> = {
  'herb-valley': 'sneak', 'sect-invite': 'join', 'inner-demon': 'meditate', 'world-event': 'cultivate',
  'old-friend': 'drink', 'rival-duel': 'yield', 'market-day': 'browse', 'mountain-rain': 'sleep',
  'sect-duty': 'inspect', 'sect-exam': 'watch', 'refugees': 'call', 'night-sword': 'listen',
  'quiet-interlude': 'rest', 'mortal-labor': 'work', 'roadside-tomb': 'offer',
  'beggar-alms': 'teach-water', 'broken-umbrella': 'share-umbrella', 'bottleneck': 'slow-down',
  'night-cold-pond': 'step-back', 'dream-wander': 'meditate-dream', 'sword-rust': 'sheath',
  'caravan-escort': 'escort', 'wolf-trail': 'warn-village', 'ferry-crossing': 'wait-tide',
  'traveler-news': 'listen-close', 'sect-meal': 'join-talk', 'sect-night-watch': 'check',
  'sect-library': 'copy-carefully', 'sect-rival-taunt': 'laugh-off', 'sect-elder-advice': 'own-way',
  'old-friend-letter': 'reply', 'su-sparring-note': 'decline-spar', 'beast-cub': 'release',
  'spirit-vein': 'share', 'hermit-hut': 'ask-dao', 'tribulation': 'array',
};

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function requireCultivation(): Scenario {
  const scenario = getBuiltinScenario('cultivation');
  if (!scenario) throw new Error('cultivation scenario missing');
  return scenario;
}

/** 固定种子 5 沿着既有正常路线（含突破）走到带组合选项的「同道求助」。 */
async function reachSharedInheritancePending(seed = 5) {
  const scenario = requireCultivation();
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', seed);
  for (let step = 0; step < 80 && state.status === 'playing'; step++) {
    while (
      state.characters.player.realmIndex < 2
      && state.characters.player.stats.spirit >= 30
      && state.characters.player.stats.health > 25
    ) {
      const result = attemptBreakthrough(state, scenario);
      state = result.state;
      if (!result.success) break;
    }
    const turn = await driver.presentTurn(state, scenario);
    const eventId = turn.presentation.eventId ?? '';
    if (
      eventId === COMPANION_REQUEST_ID
      && turn.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)
    ) {
      return {
        scenario,
        pending: turn.presentation,
        pendingState: { ...state, rngState: turn.nextRngState, pending: turn.presentation },
        nextRngState: turn.nextRngState,
      };
    }
    const choiceId = eventId === 'ancient-cave' ? 'seal'
      : eventId === 'cave-return' ? 'share'
        : eventId === 'inheritance-study' ? 'cross-check'
          : eventId === COMPANION_REQUEST_ID ? 'decline'
            : ROUTE_CHOICES[eventId] ?? turn.presentation.choices[0]?.id;
    const choice = turn.presentation.choices.find((item) => item.id === choiceId);
    if (!choice) throw new Error(`missing choice ${eventId}:${choiceId} at step ${step}`);
    state = applyChoice({ ...state, pending: turn.presentation }, choice, turn.nextRngState, scenario);
  }
  throw new Error(`fixed seed ${seed} did not reach the shared-inheritance companion request`);
}

/** 还原 v0.6.0 之前旧版 pending 的形状：没有新选项，也没有新正文尾句。 */
function toLegacyPending(presentation: TurnPresentation): TurnPresentation {
  const legacy = structuredClone(presentation);
  legacy.choices = legacy.choices.filter((choice) => choice.id !== SHARED_INHERITANCE_CHOICE_ID);
  assert.ok(legacy.narration.endsWith(LEGACY_NARRATION_SUFFIX));
  legacy.narration = legacy.narration.slice(0, -LEGACY_NARRATION_SUFFIX.length);
  assert.deepEqual(legacy.choices.map((choice) => choice.id), ['share-all', 'share-brief', 'decline']);
  return legacy;
}

function openSession(storage: KeyValueStorage, scenario: Scenario): GameSession {
  return new GameSession({
    storage,
    saveKey: SAVE_KEY,
    initialWorldId: scenario.id,
    resolveScenario: () => scenario,
    createDriver: () => new LocalDriver(),
  });
}

function countEvent(state: WorldState, eventId: string): number {
  return state.timeline.filter((entry) => entry.eventId === eventId).length;
}

function countMemory(state: WorldState, characterId: string, needle: string): number {
  return state.characters[characterId].memory.filter((line) => line.includes(needle)).length;
}

/** 在无重抽假设下，会话选择某个选项后应得到的完整下一状态。 */
async function expectedAfterChoice(
  current: WorldState,
  choiceId: string,
  scenario: Scenario,
): Promise<WorldState> {
  if (!current.pending) throw new Error('expected pending state');
  const choice = current.pending.choices.find((item) => item.id === choiceId);
  if (!choice) throw new Error(`missing pending choice ${choiceId}`);
  const settled = applyChoice(current, choice, current.rngState, scenario);
  if (settled.status !== 'playing') return settled;
  const turn = await new LocalDriver().presentTurn(settled, scenario);
  return { ...settled, rngState: turn.nextRngState, pending: turn.presentation };
}

test('[CONTRACT] fixed-seed legacy composed pending freezes options across refresh and settles once', async () => {
  const { scenario, pending, pendingState } = await reachSharedInheritancePending(5);
  const legacy = toLegacyPending(pending);
  const storage = memoryStorage();
  assert.equal(saveGame(storage, SAVE_KEY, { ...pendingState, pending: legacy }).ok, true);

  const session = openSession(storage, scenario);
  try {
    const loaded = session.getState();
    assert.ok(loaded);
    assert.equal(session.getSnapshot().loadStatus, 'ok');
    assert.deepEqual(loaded.pending, legacy);
    assert.equal(loaded.rngState, pendingState.rngState);
    // 当前状态本身满足新选项门槛，若刷新时重新组合就会多出选项与新正文，必须不重算。
    assert.ok(loaded.flags.includes('shared-inheritance'));
    assert.ok(loaded.characters.player.stats.spirit >= 3);
    assert.equal(loaded.pending.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);
    assert.doesNotMatch(loaded.pending.narration, /古修手书/);

    const driver = new LocalDriver();
    const presented = await driver.presentTurn(loaded, scenario);
    assert.deepEqual(presented.presentation, legacy, '刷新后返回冻结 pending，不重抽参与者或选项');
    assert.equal(presented.nextRngState, loaded.rngState, '返回 pending 不得消耗随机步');

    const beforeState = structuredClone(loaded);
    const beforeSave = storage.getItem(SAVE_KEY);
    assert.equal((await session.resume()).ok, true);
    assert.deepEqual(session.getState(), beforeState, '有待选回合时 resume 不得重抽');
    assert.equal(storage.getItem(SAVE_KEY), beforeSave);

    const rejected = await session.choose(SHARED_INHERITANCE_CHOICE_ID);
    assert.equal(rejected.ok, false);
    assert.match(rejected.error ?? '', /不属于当前回合/);
    assert.deepEqual(session.getState(), beforeState, '伪造/新选项被拒绝且不改状态');
    assert.equal(storage.getItem(SAVE_KEY), beforeSave);

    const expectedNext = await expectedAfterChoice(beforeState, 'share-all', scenario);
    const chosen = await session.choose('share-all');
    assert.equal(chosen.ok, true);
    const after = session.getState();
    assert.ok(after);
    assert.deepEqual(after, expectedNext, '结算与下一次呈现必须与无重抽路径完全一致');
    assert.equal(after.turn, beforeState.turn + 1);
    assert.equal(after.timeline.length, beforeState.timeline.length + 1);
    assert.equal(after.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);
    assert.equal(after.timeline.at(-1)?.title, legacy.title);
    assert.equal(countEvent(after, COMPANION_REQUEST_ID), countEvent(beforeState, COMPANION_REQUEST_ID) + 1);
    assert.equal(after.pending?.eventId === COMPANION_REQUEST_ID, false, '同一旧事件不能再次成为下一回合');
    assert.equal(countMemory(after, 'player', '古修手书'), countMemory(beforeState, 'player', '古修手书'));
    assert.equal(countMemory(after, 'npc_su', '古修手书'), countMemory(beforeState, 'npc_su', '古修手书'));

    // 再刷新一次：旧选项不能再次结算，历史与记忆不得重复。
    const reopened = openSession(storage, scenario);
    try {
      assert.deepEqual(reopened.getState(), after);
      const beforeSecond = structuredClone(reopened.getState());
      const replay = await reopened.choose(SHARED_INHERITANCE_CHOICE_ID);
      assert.equal(replay.ok, false);
      assert.deepEqual(reopened.getState(), beforeSecond);
      const reopenedState = reopened.getState();
      assert.ok(reopenedState);
      assert.equal(countEvent(reopenedState, COMPANION_REQUEST_ID), countEvent(after, COMPANION_REQUEST_ID));
      assert.equal(
        countMemory(reopenedState, 'npc_su', '古修手书'),
        countMemory(after, 'npc_su', '古修手书'),
      );
    } finally {
      reopened.dispose();
    }
  } finally {
    session.dispose();
  }
});

test('[CONTRACT] refreshed pending with the shared option still settles once after its conditions disappear', async () => {
  const { scenario, pending, pendingState } = await reachSharedInheritancePending(5);
  assert.ok(pending.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID));

  // 旧 pending 已展示给玩家；保存后当前门槛（标记/灵力）被其它规则改变。
  const stale = structuredClone(pendingState);
  stale.flags = stale.flags.filter((flag) => flag !== 'shared-inheritance');
  stale.characters.player.stats.spirit = 0;
  const storage = memoryStorage();
  assert.equal(saveGame(storage, SAVE_KEY, stale).ok, true);

  const session = openSession(storage, scenario);
  try {
    const loaded = session.getState();
    assert.ok(loaded);
    assert.deepEqual(loaded.pending, pending, '旧 pending 不因门槛变化被删改');
    assert.equal(loaded.pending.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), true);
    assert.match(loaded.pending.narration, /古修手书/);

    const driver = new LocalDriver();
    const presented = await driver.presentTurn(loaded, scenario);
    assert.deepEqual(presented.presentation, pending);
    assert.equal(presented.nextRngState, loaded.rngState);

    const expectedNext = await expectedAfterChoice(loaded, SHARED_INHERITANCE_CHOICE_ID, scenario);
    const chosen = await session.choose(SHARED_INHERITANCE_CHOICE_ID);
    assert.equal(chosen.ok, true);
    const after = session.getState();
    assert.ok(after);
    assert.deepEqual(after, expectedNext, '旧选项按冻结效果只结算一次');
    assert.equal(after.turn, loaded.turn + 1);
    assert.equal(after.timeline.length, loaded.timeline.length + 1);
    assert.equal(after.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);
    assert.equal(countEvent(after, COMPANION_REQUEST_ID), countEvent(loaded, COMPANION_REQUEST_ID) + 1);
    assert.equal(countMemory(after, 'player', '古修手书'), countMemory(loaded, 'player', '古修手书') + 1);
    assert.equal(countMemory(after, 'npc_su', '古修手书'), countMemory(loaded, 'npc_su', '古修手书') + 1);
    assert.equal(after.flags.includes('shared-inheritance'), false, '新选项不写回门槛标记');

    const reopened = openSession(storage, scenario);
    try {
      assert.deepEqual(reopened.getState(), after);
      const beforeSecond = structuredClone(reopened.getState());
      const replay = await reopened.choose(SHARED_INHERITANCE_CHOICE_ID);
      assert.equal(replay.ok, false, '刷新后旧 pending 选项不能重复结算');
      assert.deepEqual(reopened.getState(), beforeSecond);
    } finally {
      reopened.dispose();
    }
  } finally {
    session.dispose();
  }
});

test('[CONTRACT] refreshed legacy composed pending settles once from the frozen list in auto mode', async () => {
  const { scenario, pending, pendingState } = await reachSharedInheritancePending(5);
  const legacy = toLegacyPending(pending);
  const autoState: WorldState = { ...pendingState, pending: legacy, autoPlay: true };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, SAVE_KEY, autoState).ok, true);

  const driver = new LocalDriver();
  const listed = await driver.presentTurn(autoState, scenario);
  assert.deepEqual(listed.presentation, legacy);
  assert.equal(listed.nextRngState, autoState.rngState);
  const autoTurn = await driver.presentAutoTurn(autoState, scenario);
  const expected = applyAutoTurn(autoState, autoTurn.result, autoTurn.nextRngState, scenario);
  assert.ok(legacy.choices.some((choice) => choice.label === autoTurn.result.label));

  const session = openSession(storage, scenario);
  try {
    const step = await session.stepAuto();
    assert.equal(step.ok, true);
    const after = session.getState();
    assert.ok(after);
    assert.deepEqual(after, expected, '看海从冻结旧选项结算，不重新组合');
    assert.equal(after.pending, undefined);
    assert.equal(after.turn, autoState.turn + 1);
    assert.equal(after.timeline.length, autoState.timeline.length + 1);
    assert.equal(countEvent(after, COMPANION_REQUEST_ID), countEvent(autoState, COMPANION_REQUEST_ID) + 1);
    assert.equal(countMemory(after, 'player', '古修手书'), countMemory(autoState, 'player', '古修手书'));
    assert.equal(countMemory(after, 'npc_su', '古修手书'), countMemory(autoState, 'npc_su', '古修手书'));

    const reopened = openSession(storage, scenario);
    try {
      assert.deepEqual(reopened.getState(), after, '再次刷新不得恢复旧 pending');
      const reopenedState = reopened.getState();
      assert.ok(reopenedState);
      assert.equal(reopenedState.pending, undefined);
      assert.equal(countEvent(reopenedState, COMPANION_REQUEST_ID), countEvent(after, COMPANION_REQUEST_ID));
    } finally {
      reopened.dispose();
    }
  } finally {
    session.dispose();
  }
});
