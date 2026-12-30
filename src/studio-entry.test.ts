import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame } from './core/engine.js';
import { decodeOrganization } from './core/organization.js';
import { opportunityOpen } from './core/life-opportunity.js';
import { compileWorldModule } from './core/world-module.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanWorld } from './scenarios/urban.js';
import {
  STUDIO_DIRECT_CASH,
  STUDIO_FOUNDING_CAPITAL,
  STUDIO_RENT,
  canFoundStudio,
  canStartStudioDirect,
  createStudioOrganizationTemplate,
  planStudioDirectStart,
  planStudioFounding,
} from './scenarios/studio-entry.js';

function freshWorld(): WorldState {
  return createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true });
}

function eligibleFounding(cash = 1200): WorldState {
  const world = freshWorld();
  world.life!.cash = cash;
  world.life!.commitments = ['indie-step-1', 'indie-step-2', 'indie-step-3', 'indie-ready'];
  world.characters[world.playerId].stats.comprehension = 55;
  world.characters[world.playerId].stats.spirit = 45;
  world.life!.opportunities = [{
    id: 'opp-independent', goalId: 'project', stage: 'independent', status: 'offered',
    since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 0, causeIds: [],
  }];
  return world;
}

test('直接开局与自然创业共用空组织模板、首期月租100与800出资', () => {
  assert.equal(STUDIO_DIRECT_CASH, 1200);
  assert.equal(STUDIO_FOUNDING_CAPITAL, 800);
  assert.equal(STUDIO_RENT, 100);

  const template = createStudioOrganizationTemplate('owner-a', 14);
  assert.deepEqual(template, {
    id: 'studio', version: 1, rules: 'studio-1', settledMonth: 14, owner: 'owner-a',
    workers: ['owner-a'], authority: [], cash: 0, resources: {}, history: [],
    contracts: [{ id: 'rent', party: 'landlord', direction: 'out', due: 15, remaining: 100 }],
    status: 'active',
  });
  assert.ok(decodeOrganization(template));
  assert.throws(() => createStudioOrganizationTemplate('', 0));
  assert.throws(() => createStudioOrganizationTemplate('owner', -1));

  const directWorld = freshWorld();
  const directCheck = canStartStudioDirect(directWorld);
  assert.deepEqual(directCheck, { ok: true });
  const directBefore = structuredClone(directWorld);
  const direct = planStudioDirectStart(directWorld);
  assert.equal(direct.ok, true);
  assert.ok(direct.plan);
  const directPlan = direct.plan!;
  assert.equal(directPlan.kind, 'direct');
  assert.equal(directPlan.ownerId, directWorld.playerId);
  assert.equal(directPlan.runId, directWorld.runId);
  assert.equal(directPlan.settledMonth, 0);
  assert.equal(directPlan.personalCashBeforeFunding, 1200);
  assert.equal(directPlan.personalCashAfterFunding, 400);
  assert.equal(directPlan.funding, 800);
  assert.equal(directPlan.opportunityId, undefined);
  assert.equal(directPlan.organization.version, 1);
  assert.equal(directPlan.organization.rules, 'studio-1');
  assert.equal(directPlan.organization.owner, directWorld.playerId);
  assert.deepEqual(directPlan.organization.workers, [directWorld.playerId]);
  assert.deepEqual(directPlan.organization.authority, []);
  assert.equal(directPlan.organization.cash, 800);
  assert.deepEqual(directPlan.organization.resources, {});
  assert.deepEqual(directPlan.organization.contracts, [
    { id: 'rent', party: 'landlord', direction: 'out', due: 1, remaining: 100 },
  ]);
  assert.equal(directPlan.organization.history.length, 1);
  assert.equal(directPlan.organization.history[0].action.kind, 'contribution');
  assert.equal(directPlan.organization.history[0].delta, 800);
  assert.equal(directPlan.organization.history[0].month, 0);
  assert.ok(decodeOrganization(directPlan.organization));
  assert.deepEqual(directWorld, directBefore);
  assert.equal(directWorld.life!.cash, 0, '计划不直接扣钱');

  const foundingWorld = eligibleFounding(1200);
  const foundingBefore = structuredClone(foundingWorld);
  assert.deepEqual(canFoundStudio(foundingWorld), { ok: true });
  const founding = planStudioFounding(foundingWorld);
  assert.equal(founding.ok, true);
  assert.ok(founding.plan);
  const foundingPlan = founding.plan!;
  assert.equal(foundingPlan.kind, 'founding');
  assert.equal(foundingPlan.personalCashBeforeFunding, 1200);
  assert.equal(foundingPlan.personalCashAfterFunding, 400);
  assert.equal(foundingPlan.funding, 800);
  assert.equal(foundingPlan.opportunityId, 'opp-independent');
  assert.deepEqual(foundingPlan.organization, directPlan.organization,
    '两入口共用同一空组织模板、出资与首期月租');
  assert.deepEqual(foundingWorld, foundingBefore);
  assert.equal(foundingWorld.life!.cash, 1200, '计划不直接扣钱');
  assert.equal(foundingWorld.status, 'playing');
  assert.equal(foundingWorld.ending, undefined);
  assert.deepEqual(foundingWorld.life!.outcomes, []);
  assert.ok(opportunityOpen(foundingWorld, 'opp-independent'),
    '计划不消费原独立机会，由应用方处理');

  const minimum = planStudioFounding(eligibleFounding(800));
  assert.equal(minimum.ok, true);
  assert.equal(minimum.plan!.personalCashAfterFunding, 0);
});

test('拒绝外部卡、非本地、旧契约、错局与已推进的新局', () => {
  const external = createGame(compileWorldModule(urbanWorld), 'local', 7, { phase1Rules: true });
  assert.notEqual(external.version, 6);
  assert.equal(canStartStudioDirect(external).ok, false);
  assert.equal(planStudioDirectStart(external).ok, false);
  assert.equal(canFoundStudio(external).ok, false);
  assert.equal(planStudioFounding(external).ok, false);

  const apiWorld = freshWorld();
  apiWorld.mode = 'api';
  assert.equal(planStudioDirectStart(apiWorld).ok, false);
  assert.equal(planStudioFounding(apiWorld).ok, false);

  const legacy = freshWorld();
  (legacy.life as { contract: number }).contract = 1;
  assert.equal(planStudioDirectStart(legacy).ok, false);

  const ended = eligibleFounding();
  ended.status = 'ended';
  assert.equal(planStudioFounding(ended).ok, false);
  assert.equal(planStudioDirectStart(ended).ok, false);

  const noRun = freshWorld();
  delete noRun.runId;
  assert.equal(planStudioDirectStart(noRun).ok, false);

  const progressed = freshWorld();
  progressed.turn = 1;
  assert.equal(planStudioDirectStart(progressed).ok, false,
    '直接入口只给尚未推进的新局');

  const wrongWorld = freshWorld();
  wrongWorld.scenarioId = 'custom-world';
  assert.equal(planStudioDirectStart(wrongWorld).ok, false);
  assert.equal(planStudioFounding(wrongWorld).ok, false);

  const noSnapshot = freshWorld();
  noSnapshot.worldSnapshot = undefined;
  assert.equal(planStudioDirectStart(noSnapshot).ok, false);
});

test('自然创业逐项复用原独立机会门槛并拒绝未开放或不满足者', () => {
  const cases: Array<[string, (world: WorldState) => void]> = [
    ['现金低于800', w => { w.life!.cash = 799; }],
    ['专业低于55', w => { w.characters[w.playerId].stats.comprehension = 54; }],
    ['人脉低于45', w => { w.characters[w.playerId].stats.spirit = 44; }],
    ['未完成三次准备', w => { w.life!.commitments = w.life!.commitments.filter(id => id !== 'indie-ready'); }],
    ['已走独立', w => { w.life!.commitments.push('independent'); }],
    ['已安顿', w => { w.life!.commitments.push('settled'); }],
    ['独立机会缺失', w => { w.life!.opportunities = []; }],
    ['独立机会已拒绝', w => { w.life!.opportunities![0]!.status = 'declined'; }],
    ['独立机会资格等待中', w => {
      w.life!.opportunities![0]!.status = 'qualifying';
      w.life!.opportunities![0]!.windowLeft = 0;
    }],
    ['独立机会窗口耗尽', w => { w.life!.opportunities![0]!.windowLeft = 0; }],
  ];
  for (const [name, mutate] of cases) {
    const world = eligibleFounding(1200);
    mutate(world);
    assert.equal(canFoundStudio(world).ok, false, name);
    assert.equal(planStudioFounding(world).ok, false, name);
  }
});
