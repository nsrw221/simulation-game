import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, attemptBreakthrough, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { applySocialImpact, getSocialStanding } from './core/society.js';
import { checkHiddenEnding, checkRequirement } from './core/world-rules.js';
import { evaluateEnding } from './core/ranking.js';
import type { Choice, Scenario, TurnPresentation, WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function byId(choices: Choice[]): Map<string, Choice> {
  return new Map(choices.map((choice) => [choice.id, choice]));
}

function choiceFor(
  worldId: string,
  state: WorldState,
  presentation: TurnPresentation,
  overrides: Record<string, string> = {},
): Choice {
  const eventId = presentation.eventId ?? '';
  const choices = byId(presentation.choices);
  const override = overrides[eventId];
  if (override) {
    const chosen = choices.get(override);
    if (chosen) return chosen;
    throw new Error(`missing overridden choice ${eventId}:${override}`);
  }
  const player = state.characters[state.playerId];
  if (worldId === 'urban-life') {
    const id = ({
      'urban-overtime': 'stay',
      'urban-dinner': 'join',
      'urban-review': 'apply',
      'urban-lead': 'take',
      'urban-partner': 'accept',
      'urban-restructure': 'stay',
      'urban-restructure-referral': 'stay',
      'quiet-interlude': 'rest',
    } as Record<string, string>)[eventId];
    const chosen = id ? choices.get(id) : undefined;
    if (chosen) return chosen;
  } else if (worldId === 'fantasy-adventure') {
    if (eventId === 'fantasy-patrol') {
      const chosen = player.stats.comprehension < 50 ? choices.get('track') : choices.get('report');
      if (chosen) return chosen;
    } else if (eventId === 'fantasy-ruins') {
      const chosen = player.stats.comprehension < 50 ? choices.get('enter') : choices.get('mark');
      if (chosen) return chosen;
    } else {
      const id = ({
        'fantasy-trial': 'pass',
        'fantasy-captain': 'accept',
        'fantasy-legend': 'lead',
        'fantasy-oath-break': 'refuse',
        'fantasy-loot-disposition': 'keep',
        'fantasy-loot-held': 'present',
        'fantasy-loot-gone': 'recall',
        'quiet-interlude': 'rest',
      } as Record<string, string>)[eventId];
      const chosen = id ? choices.get(id) : undefined;
      if (chosen) return chosen;
    }
  }
  throw new Error(`unexpected event/choice in ${worldId}: ${eventId}`);
}

async function playNormalRoute(
  worldId: string,
  seed: number,
  overrides: Record<string, string> = {},
  maxTurns = 100,
) {
  const scenario = getBuiltinScenario(worldId);
  assert.ok(scenario, `missing builtin ${worldId}`);
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', seed);
  const route: string[] = [];

  while (state.status === 'playing' && route.length < maxTurns) {
    const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
    const choice = choiceFor(worldId, state, presentation, overrides);
    route.push(`${presentation.eventId ?? 'no-event'}:${choice.id}`);
    state = applyChoice(state, choice, nextRngState, scenario);
  }
  return { state, route, scenario };
}

test('[CONTRACT] cultivation breakthrough success increments stage and applies exact stat/lifespan changes', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  const result = attemptBreakthrough(state, cultivationScenario);

  assert.equal(result.success, true);
  assert.equal(result.state.characters.player.realmIndex, 1);
  assert.deepEqual(result.state.characters.player.stats, {
    health: 100, spirit: 0, comprehension: 50, mindset: 50,
  });
  assert.equal(result.state.characters.player.lifespan, 110);
  assert.match(result.state.log.at(-1)?.text ?? '', /突破成功.*炼气.*寿元/);
  assert.equal(result.state.month, 1);
  assert.equal(result.state.turn, 0);
  assert.deepEqual(state.characters.player.stats, {
    health: 80, spirit: 30, comprehension: 50, mindset: 50,
  });
});

test('[CONTRACT] cultivation breakthrough failure consumes spirit and applies exact penalties', () => {
  const state = createGame(cultivationScenario, 'local', 2);
  const result = attemptBreakthrough(state, cultivationScenario);

  assert.equal(result.success, false);
  assert.equal(result.state.characters.player.realmIndex, 0);
  assert.deepEqual(result.state.characters.player.stats, {
    health: 65, spirit: 0, comprehension: 50, mindset: 45,
  });
  assert.equal(result.state.characters.player.lifespan, 80);
  assert.match(result.state.log.at(-1)?.text ?? '', /突破失败.*灵气反噬/);
  assert.equal(state.characters.player.stats.health, 80);
});

test('[CONTRACT] setStage changes the stored growth index', () => {
  const scenario = getBuiltinScenario('urban-life');
  assert.ok(scenario);
  let state = createGame(scenario, 'local', 1);
  state = applyChoice(state, {
    id: 'set-stage-check',
    label: '直接推进阶段',
    outcomeText: '阶段发生了变化。',
    effect: { setStage: 2 },
  }, state.rngState, scenario);

  assert.equal(state.characters.player.realmIndex, 2);
  assert.equal(state.status, 'playing');
  assert.deepEqual(state.timeline.at(-1)?.deltas, [{ key: 'stage', label: '成长阶段', delta: 2 }]);
});

test('[LEGACY] a minRealm event is hidden at the initial stage and available after a legitimate breakthrough', async () => {
  const gated = {
    id: 'stage-gated',
    title: '阶段事件',
    narration: '只有更高阶段才会遇到的事件。',
    weight: 1,
    minRealm: 1,
    choices: [
      { id: 'go', label: '前进', outcomeText: '你向前走了一步。', effect: {} },
      { id: 'stop', label: '停下', outcomeText: '你停下来观察。', effect: {} },
    ],
  };
  const scenario: Scenario = {
    ...cultivationScenario, eventPool: [gated],
    buildDynamicEvents: undefined, resolveDynamicEvent: undefined,
  };
  const driver = new LocalDriver();
  const initial = createGame(scenario, 'local', 1);

  const before = await driver.presentTurn(initial, scenario);
  assert.equal(before.presentation.eventId, 'quiet-interlude');
  const advanced = attemptBreakthrough(initial, scenario);
  assert.equal(advanced.success, true);
  const after = await driver.presentTurn(advanced.state, scenario);
  assert.equal(after.presentation.eventId, 'stage-gated');
});

test('[LEGACY] non-cultivation stage index still controls the social impact multiplier', () => {
  const scenario = getBuiltinScenario('urban-life');
  assert.ok(scenario);
  let state = createGame(scenario, 'local', 1);
  state = applyChoice(state, {
    id: 'set-stage-social',
    label: '阶段推进',
    outcomeText: '你进入了下一阶段。',
    effect: { setStage: 2 },
  }, state.rngState, scenario);

  const standing = getSocialStanding(state, scenario);
  assert.equal(standing.name, '管理层');
  assert.ok(Math.abs(standing.multiplier - 40 / 9) < 1e-12);
  const impact = applySocialImpact(state, scenario, { stability: 9 });
  assert.equal(state.society?.stability, 90);
  assert.equal(impact?.rankIndex, 2);
  assert.equal(impact?.changes.stability, 40);
});

test('[LEGACY] fixed ending input yields the exact current score, rank and title', () => {
  const state = createGame(cultivationScenario, 'local', 42);
  const player = state.characters.player;
  player.realmIndex = 5;
  player.stats = { health: 90, spirit: 90, comprehension: 90, mindset: 90 };
  state.ending = '【飞升】历经多年，登临化神。';
  state.status = 'ended';

  assert.deepEqual(evaluateEnding(state, cultivationScenario), {
    rank: 'S',
    score: 995,
    title: '肉身成圣·大罗金仙',
    reason: '登临至高',
  });
});

test('[CONTRACT] hidden endings are not met by any built-in world at its initial state', () => {
  for (const id of ['cultivation', 'urban-life', 'fantasy-adventure']) {
    const scenario = getBuiltinScenario(id);
    assert.ok(scenario);
    const state = createGame(scenario, 'local', 1);
    assert.equal(checkHiddenEnding(state, scenario), null, `${id} initial hidden ending`);
    for (const branch of scenario.hiddenBranches?.filter((item) => item.ending === 'immediate') ?? []) {
      assert.equal(checkRequirement(state, branch.requirement).ok, false, `${id}:${branch.id}`);
    }
  }
});

test('[LEGACY] urban-life normal route reaches the partner ending through legal local events', async () => {
  const { state, route, scenario } = await playNormalRoute('urban-life', 1);
  assert.deepEqual(route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure-referral:stay',
    'urban-lead:take',
    'urban-overtime:stay',
    'urban-partner:accept',
  ]);
  assert.equal(state.status, 'ended');
  assert.match(state.ending ?? '', /^【合伙人之路】/);
  assert.equal(state.characters.player.realmIndex, 3);
  assert.deepEqual(state.characters.player.stats, {
    health: 55, spirit: 45, comprehension: 60, mindset: 54,
  });
  assert.deepEqual(state.flags.filter((flag) => flag.startsWith('secret:')), ['secret:urban-partner-ending']);
  assert.equal(scenario.id, 'urban-life');
});

test('[CONTRACT] urban-life networking unlocks a transfer and handover through legal local events', async () => {
  const { state, route } = await playNormalRoute('urban-life', 1, {
    'urban-restructure-referral': 'apply-transfer',
    'urban-handover': 'take',
  });
  assert.deepEqual(route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure-referral:apply-transfer',
    'urban-handover:take',
    'urban-dinner:join',
    'urban-lead:take',
    'urban-overtime:stay',
    'urban-partner:accept',
  ]);
  assert.equal(state.status, 'ended');
  assert.match(state.ending ?? '', /^【合伙人之路】/);
  assert.deepEqual(state.characters.player.stats, {
    health: 50, spirit: 51, comprehension: 60, mindset: 56,
  });
  for (const flag of ['networked', 'restructure-done', 'transfer-applied', 'transfer-closed', 'joined-product']) {
    assert.ok(state.flags.includes(flag), `missing ${flag}`);
  }
  assert.ok(state.characters.player.memory.some((entry) => entry.includes('通过团建认识的林岚')));
  assert.ok(state.characters.player.memory.some((entry) => entry.includes('转到产品组')));
  assert.equal(route.filter((entry) => entry.startsWith('urban-restructure')).length, 1);
});

test('[CONTRACT] urban-life without networking keeps the ordinary restructure route', async () => {
  const { state, route } = await playNormalRoute('urban-life', 1, {
    'urban-dinner': 'early',
  }, 4);
  assert.deepEqual(route, [
    'urban-dinner:early',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure:stay',
  ]);
  assert.equal(state.status, 'playing');
  assert.equal(state.flags.includes('networked'), false);
  assert.equal(state.flags.includes('restructure-done'), true);
  assert.equal(state.flags.includes('transfer-applied'), false);
  assert.equal(route.some((entry) => entry.startsWith('urban-handover')), false);
});

test('[LEGACY] fantasy-adventure normal route reaches the captain ending through legal local events', async () => {
  const { state, route, scenario } = await playNormalRoute('fantasy-adventure', 1);
  assert.deepEqual(route, [
    'fantasy-patrol:track',
    'fantasy-ruins:enter',
    'fantasy-loot-disposition:keep',
    'fantasy-loot-held:present',
    'fantasy-trial:pass',
    'fantasy-captain:accept',
    'fantasy-oath-break:refuse',
    'fantasy-patrol:track',
    'quiet-interlude:rest',
    'fantasy-patrol:report',
    'quiet-interlude:rest',
    'fantasy-patrol:report',
    'fantasy-legend:lead',
  ]);
  assert.equal(route.filter((entry) => entry.startsWith('fantasy-loot-disposition:')).length, 1);
  assert.equal(route.filter((entry) => entry.startsWith('fantasy-loot-held:')).length, 1);
  assert.equal(route.some((entry) => entry.startsWith('fantasy-loot-gone:')), false);
  assert.equal(state.status, 'ended');
  assert.match(state.ending ?? '', /^【佣兵团的旗帜】/);
  assert.equal(state.characters.player.realmIndex, 3);
  assert.deepEqual(state.characters.player.stats, {
    health: 71, spirit: 52, comprehension: 53, mindset: 60,
  });
  assert.deepEqual(state.flags.filter((flag) => flag.startsWith('secret:')), ['secret:fantasy-captain-ending']);
  assert.equal(scenario.id, 'fantasy-adventure');
});
