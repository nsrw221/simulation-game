import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { studioSlot, STUDIO_KEY } from './scenarios/studio-save.js';
import { urbanLifeRules } from './scenarios/urban-life-v1.js';
import { drawStudioPaymentEvent } from './scenarios/studio-orders.js';

const scenario = getBuiltinScenario('urban-life')!;
function trial() {
  const data = new Map<string,string>();
  let failure = '';
  const slot = studioSlot({
    getItem: key => data.get(key) ?? null,
    setItem(key,value) { if (key === failure) throw Error('full'); data.set(key,value); },
    removeItem: key => { data.delete(key); },
  });
  const read = () => slot.load().value!;
  async function ready() {
    assert.deepEqual(await slot.execute(read(),{kind:'resume'}),{ok:true});
    return read();
  }
  return {slot,read,ready,data,fail: (key:string) => {failure = key;}};
}

test('自然创办只消费一次真实机会与一月，断写不改来源局，不提前领奖',async () => {
  const {slot,read,fail,data} = trial();
  const world = createGame(scenario,'local',7,{phase1Rules:true});
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules);
  world.life!.cash = 1200;
  world.life!.commitments = ['indie-step-1','indie-step-2','indie-step-3','indie-ready'];
  Object.assign(world.characters[world.playerId].stats,{comprehension:55,spirit:45});
  world.life!.opportunities = [{id:'opp-independent',goalId:'project',stage:'independent',
    status:'offered',since:0,windowTurns:2,windowLeft:2,qualifiedWait:0,causeIds:[]}];
  const turn = await driver.presentTurn(world,scenario);
  world.pending = turn.presentation;
  world.rngState = turn.nextRngState;
  const before = structuredClone(world);
  const invalid = structuredClone(world);
  invalid.life!.cash = 799;
  assert.equal(slot.found(invalid).ok,false);
  fail(STUDIO_KEY);
  assert.equal(slot.found(world).ok,false);
  assert.equal(data.size,0);
  fail('');
  assert.deepEqual(slot.found(world),{ok:true});
  assert.equal(slot.found(world).ok,false);
  assert.deepEqual(world,before);
  const s = read();
  assert.equal(s.world.turn,1);
  assert.equal(s.world.life!.cash,400);
  assert.equal(s.world.life!.opportunities!.find(o=>o.id==='opp-independent')?.status,'resolved');
  assert.equal(s.world.status,'playing');
  assert.equal(s.rewards,undefined);
  assert.equal(s.organization.cash,700);
  assert.equal(s.organization.history.filter(h=>h.action.kind==='contribution').length,1);
});

test('直接开局接单锁定工时、资金与风险，重试不重抽，个人回合照付租金',async () => {
  const {slot,read,ready,fail,data} = trial();
  assert.deepEqual(slot.direct(42),{ok:true});
  assert.equal(slot.direct(99).ok,false);
  const start = await ready();
  assert.equal(start.world.life!.cash,400);
  assert.equal(start.organization.cash,800);
  assert.equal(slot.manage(start,'large').ok,false);
  for (const key of [STUDIO_KEY+':backup',STUDIO_KEY]) {
    fail(key);
    assert.equal(slot.manage(start,'small').ok,false);
    assert.deepEqual(read(),start);
  }
  fail('');
  assert.deepEqual(slot.manage(start,'small'),{ok:true});
  assert.equal(slot.manage(start,'small').ok,false);
  const next = read();
  assert.equal(next.world.turn,1);
  assert.equal(next.world.life!.cash,400);
  const event = drawStudioPaymentEvent({seed:42,orderId:'small-1',kind:'small'});
  assert.equal(next.organization.cash,event.outcome==='delayed'?600:1000);
  assert.deepEqual(await slot.execute(await ready(),{kind:'choose',id:'life:maintain-health'}),{ok:true});
  assert.equal(read().organization.cash,900);
  assert.equal(data.size,2);
});

test('招募次月上岗，大单工资不重复，客户延付后个人行动期间欠薪离职，后续回款清欠',async () => {
  const {slot,read,ready} = trial();
  const seed = Array.from({length:100},(_,i)=>i+1).find(seed=>
    drawStudioPaymentEvent({seed,orderId:'large-2',kind:'large'}).outcome==='delayed')!;
  assert.ok(seed);
  assert.ok(slot.direct(seed).ok);
  assert.deepEqual(slot.manage(await ready(),'hire'),{ok:true});
  assert.equal(read().organization.cash,700);
  assert.deepEqual(slot.manage(await ready(),'large'),{ok:true});
  const org = read().organization;
  assert.equal(org.cash,50);
  assert.equal(org.history.filter(h=>h.delta===-300).length,1);
  const employee = org.workers[1];
  assert.ok(employee);
  const personal = async () => slot.execute(await ready(),{kind:'choose',id:'life:steady-work'});
  assert.deepEqual(await personal(),{ok:true});
  const overdue = read().organization;
  assert.equal(overdue.cash,0);
  assert.equal(overdue.status,'arrears');
  assert.ok(!overdue.workers.includes(employee));
  assert.ok(overdue.contracts.some(c=>c.party===employee && c.remaining>0));
  assert.deepEqual(await personal(),{ok:true});
  assert.equal(read().organization.cash,450);
  assert.equal(read().organization.status,'active');
});

test('撤单不免工资与材料，破损主档恢复后同一指令复现，禁止越权经营',async () => {
  const {slot,read,ready,data} = trial();
  const seed = Array.from({length:500},(_,i)=>i+1).find(seed=>
    drawStudioPaymentEvent({seed,orderId:'large-2',kind:'large'}).outcome==='cancelled')!;
  assert.ok(slot.direct(seed).ok);
  assert.ok(slot.manage(await ready(),'hire').ok);
  const start = await ready();
  const before = data.get(STUDIO_KEY)!;
  const envelope = JSON.parse(before);
  envelope.payload.organization.authority = [];
  data.set(STUDIO_KEY,JSON.stringify(envelope));
  assert.equal(slot.manage(read(),'large').ok,false);
  data.set(STUDIO_KEY,before);
  assert.ok(slot.manage(start,'large').ok);
  const end = read();
  assert.equal(end.organization.cash,50);
  assert.equal(end.organization.contracts.some(c=>c.direction==='in'),false);
  data.set(STUDIO_KEY,'{');
  assert.deepEqual(read(),start);
  assert.ok(slot.manage(read(),'large').ok);
  assert.deepEqual(read(),end);
});

test('封存后不可退回固定合同算法，跨层续算与在世逐月租金、留用工资、欠薪离职一致',async () => {
  const {sealOrganizationArchive,settleOrganizationArchive} = await import('./core/organization-archive.js');
  const {advanceBusiness,settleStudioArchive} = await import('./scenarios/studio-business.js');
  const {slot,read,ready} = trial();
  assert.ok(slot.direct(42).ok);
  const first = read();
  const archive = sealOrganizationArchive(first.organization,first.world.runId!,0);
  assert.throws(()=>settleOrganizationArchive(archive,3));
  assert.equal(settleStudioArchive(archive,3).organization.cash,500);
  assert.ok(slot.manage(await ready(),'hire').ok);
  const start = read();
  const staffed = sealOrganizationArchive(start.organization,start.world.runId!,1);
  const expected = advanceBusiness(start.organization,5);
  const mid = settleStudioArchive(staffed,2,'direct');
  assert.deepEqual(settleStudioArchive(mid,5,'indirect').organization,expected);
  assert.deepEqual(settleStudioArchive(staffed,5).organization,expected);
  assert.deepEqual(settleStudioArchive(mid,2),mid);
  assert.deepEqual(read(),start);
});
