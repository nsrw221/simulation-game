import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { isEventEligible, LocalDriver } from './core/local-driver.js';
import { InternalEventMemoryStorage, loadGameResult, saveGame } from './core/save.js';
import { compileWorldModule } from './core/world-module.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanWorld } from './scenarios/urban.js';
import {
  URBAN_PROJECT_ADJUSTMENT_ID,
  URBAN_PROJECT_LEAD_CHOICE_ID,
  URBAN_PROJECT_SAMPLE_ID,
  createUrbanProjectTrialScenario,
  urbanProjectTrialWorld,
} from './scenarios/urban-project-trial.js';
import type { Choice, TurnPresentation, WorldState } from './core/types.js';

const scenario = createUrbanProjectTrialScenario();

// 固定种子路线只通过公开选择推进；这些偏好用来在每条比较路线中固定同一行动。
const defaultChoices: Record<string, string> = {
  'urban-dinner': 'join',
  'urban-overtime': 'stay',
  'urban-review': 'apply',
  'urban-restructure': 'stay',
  'urban-restructure-referral': 'apply-transfer',
  'urban-handover': 'take',
  'urban-project-adjustment': 'project-ticket',
  'urban-lead': 'take',
  'urban-partner': 'stay',
  'quiet-interlude': 'rest',
};

function choose(presentation: TurnPresentation, overrides: Record<string, string>): Choice {
  const eventId = presentation.eventId ?? '';
  const wanted = overrides[eventId] ?? defaultChoices[eventId];
  if (!wanted) throw new Error(`样例出现未约定的固定路线事件：${eventId}`);
  const choice = presentation.choices.find((item) => item.id === wanted);
  if (!choice) {
    throw new Error(`事件 ${eventId} 缺少选项 ${wanted}；现有 ${presentation.choices.map(item => item.id).join(',')}`);
  }
  return choice;
}

interface AdvanceOptions {
  before?: (presentation: TurnPresentation) => boolean;
  after?: (entry: string, state: WorldState) => boolean;
  maxTurns?: number;
}

interface AdvanceResult {
  state: WorldState;
  route: string[];
  stop: 'before' | 'after' | 'ended';
  presentation?: TurnPresentation;
  rngState?: number;
}

async function advance(
  initial: WorldState,
  overrides: Record<string, string>,
  options: AdvanceOptions,
): Promise<AdvanceResult> {
  const driver = new LocalDriver();
  const route: string[] = [];
  let state = initial;
  const limit = options.maxTurns ?? 60;
  for (let index = 0; index < limit; index++) {
    if (state.status !== 'playing') return { state, route, stop: 'ended' };
    const turn = await driver.presentTurn(state, scenario);
    if (options.before?.(turn.presentation)) {
      return {
        state,
        route,
        stop: 'before',
        presentation: turn.presentation,
        rngState: turn.nextRngState,
      };
    }
    const choice = choose(turn.presentation, overrides);
    const entry = `${turn.presentation.eventId ?? 'no-event'}:${choice.id}`;
    route.push(entry);
    state = applyChoice({ ...state, pending: turn.presentation }, choice, turn.nextRngState, scenario);
    if (options.after?.(entry, state)) return { state, route, stop: 'after' };
  }
  throw new Error(`固定种子路线超过 ${limit} 回合仍未停：${route.join(' | ')}`);
}

function pendingAt(initial: WorldState, eventId: string, overrides: Record<string, string> = {}) {
  return advance(initial, overrides, { before: (presentation) => presentation.eventId === eventId }).then((result) => {
    if (result.stop !== 'before' || !result.presentation || result.rngState === undefined) {
      throw new Error(`没有在预期事件 ${eventId} 前停住`);
    }
    return {
      state: {
        ...result.state,
        pending: result.presentation,
        rngState: result.rngState,
      },
      route: result.route,
      presentation: result.presentation,
    };
  });
}

function settlePending(pending: WorldState, choiceId: string): { state: WorldState; entry: string } {
  if (!pending.pending) throw new Error('缺少待选回合');
  const choice = pending.pending.choices.find((item) => item.id === choiceId);
  if (!choice) throw new Error(`待选回合缺少选项 ${choiceId}`);
  return {
    state: applyChoice(pending, choice, pending.rngState, scenario),
    entry: `${pending.pending.eventId}:${choiceId}`,
  };
}

test('都市项目样例只在内部开关下编译，且不进入注册表或改动发布卡', () => {
  const builtin = getBuiltinScenario('urban-life');
  assert.ok(builtin);
  assert.equal(builtin.eventPool.some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID), false);
  assert.equal(
    builtin.eventPool.find((event) => event.id === 'urban-handover')?.slots,
    undefined,
  );
  assert.equal(urbanWorld.eventPool.some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID), false);
  assert.equal(urbanProjectTrialWorld.eventPool.length, urbanWorld.eventPool.length + 1);
  assert.equal(urbanProjectTrialWorld.id, URBAN_PROJECT_SAMPLE_ID);
  assert.equal(getBuiltinScenario(URBAN_PROJECT_SAMPLE_ID), undefined);

  assert.throws(() => compileWorldModule(urbanProjectTrialWorld));
  const project = scenario.eventPool.find((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID);
  assert.ok(project);
  assert.deepEqual(project.condition, { op: 'hasFlag', flag: 'joined-product' });
  assert.deepEqual(project.requirement?.excludedFlags, ['laid-off', 'partner']);
  assert.equal(project.once, true);
  assert.equal(project.exitChoiceId, 'project-exit');

  const invitation = project.slots?.find((slot) => slot.id === 'project-invitation');
  assert.ok(invitation);
  assert.deepEqual(invitation.variants[0].condition, {
    op: 'all',
    nodes: [
      { op: 'npcPresent', npcId: 'npc-mentor' },
      { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 },
      { op: 'hasFlag', flag: 'proven-skill' },
      { op: 'stageGte', value: 1 },
    ],
  });
  assert.deepEqual(invitation.variants[0].extraChoices?.map((choice) => choice.id), ['lead-callback']);
  assert.equal(invitation.variants[1].fallback, true);
  assert.deepEqual(invitation.variants[1].extraChoices?.map((choice) => choice.id), ['public-handover']);

  const position = project.slots?.find((slot) => slot.id === 'project-position');
  assert.ok(position);
  assert.deepEqual(
    position.variants.map((variant) => [variant.id, variant.condition]),
    [
      ['manager', { op: 'stageGte', value: 2 }],
      ['backbone', { op: 'stageLte', value: 1 }],
    ],
  );
  assert.doesNotMatch(position.variants[1].bodyAppend ?? '', /只能/);

  const overtime = scenario.eventPool.find((event) => event.id === 'urban-overtime');
  assert.ok(overtime);
  assert.deepEqual(overtime.choices.map((choice) => choice.id), ['stay', 'leave', 'ask']);
  const independent = overtime.slots?.find((slot) => slot.id === 'independent-completion');
  assert.ok(independent);
  assert.deepEqual(independent.variants[0].condition, { op: 'notFlag', flag: 'proven-skill' });
  assert.deepEqual(independent.variants[0].extraChoices?.map((choice) => choice.id), ['solo']);

  const lead = scenario.eventPool.find((event) => event.id === 'urban-lead');
  assert.ok(lead);
  const leadRoute = lead.slots?.find((slot) => slot.id === 'project-lead-route');
  assert.ok(leadRoute);
  assert.deepEqual(leadRoute.variants[0].condition, {
    op: 'all',
    nodes: [
      { op: 'hasFlag', flag: 'callback-owner' },
      { op: 'notFlag', flag: 'project-exited' },
    ],
  });
  assert.deepEqual(
    leadRoute.variants[0].extraChoices?.map((choice) => choice.id),
    [URBAN_PROJECT_LEAD_CHOICE_ID],
  );
});

test('团建早退、原补偿路径与交接撤回都不会收到项目后续', async () => {
  const project = scenario.eventPool.find((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID);
  assert.ok(project);

  const early = await advance(
    createGame(scenario, 'local', 1),
    { 'urban-dinner': 'early' },
    { after: (entry) => entry === 'urban-restructure:stay' },
  );
  assert.deepEqual(early.route, [
    'urban-dinner:early',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure:stay',
  ]);
  assert.equal(early.state.flags.includes('networked'), false);
  assert.equal(isEventEligible(early.state, scenario, project), false);

  const compensated = await advance(
    createGame(scenario, 'local', 1),
    { 'urban-dinner': 'early', 'urban-restructure': 'accept-package' },
    { after: (entry) => entry === 'urban-restructure:accept-package' },
  );
  assert.deepEqual(compensated.route, [
    'urban-dinner:early',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure:accept-package',
  ]);
  assert.ok(compensated.state.flags.includes('laid-off'));
  assert.match(compensated.state.ending ?? '', /^【离开写字楼】/);
  assert.equal(isEventEligible(compensated.state, scenario, project), false);

  const withdrawn = await advance(
    createGame(scenario, 'local', 1),
    { 'urban-handover': 'withdraw' },
    { after: (entry) => entry === 'urban-handover:withdraw' },
  );
  assert.deepEqual(withdrawn.route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure-referral:apply-transfer',
    'urban-handover:withdraw',
  ]);
  assert.ok(withdrawn.state.flags.includes('transfer-closed'));
  assert.equal(withdrawn.state.flags.includes('joined-product'), false);
  assert.equal(isEventEligible(withdrawn.state, scenario, project), false);
});

test('项目调整的退出、担责与职位选项各有真实成本且不会直接晋级', async () => {
  const opened = await pendingAt(createGame(scenario, 'local', 1), URBAN_PROJECT_ADJUSTMENT_ID);
  assert.deepEqual(
    opened.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'lead-callback', 'project-ticket'],
  );
  assert.doesNotMatch(opened.presentation.narration, /只能/);
  const player = opened.state.characters.player;
  const beforeStats = { ...player.stats };
  const beforeRealm = player.realmIndex;

  const exitChoice = opened.presentation.choices.find((choice) => choice.id === 'project-exit');
  assert.ok(exitChoice);
  assert.doesNotMatch(exitChoice.outcomeText, /争执|冲突|矛盾/);
  const exited = settlePending(opened.state, 'project-exit');
  assert.deepEqual(exited.state.characters.player.stats, beforeStats);
  assert.equal(exited.state.characters.player.realmIndex, beforeRealm);
  assert.equal(exited.state.status, 'playing');
  assert.ok(exited.state.flags.includes('project-exited'));
  assert.equal(exited.state.flags.includes('callback-owner'), false);
  assert.equal(exited.state.flags.includes('laid-off'), false);

  const callback = settlePending(opened.state, 'lead-callback');
  assert.equal(callback.state.characters.player.stats.health, beforeStats.health - 4);
  assert.equal(callback.state.characters.player.stats.spirit, beforeStats.spirit + 2);
  assert.equal(callback.state.characters.player.realmIndex, beforeRealm);
  assert.ok(callback.state.flags.includes('callback-owner'));
  assert.equal(callback.state.flags.includes('lead'), false);
  assert.equal(callback.state.flags.includes('project-lead'), false);

  const ticket = settlePending(opened.state, 'project-ticket');
  assert.equal(ticket.state.characters.player.stats.health, beforeStats.health - 2);
  assert.equal(ticket.state.characters.player.realmIndex, beforeRealm);
  assert.ok(ticket.state.flags.includes('callback-owner'));
  assert.ok(ticket.state.flags.includes('project-ticket'));
  assert.equal(ticket.state.flags.includes('lead'), false);

  const lead = await pendingAt(ticket.state, 'urban-lead');
  const beforeLead = { ...lead.state.characters.player.stats };
  const beforeLeadRealm = lead.state.characters.player.realmIndex;
  assert.deepEqual(
    lead.presentation.choices.map((choice) => choice.id),
    ['take', 'decline', URBAN_PROJECT_LEAD_CHOICE_ID],
  );
  const promoted = settlePending(lead.state, URBAN_PROJECT_LEAD_CHOICE_ID);
  assert.equal(promoted.state.characters.player.stats.health, beforeLead.health - 2);
  assert.equal(promoted.state.characters.player.stats.spirit, beforeLead.spirit - 1);
  assert.equal(promoted.state.characters.player.stats.comprehension, beforeLead.comprehension + 3);
  assert.equal(promoted.state.characters.player.realmIndex, beforeLeadRealm + 1);
  assert.ok(promoted.state.flags.includes('lead'));
  assert.ok(promoted.state.flags.includes('project-lead'));

  const originalLead = await pendingAt(exited.state, 'urban-lead');
  assert.deepEqual(originalLead.presentation.choices.map((choice) => choice.id), ['take', 'decline']);
  const original = settlePending(originalLead.state, 'take');
  assert.equal(original.state.characters.player.realmIndex, beforeRealm + 1);
  assert.ok(original.state.flags.includes('lead'));
});

test('种子 1 独立完成方案可在好感 55 走公开交接，并与好感 58 邀请分流', async () => {
  const overtime = await pendingAt(createGame(scenario, 'local', 1), 'urban-overtime');
  assert.equal(overtime.state.characters['npc-mentor']?.affinity, 55);
  assert.deepEqual(
    overtime.presentation.choices.map((choice) => choice.id),
    ['stay', 'leave', 'ask', 'solo'],
  );
  const stayChoice = overtime.presentation.choices.find((choice) => choice.id === 'stay');
  assert.ok(stayChoice);
  assert.ok(stayChoice.effect.npcEffects?.some(
    (effect) => effect.npcId === 'npc-mentor' && effect.affinity === 3,
  ));
  const soloChoice = overtime.presentation.choices.find((choice) => choice.id === 'solo');
  assert.ok(soloChoice);
  assert.equal(soloChoice.effect.npcEffects, undefined);

  const overtimeBefore = { ...overtime.state.characters.player.stats };
  const completed = settlePending(overtime.state, 'solo');
  assert.equal(completed.state.characters['npc-mentor']?.affinity, 55);
  assert.equal(completed.state.characters.player.stats.health, overtimeBefore.health - 4);
  assert.equal(completed.state.characters.player.stats.comprehension, overtimeBefore.comprehension + 5);
  assert.equal(completed.state.characters.player.stats.mindset, overtimeBefore.mindset - 1);
  assert.ok(completed.state.flags.includes('proven-skill'));

  const publicProject = await pendingAt(completed.state, URBAN_PROJECT_ADJUSTMENT_ID, {
    'urban-overtime': 'leave',
  });
  assert.equal(publicProject.state.characters['npc-mentor']?.affinity, 55);
  assert.deepEqual(
    publicProject.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'public-handover', 'project-ticket'],
  );
  assert.match(publicProject.presentation.narration, /没有内部邀请/);
  assert.doesNotMatch(publicProject.presentation.narration, /周主管请你先带一轮客户回访/);
  assert.doesNotMatch(publicProject.presentation.narration, /只能/);

  const publicBefore = { ...publicProject.state.characters.player.stats };
  const publicHandover = settlePending(publicProject.state, 'public-handover');
  assert.equal(publicHandover.state.characters.player.stats.health, publicBefore.health - 3);
  assert.equal(publicHandover.state.characters.player.stats.spirit, publicBefore.spirit + 1);
  assert.ok(publicHandover.state.flags.includes('callback-owner'));
  assert.ok(publicHandover.state.flags.includes('public-handover'));
  assert.equal(publicHandover.state.flags.includes('lead'), false);
  assert.equal(publicHandover.state.flags.includes('project-lead'), false);

  const publicLead = await pendingAt(publicHandover.state, 'urban-lead', {
    'urban-overtime': 'leave',
  });
  assert.deepEqual(
    publicLead.presentation.choices.map((choice) => choice.id),
    ['take', 'decline', URBAN_PROJECT_LEAD_CHOICE_ID],
  );
  const publicLed = settlePending(publicLead.state, URBAN_PROJECT_LEAD_CHOICE_ID);
  assert.ok(publicLed.state.flags.includes('public-handover'));
  assert.ok(publicLed.state.flags.includes('project-lead'));

  const invitedOvertime = await pendingAt(createGame(scenario, 'local', 1), 'urban-overtime');
  const stayed = settlePending(invitedOvertime.state, 'stay');
  assert.equal(stayed.state.characters['npc-mentor']?.affinity, 58);
  const invitedProject = await pendingAt(stayed.state, URBAN_PROJECT_ADJUSTMENT_ID);
  assert.equal(invitedProject.state.characters['npc-mentor']?.affinity, 58);
  assert.deepEqual(
    invitedProject.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'lead-callback', 'project-ticket'],
  );
  assert.match(invitedProject.presentation.narration, /周主管请你先带一轮客户回访/);
  assert.doesNotMatch(invitedProject.presentation.narration, /没有内部邀请/);
  assert.doesNotMatch(invitedProject.presentation.narration, /只能/);
  const invitedBefore = { ...invitedProject.state.characters.player.stats };
  const invited = settlePending(invitedProject.state, 'lead-callback');
  assert.equal(invited.state.characters.player.stats.health, invitedBefore.health - 4);
  assert.equal(invited.state.characters.player.stats.spirit, invitedBefore.spirit + 2);
  assert.ok(invited.state.flags.includes('callback-owner'));
  assert.equal(invited.state.flags.includes('public-handover'), false);
});

test('种子 1 的责任路线可达项目带队，拒绝合伙不会强制结局', async () => {
  const led = await advance(
    createGame(scenario, 'local', 1),
    { 'urban-project-adjustment': 'lead-callback', 'urban-lead': URBAN_PROJECT_LEAD_CHOICE_ID },
    { after: (entry) => entry === `urban-lead:${URBAN_PROJECT_LEAD_CHOICE_ID}` },
  );
  assert.deepEqual(led.route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-restructure-referral:apply-transfer',
    'urban-handover:take',
    'urban-project-adjustment:lead-callback',
    'urban-lead:project-lead',
  ]);
  assert.equal(led.state.characters.player.realmIndex, 2);
  for (const flag of ['joined-product', 'callback-owner', 'lead', 'project-lead']) {
    assert.ok(led.state.flags.includes(flag), `missing ${flag}`);
  }
  assert.equal(led.state.flags.includes('project-ticket'), false);
  assert.equal(led.state.flags.includes('project-scheduler'), false);
  assert.equal(led.state.flags.includes('public-handover'), false);

  const partner = await advance(led.state, {}, {
    after: (entry) => entry === 'urban-partner:stay',
  });
  assert.deepEqual(partner.route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-partner:stay',
  ]);
  assert.equal(partner.state.status, 'playing');
  assert.equal(partner.state.ending, undefined);
  assert.equal(partner.state.flags.includes('partner'), false);
  assert.ok(partner.state.flags.includes('lead'));
  assert.deepEqual(partner.state.characters.player.stats, {
    health: 49, spirit: 48, comprehension: 61, mindset: 53,
  });
});

test('种子 3 的主管职位槽提供排期责任，不会因项目事件再晋级', async () => {
  const opened = await pendingAt(createGame(scenario, 'local', 3), URBAN_PROJECT_ADJUSTMENT_ID);
  assert.deepEqual(opened.route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-lead:take',
    'urban-restructure-referral:apply-transfer',
    'urban-handover:take',
  ]);
  assert.equal(opened.state.characters.player.realmIndex, 2);
  assert.deepEqual(
    opened.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'lead-callback', 'project-schedule'],
  );
  const before = { ...opened.state.characters.player.stats };
  const scheduled = settlePending(opened.state, 'project-schedule');
  assert.equal(scheduled.state.characters.player.stats.health, before.health - 2);
  assert.equal(scheduled.state.characters.player.realmIndex, 2);
  assert.ok(scheduled.state.flags.includes('callback-owner'));
  assert.ok(scheduled.state.flags.includes('project-scheduler'));
  assert.equal(scheduled.state.flags.includes('laid-off'), false);
});

test('内部项目待选回合可经 InternalEventMemoryStorage 无损存读', async () => {
  const opened = await pendingAt(createGame(scenario, 'local', 1), URBAN_PROJECT_ADJUSTMENT_ID);
  const storage = new InternalEventMemoryStorage();
  const key = 'urban-project-trial';
  assert.equal(saveGame(storage, key, opened.state).ok, true);
  const loaded = loadGameResult(storage, key);
  assert.equal(loaded.status, 'ok');
  const restored = loaded.value;
  assert.ok(restored);
  assert.deepEqual(restored.pending, opened.state.pending);
  assert.equal(restored.rngState, opened.state.rngState);
  assert.deepEqual(restored.worldSnapshot, opened.state.worldSnapshot);

  const settled = settlePending(restored, 'project-ticket');
  assert.ok(settled.state.flags.includes('callback-owner'));
  assert.ok(settled.state.flags.includes('project-ticket'));
});
