import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChoice,
  commitGrowthBreakthrough,
  createGame,
  decideGrowthAutoAction,
  trainGrowth,
} from './core/engine.js';
import { ApiDriver } from './core/api-driver.js';
import { LocalDriver } from './core/local-driver.js';
import { inheritanceTrial } from './scenarios/inheritance-trial.js';
import {
  STUDY_CAUSE_COMPLETED,
  STUDY_CAUSE_EVENT_ID,
  STUDY_CAUSE_EXITED,
  STUDY_CAUSE_READY,
  studyCauseTrial,
} from './scenarios/study-cause-trial.js';
import type { Choice, Scenario, TurnPresentation, WorldState } from './core/types.js';

const scenario = studyCauseTrial();
const driver = new LocalDriver();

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

const HISTORY = {
  cross: {
    study: 'cross-check',
    flag: 'study-cross',
    choice: 'study-cause-cross-check',
    branch: 'study-cause-cross',
    costs: { health: -2, spirit: 0 },
  },
  split: {
    study: 'split-work',
    flag: 'study-split',
    choice: 'study-cause-split-check',
    branch: 'study-cause-split',
    costs: { health: 0, spirit: -2 },
  },
  returned: {
    study: 'keep-core',
    flag: 'study-returned',
    choice: 'study-cause-returned-check',
    branch: 'study-cause-returned',
    costs: { health: -1, spirit: -1 },
  },
} as const;

type History = keyof typeof HISTORY;
type CompanionPolicy = 'shared' | 'exchange' | 'separate';

function pick(presentation: TurnPresentation, id: string): Choice | undefined {
  return presentation.choices.find((choice) => choice.id === id);
}

function chooseRoute(
  state: WorldState,
  presentation: TurnPresentation,
  history: History,
  policy?: CompanionPolicy,
): Choice {
  const id = presentation.eventId ?? '';
  if (id === 'companion-request') {
    if (policy === 'separate') {
      if (
        state.flags.includes('study-kept')
        && !state.flags.includes('study-returned')
        && !state.flags.includes('study-closed')
      ) {
        const keepSeparate = pick(presentation, 'keep-separate');
        if (keepSeparate) return keepSeparate;
      }
      const decline = pick(presentation, 'decline');
      if (decline) return decline;
    }
    if (
      policy === 'shared'
      && state.flags.includes('study-cross')
      && !state.flags.includes('study-closed')
    ) {
      const shared = pick(presentation, 'use-shared-inheritance');
      if (shared) return shared;
    }
    if (
      policy === 'exchange'
      && state.flags.includes('study-split')
      && !state.flags.includes('study-closed')
    ) {
      const exchanged = pick(presentation, 'exchange-notes');
      if (exchanged) return exchanged;
    }
    if (policy === undefined && history === 'returned' && !state.flags.includes('study-returned')) {
      const returnCore = pick(presentation, 'return-core');
      if (returnCore) return returnCore;
    }
    const decline = pick(presentation, 'decline');
    if (decline) return decline;
  }
  if (id === 'ancient-cave') {
    const choice = pick(presentation, 'seal');
    if (choice) return choice;
  }
  if (id === 'cave-return') {
    const choice = pick(presentation, 'share');
    if (choice) return choice;
  }
  if (id === 'inheritance-study') {
    const study = policy === 'separate' ? 'keep-core' : HISTORY[history].study;
    const choice = pick(presentation, study);
    assert.ok(choice, `缺少 ${id}:${study}`);
    return choice;
  }
  const preferred = pick(presentation, ROUTE_CHOICES[id]);
  return preferred ?? presentation.choices[0];
}

/** 真实 v4 训练与事件路径；不写境界、好感、旗标或时间。 */
async function reachCause(history: History, seed = 1, policy?: CompanionPolicy) {
  let state = createGame(scenario, 'local', seed, { growthRules: 'v2' });
  let historyRealm: number | undefined;
  let successRealm: number | undefined;
  let successBeforeReady: boolean | undefined;
  const route: string[] = [];
  for (let step = 0; step < 500 && state.status === 'playing'; step++) {
    if (historyRealm === undefined && state.flags.includes(HISTORY[history].flag)) {
      historyRealm = state.characters.npc_su.realmIndex;
    }
    if (
      policy !== undefined
      && policy !== 'separate'
      && successRealm === undefined
      && state.flags.includes('study-closed')
    ) {
      successRealm = state.characters.npc_su.realmIndex;
      successBeforeReady = !state.flags.includes(STUDY_CAUSE_READY);
    }
    if (state.characters.player.realmIndex < 2) {
      const action = decideGrowthAutoAction(state, scenario);
      if (action !== 'ordinary') {
        const result = action === 'train'
          ? trainGrowth(state, scenario)
          : commitGrowthBreakthrough(state, scenario);
        assert.ok(result.ok, result.error);
        state = result.state;
        continue;
      }
    }
    const turn = await driver.presentTurn(state, scenario);
    const id = turn.presentation.eventId ?? '';
    if (id === STUDY_CAUSE_EVENT_ID) {
      assert.ok(historyRealm !== undefined, '未先取得历史选择就出现印证回访');
      return {
        pending: { ...state, pending: turn.presentation, rngState: turn.nextRngState },
        presentation: turn.presentation,
        historyRealm,
        successRealm,
        successBeforeReady,
        route,
      };
    }
    const choice = chooseRoute(state, turn.presentation, history, policy);
    route.push(`${id}:${choice.id}`);
    state = applyChoice({ ...state, pending: turn.presentation }, choice, turn.nextRngState, scenario);
  }
  throw new Error(`seed ${seed} 的 ${history} 路线未到达印证回访`);
}

/** 真实 v4 路径：主修藏纲分支，随后明确各读各的，再等 npc_su 年度破境。 */
async function reachSeparateAfterBreakthrough() {
  let state = createGame(scenario, 'local', 1, { growthRules: 'v2' });
  const route: string[] = [];
  let separatedRealm: number | undefined;
  for (let step = 0; step < 500 && state.status === 'playing'; step++) {
    if (state.flags.includes(STUDY_CAUSE_READY)) {
      throw new Error('明确各读各的后不应记录 study-cause-ready');
    }
    const separated = state.flags.includes('study-kept')
      && !state.flags.includes('study-returned')
      && state.flags.includes('study-closed');
    if (separated) {
      if (separatedRealm === undefined) {
        separatedRealm = state.characters.npc_su.realmIndex;
      } else if (state.characters.npc_su.realmIndex > separatedRealm) {
        return { state, route, separatedRealm };
      }
    }
    if (state.characters.player.realmIndex < 2) {
      const action = decideGrowthAutoAction(state, scenario);
      if (action !== 'ordinary') {
        const result = action === 'train'
          ? trainGrowth(state, scenario)
          : commitGrowthBreakthrough(state, scenario);
        assert.ok(result.ok, result.error);
        state = result.state;
        continue;
      }
    }
    const turn = await driver.presentTurn(state, scenario);
    const id = turn.presentation.eventId ?? '';
    if (id === STUDY_CAUSE_EVENT_ID) {
      throw new Error('明确各读各的路线不应出现印证回访');
    }
    const choice = chooseRoute(state, turn.presentation, 'returned', 'separate');
    route.push(`${id}:${choice.id}`);
    state = applyChoice({ ...state, pending: turn.presentation }, choice, turn.nextRngState, scenario);
  }
  throw new Error('明确各读各的路线未观察到后续 npc_su 年度破境');
}

function applyGrowth(state: WorldState, current: Scenario, action: 'train' | 'breakthrough'): WorldState {
  const result = action === 'train'
    ? trainGrowth(state, current)
    : commitGrowthBreakthrough(state, current);
  assert.ok(result.ok, result.error);
  return result.state;
}

test('三条历史路线都能在真实 v4 年度破境后触发印证回访，并按选择分化成本与记忆', async () => {
  for (const history of Object.keys(HISTORY) as History[]) {
    const brief = HISTORY[history];
    const opened = await reachCause(history);
    assert.equal(opened.historyRealm, 1);
    assert.equal(opened.pending.characters.npc_su.realmIndex, 2);
    assert.ok(opened.pending.flags.includes(brief.flag));
    assert.equal(opened.pending.flags.includes('study-closed'), false);
    assert.equal(opened.pending.flags.includes(STUDY_CAUSE_READY), true);
    assert.deepEqual(
      opened.presentation.choices.map((choice) => choice.id),
      ['study-cause-exit', brief.choice],
    );
    assert.ok(opened.presentation.choices.every((choice) => choice.eventId === STUDY_CAUSE_EVENT_ID));

    const completion = pick(opened.presentation, brief.choice);
    assert.ok(completion);
    assert.equal(scenario.canAcceptApiEffect!(opened.pending, completion.effect), false);
    assert.deepEqual(completion.effect.setFlags, [STUDY_CAUSE_COMPLETED, brief.branch]);
    assert.ok(completion.effect.addMemory);
    const npcMemory = completion.effect.npcEffects?.find((effect) => effect.npcId === 'npc_su');
    assert.ok(npcMemory?.memory);

    const beforeStats = { ...opened.pending.characters.player.stats };
    const beforeFlags = [...opened.pending.flags];
    const beforeAffinity = opened.pending.characters.npc_su.affinity;
    const completed = applyChoice(opened.pending, completion, opened.pending.rngState, scenario);
    assert.deepEqual(
      completed.flags.filter((flag) => !beforeFlags.includes(flag)).sort(),
      [STUDY_CAUSE_COMPLETED, brief.branch].sort(),
    );
    assert.equal(completed.flags.includes(STUDY_CAUSE_EXITED), false);
    assert.equal(completed.flags.includes('study-closed'), false);
    assert.equal(completed.characters.player.stats.health, beforeStats.health + brief.costs.health);
    assert.equal(completed.characters.player.stats.spirit, beforeStats.spirit + brief.costs.spirit);
    assert.equal(completed.characters.npc_su.affinity, beforeAffinity);
    assert.ok(completed.characters.player.memory.some((line) => line.includes(completion.effect.addMemory!)));
    assert.ok(completed.characters.npc_su.memory.some((line) => line.includes(npcMemory.memory!)));
    assert.equal(completed.timeline.at(-1)?.eventId, STUDY_CAUSE_EVENT_ID);
    assert.equal(
      completed.timeline.filter((entry) => entry.eventId === STUDY_CAUSE_EVENT_ID).length,
      1,
    );
    assert.equal(
      ['use-shared-inheritance', 'share-all', 'share-brief', 'exchange-notes'].includes(completion.id),
      false,
    );
    assert.equal(
      scenario.buildDynamicEvents!(completed).some((event) => event.id === STUDY_CAUSE_EVENT_ID),
      false,
    );
    assert.equal(scenario.canPresentEvent!(completed, STUDY_CAUSE_EVENT_ID), false);
  }
});

test('退出印证回访只关闭机会，不领取完成奖励或触发第二次回访', async () => {
  const opened = await reachCause('cross');
  const exitChoice = pick(opened.presentation, 'study-cause-exit');
  assert.ok(exitChoice);
  assert.equal(exitChoice.effect.stats, undefined);
  assert.equal(exitChoice.effect.npcEffects, undefined);
  const beforeFlags = [...opened.pending.flags];
  const exited = applyChoice(opened.pending, exitChoice, opened.pending.rngState, scenario);
  assert.deepEqual(
    exited.flags.filter((flag) => !beforeFlags.includes(flag)),
    [STUDY_CAUSE_EXITED],
  );
  assert.equal(exited.flags.includes(STUDY_CAUSE_COMPLETED), false);
  assert.equal(
    scenario.buildDynamicEvents!(exited).some((event) => event.id === STUDY_CAUSE_EVENT_ID),
    false,
  );
  assert.equal(scenario.canPresentEvent!(exited, STUDY_CAUSE_EVENT_ID), false);
  assert.equal(exited.timeline.filter((entry) => entry.eventId === STUDY_CAUSE_EVENT_ID).length, 1);
});

test('目标改变或人物死亡会让已记录但尚未回访的机会失效', async () => {
  const opened = await reachCause('cross');
  const prototype = scenario.buildDynamicEvents!(opened.pending)
    .find((event) => event.id === STUDY_CAUSE_EVENT_ID);
  assert.ok(prototype);
  assert.ok(prototype.condition);
  assert.ok(prototype.slots);
  const valid = scenario.resolveDynamicEvent!(opened.pending, prototype, opened.pending.rngState);
  assert.ok(valid);
  assert.deepEqual(
    valid.presentation.choices.map((choice) => choice.id),
    ['study-cause-exit', 'study-cause-cross-check'],
  );

  // 仅验证失效边界，不作为可达性证据；可达路线由上面的固定种子真实路径证明。
  const dead = structuredClone(opened.pending);
  dead.characters.npc_su.stats.health = 0;
  assert.equal(scenario.canPresentEvent!(dead, STUDY_CAUSE_EVENT_ID), false);
  assert.equal(
    scenario.buildDynamicEvents!(dead).some((event) => event.id === STUDY_CAUSE_EVENT_ID),
    false,
  );
  assert.equal(scenario.resolveDynamicEvent!(dead, prototype, dead.rngState), undefined);

  const changedGoal = structuredClone(opened.pending);
  changedGoal.characters.npc_su.goal = '在坊市开一间自己的药铺';
  assert.equal(scenario.canPresentEvent!(changedGoal, STUDY_CAUSE_EVENT_ID), false);
  assert.equal(
    scenario.buildDynamicEvents!(changedGoal).some((event) => event.id === STUDY_CAUSE_EVENT_ID),
    false,
  );
  assert.equal(scenario.resolveDynamicEvent!(changedGoal, prototype, changedGoal.rngState), undefined);
});

test('年度钩子不改原结算与随机流，只在真实 npc_su 境界上升后多记一枚机会旗标', async () => {
  const trialScenario = studyCauseTrial();
  const baseScenario = inheritanceTrial();
  let trial = createGame(trialScenario, 'local', 1, { growthRules: 'v2' });
  let base = createGame(baseScenario, 'local', 1, { growthRules: 'v2' });
  let historyRealm: number | undefined;
  const pairDriver = new LocalDriver();
  for (let step = 0; step < 500; step++) {
    if (historyRealm === undefined && trial.flags.includes('study-cross')) {
      historyRealm = trial.characters.npc_su.realmIndex;
    }
    if (trial.flags.includes(STUDY_CAUSE_READY)) break;
    if (trial.status !== 'playing') throw new Error('对照路线提前结束');
    if (trial.characters.player.realmIndex < 2) {
      const action = decideGrowthAutoAction(trial, trialScenario);
      if (action !== 'ordinary') {
        trial = applyGrowth(trial, trialScenario, action);
        base = applyGrowth(base, baseScenario, action);
        continue;
      }
    }
    const trialTurn = await pairDriver.presentTurn(trial, trialScenario);
    const baseTurn = await pairDriver.presentTurn(base, baseScenario);
    assert.deepEqual(trialTurn.presentation, baseTurn.presentation);
    assert.equal(trialTurn.nextRngState, baseTurn.nextRngState);
    const choice = chooseRoute(trial, trialTurn.presentation, 'cross');
    trial = applyChoice(
      { ...trial, pending: trialTurn.presentation },
      choice,
      trialTurn.nextRngState,
      trialScenario,
    );
    base = applyChoice(
      { ...base, pending: baseTurn.presentation },
      choice,
      baseTurn.nextRngState,
      baseScenario,
    );
  }
  assert.ok(trial.flags.includes(STUDY_CAUSE_READY));
  assert.equal(base.flags.includes(STUDY_CAUSE_READY), false);
  assert.equal(base.flags.includes('study-cross'), true);
  assert.equal(historyRealm, 1);
  assert.equal(trial.characters.npc_su.realmIndex, 2);
  assert.ok(trial.flags.filter((flag) => flag !== STUDY_CAUSE_READY).length === base.flags.length);
  assert.deepEqual(trial.flags.filter((flag) => flag !== STUDY_CAUSE_READY), base.flags);
  assert.equal(trial.rngState, base.rngState);

  const trialComparable = structuredClone(trial);
  const baseComparable = structuredClone(base);
  delete trialComparable.runId;
  delete baseComparable.runId;
  trialComparable.flags = trialComparable.flags.filter((flag) => flag !== STUDY_CAUSE_READY);
  assert.deepEqual(trialComparable, baseComparable);
});

test('API 不能伪造受保护的 study-cause 旗标或回访记忆', async () => {
  const state = createGame(scenario, 'local', 1, { growthRules: 'v2' });
  for (const flag of [
    STUDY_CAUSE_READY,
    STUDY_CAUSE_COMPLETED,
    STUDY_CAUSE_EXITED,
    'study-cause-cross',
    'study-cause-split',
    'study-cause-returned',
  ]) {
    assert.equal(scenario.canAcceptApiEffect!(state, { setFlag: flag }), false);
  }
  assert.equal(scenario.canAcceptApiEffect!(state, {
    setFlags: [STUDY_CAUSE_COMPLETED, 'study-cause-cross'],
  }), false);
  assert.equal(scenario.canAcceptApiEffect!(state, {
    addMemory: '苏晚晴破境后，与你重走互校批注里卡住的两处关口。',
  }), false);
  assert.equal(scenario.canAcceptApiEffect!(state, {
    npcEffects: [{
      npcId: 'npc_su',
      memory: '破境后照互校旧注，和你把卡住的两处关口重新对过。',
    }],
  }), false);

  const forged = {
    title: '伪造印证回访',
    narration: '有人试图从接口直接发放后续机会。',
    choices: [{
      label: '直接领取机会',
      outcomeText: '这条选项只应被本地拒绝。',
      effect: { setFlag: STUDY_CAUSE_READY },
    }, {
      label: '离开',
      outcomeText: '你没有领取任何东西。',
      effect: {},
    }],
  };
  const api = new ApiDriver({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'unit-test-key',
    model: 'test-model',
    fallbackToLocal: true,
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(forged) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
  const turn = await api.presentTurn(state, scenario);
  assert.equal(turn.presentation.source, 'local');
  assert.match(api.getLastNotice(), /本地专属行动/);
  assert.equal(turn.presentation.choices.some((choice) =>
    choice.effect.setFlags?.includes(STUDY_CAUSE_READY)
    || choice.effect.setFlag === STUDY_CAUSE_READY), false);
});

test('完成旧合作写入 study-closed 后，年度破境仍触发新的印证回访', async () => {
  const cases = [
    ['cross', 2, 'shared', 'use-shared-inheritance'],
    ['split', 15, 'exchange', 'exchange-notes'],
  ] as const;
  for (const [history, seed, policy, successChoice] of cases) {
    const opened = await reachCause(history, seed, policy);
    assert.ok(opened.route.includes(`companion-request:${successChoice}`));
    assert.ok(opened.pending.flags.includes('study-closed'));
    assert.equal(opened.pending.flags.includes('study-kept'), false);
    assert.ok(opened.successRealm !== undefined);
    assert.equal(opened.successBeforeReady, true);
    assert.ok(opened.pending.characters.npc_su.realmIndex > opened.successRealm);
    assert.ok(opened.pending.flags.includes(STUDY_CAUSE_READY));
    assert.deepEqual(
      opened.presentation.choices.map((choice) => choice.id),
      ['study-cause-exit', HISTORY[history].choice],
    );

    const completion = pick(opened.presentation, HISTORY[history].choice);
    assert.ok(completion);
    const beforeFlags = [...opened.pending.flags];
    const completed = applyChoice(opened.pending, completion, opened.pending.rngState, scenario);
    assert.deepEqual(
      completed.flags.filter((flag) => !beforeFlags.includes(flag)).sort(),
      [STUDY_CAUSE_COMPLETED, HISTORY[history].branch].sort(),
    );
    assert.equal(completed.flags.includes(STUDY_CAUSE_EXITED), false);
  }
});

test('明确各读各的后，npc_su 后续年度破境也不会出现印证回访', async () => {
  const separated = await reachSeparateAfterBreakthrough();
  assert.ok(separated.route.includes('inheritance-study:keep-core'));
  assert.ok(separated.route.includes('companion-request:keep-separate'));
  assert.ok(separated.state.flags.includes('study-kept'));
  assert.ok(separated.state.flags.includes('study-closed'));
  assert.equal(separated.state.flags.includes('study-returned'), false);
  assert.equal(separated.state.flags.includes('study-cross'), false);
  assert.equal(separated.state.flags.includes('study-split'), false);
  assert.equal(separated.state.flags.includes(STUDY_CAUSE_READY), false);
  assert.ok(separated.state.characters.npc_su.realmIndex > separated.separatedRealm);
  assert.equal(separated.route.some((entry) => entry.startsWith(`${STUDY_CAUSE_EVENT_ID}:`)), false);
  assert.equal(
    scenario.buildDynamicEvents!(separated.state).some((event) => event.id === STUDY_CAUSE_EVENT_ID),
    false,
  );
  assert.equal(scenario.canPresentEvent!(separated.state, STUDY_CAUSE_EVENT_ID), false);

  // 仅验证 ready 孤标边界，不用于证明可达：即使强塞 ready，没有正向合作历史也不得出现。
  const orphan = structuredClone(separated.state);
  orphan.flags.push(STUDY_CAUSE_READY);
  assert.equal(
    scenario.buildDynamicEvents!(orphan).some((event) => event.id === STUDY_CAUSE_EVENT_ID),
    false,
  );
  assert.equal(scenario.canPresentEvent!(orphan, STUDY_CAUSE_EVENT_ID), false);
});
