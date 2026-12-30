import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { studioSlot, STUDIO_KEY, type StudioSnapshot, contribute, syncMonth, choosePersonal } from './scenarios/studio-save.js';

function fixture() {
  const world = createGame(getBuiltinScenario('urban-life')!, 'local', 42, { phase1Rules: true });
  world.life!.cash = 1200;
  const data = new Map([['simulation-game:save:v1','untouched']]);
  let fail = '';
  const slot = studioSlot({
    getItem: k => data.get(k) ?? null,
    setItem(k,v) { if (fail === k) throw Error('disk full'); data.set(k,v); },
    removeItem: k => { data.delete(k); },
  });
  const start: StudioSnapshot = { version: 1, revision: 0, world, organization: {
    id: 'studio', version: 1, rules: 'studio-1', settledMonth: 0, owner: world.playerId,
    workers: [world.playerId], authority: [], cash: 0, resources: {}, history: [],
    contracts: [{ id: 'rent', party: 'landlord', direction: 'out', due: 1, remaining: 100 }], status: 'active',
  }};
  return {slot, data, start, failAt: (key: string) => { fail = key; }};
}

test('试验槽双账断写不扣钱，按原版本重试只注资一次，正式档隔离', () => {
  const { slot, data, start, failAt } = fixture();
  assert.ok(slot.save(null, start).ok);
  const next = contribute(start, 800);
  assert.equal(start.world.life!.cash, 1200);
  for (const key of [STUDIO_KEY + ':backup', STUDIO_KEY]) {
    failAt(key);
    assert.equal(slot.save(start,next).ok, false);
    assert.equal(slot.load().value!.world.life!.cash, 1200);
    assert.equal(slot.load().value!.organization.cash, 0);
  }
  failAt('');
  assert.ok(slot.save(start,next).ok);
  assert.equal(slot.save(start,next).ok, false);
  assert.equal(slot.load().value!.world.life!.cash, 400);
  assert.equal(slot.load().value!.organization.cash, 800);
  assert.equal(data.get('simulation-game:save:v1'), 'untouched');
  assert.throws(() => contribute(next,401));
  assert.throws(() => contribute(next,-10));
  data.set(STUDIO_KEY, 'broken');
  assert.equal(slot.load().source, 'backup');
  assert.equal(slot.load().value!.organization.cash,0);
});

test('未知契约或快照版本受保护，不从旧备份静默覆盖', () => {
  for (const field of ['version','contract','rules','envelope']) {
    const { slot, data, start } = fixture();
    assert.ok(slot.save(null,start).ok);
    const next = contribute(start,800);
    assert.ok(slot.save(start,next).ok);
    const raw = JSON.parse(data.get(STUDIO_KEY)!);
    if (field === 'version') raw.payload.version++;
    if (field === 'rules') raw.payload.organization.rules = 'future';
    if (field === 'contract') raw.payload.world.life.contract++;
    if (field === 'envelope') raw.envelopeVersion++;
    data.set(STUDIO_KEY, JSON.stringify(raw));
    assert.equal(slot.load().status,'unsupported');
    assert.equal(slot.save(start,next).ok,false);
    assert.equal(data.get(STUDIO_KEY),JSON.stringify(raw));
  }
});

test('试验槽拒绝旧档混配、篡改历史、未同步的组织时钟', () => {
  const {slot,start} = fixture();
  assert.ok(slot.save(null,start).ok);
  const bad = contribute(start,800);
  bad.organization.history[0].id = 'fake';
  assert.equal(slot.save(start,bad).ok,false);
  const stale = contribute(start,800);
  stale.world.month = 2;
  assert.equal(slot.save(start,stale).ok,false);
  const wrong = contribute(start,800);
  wrong.world.life!.catalog = 'urban-v1';
  assert.equal(slot.save(start,wrong).ok,false);
});

test('世界日期驱动月结，周内不结，跨季与逐月一致，重载不重扣', async () => {
  const {slot,start} = fixture();
  await prepare(start);
  start.world.timeUnit = 'quarter';
  const funded = contribute(start,800);
  const weekly = syncMonth(funded,{ ...funded.world, week: 2 });
  assert.equal(weekly.organization.cash,800);
  const quarter = choosePersonal(funded,'life:maintain-health');
  let monthly = funded;
  for (const month of [2,3,4]) monthly = syncMonth(monthly,{ ...monthly.world,month });
  assert.deepEqual(quarter.organization,monthly.organization);
  assert.equal(quarter.organization.cash,700);
  assert.ok(slot.save(null,start).ok);
  assert.ok(slot.save(start,funded).ok);
  assert.ok(slot.save(funded,quarter).ok);
  const loaded = slot.load().value!;
  assert.deepEqual(syncMonth(loaded,loaded.world).organization,quarter.organization);
});

async function prepare(start: StudioSnapshot) {
  const { LocalDriver } = await import('./core/local-driver.js');
  const { urbanLifeRules } = await import('./scenarios/urban-life-v1.js');
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules);
  const result = await driver.presentTurn(start.world,getBuiltinScenario('urban-life')!);
  start.world.pending = result.presentation;
  start.world.rngState = result.nextRngState;
}

test('跨回合旧世界不可撤销注资，个人结算从最新双账修订重放', async () => {
  const {slot,start} = fixture();
  await prepare(start);
  assert.ok(slot.save(null,start).ok);
  const funded = contribute(start,800);
  assert.ok(slot.save(start,funded).ok);
  const stale = choosePersonal(start,'life:maintain-health');
  assert.equal(slot.save(funded,syncMonth(funded,stale.world)).ok,false);
  const next = choosePersonal(funded,'life:maintain-health');
  assert.ok(slot.save(funded,next).ok);
  assert.equal(slot.load().value!.world.life!.cash,350);
  assert.equal(slot.load().value!.organization.cash,700);
});

test('真实都市待选只做个人行动，月界照付组织租金，刷新不重复', async () => {
  const { LocalDriver } = await import('./core/local-driver.js');
  const { settleLifeCommand } = await import('./core/life-runtime.js');
  const { urbanLifeRules } = await import('./scenarios/urban-life-v1.js');
  const {slot,start} = fixture();
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules);
  const scenario = getBuiltinScenario('urban-life')!;
  const {presentation,nextRngState} = await driver.presentTurn(start.world,scenario);
  start.world.pending = presentation;
  start.world.rngState = nextRngState;
  start.organization.cash = 150;
  assert.ok(slot.save(null,start).ok);
  const loaded = slot.load().value!;
  const world = loaded.world;
  const result = settleLifeCommand(world,urbanLifeRules,{
    runId: world.runId!, turn: world.turn, eventId: world.pending!.eventId!, choiceId:'life:maintain-health',
  },scenario);
  assert.ok(result.ok);
  urbanLifeRules.afterTurn?.(result.state);
  const next = syncMonth(loaded,result.state);
  assert.ok(slot.save(loaded,next).ok);
  assert.equal(slot.save(loaded,next).ok,false);
  const recovered = slot.load().value!;
  assert.equal(recovered.world.month,2);
  assert.equal(recovered.world.life!.cash,1150);
  assert.equal(recovered.organization.cash,50);
  assert.equal(recovered.organization.history.length,1);
});

test('组织入账缺少相应个人出资时拒绝整包写入', () => {
  const {slot,start} = fixture();
  assert.ok(slot.save(null,start).ok);
  const forged = contribute(start,800);
  forged.world.life!.cash = 1200;
  assert.equal(slot.save(start,forged).ok,false);
  const extra = contribute(start,800);
  extra.organization.cash++;
  assert.equal(slot.save(start,extra).ok,false);
});

test('注资后旧世界不能借同回合刷新撤销个人扣款', () => {
  const {slot,start} = fixture();
  const funded = contribute(start,800);
  assert.ok(slot.save(null,start).ok);
  assert.ok(slot.save(start,funded).ok);
  assert.equal(slot.save(funded,syncMonth(funded,start.world)).ok,false);
  assert.equal(slot.load().value!.world.life!.cash,400);
  assert.equal(slot.load().value!.organization.cash,800);
  assert.ok(slot.save(funded,syncMonth(funded,funded.world)).ok);
});

test('试验会话连续个人行动与普通事件，待选刷新不重抽，组织只结一次', async () => {
  const {slot,start,data} = fixture();
  start.organization.cash = 300;
  assert.ok(slot.save(null,start).ok);
  assert.ok((await slot.execute(start,{kind:'resume'})).ok);
  const first = slot.load().value!;
  assert.ok(first.world.pending);
  const saved = new Map(data);
  assert.ok((await slot.execute(first,{kind:'resume'})).ok);
  assert.deepEqual(data,saved);
  assert.ok((await slot.execute(first,{kind:'choose',id:'life:maintain-health'})).ok);
  const second = slot.load().value!;
  assert.equal(second.world.turn,1);
  assert.equal(second.world.life!.cash,1150);
  assert.equal(second.organization.cash,200);
  const event = second.world.pending!.choices.find(c=>!c.id.startsWith('life:'))!;
  assert.ok((await slot.execute(second,{kind:'choose',id:event.id})).ok);
  const third = slot.load().value!;
  assert.equal(third.world.turn,2);
  assert.ok(third.world.pending);
  assert.equal(third.organization.cash,200);
  assert.equal(third.organization.history.length,1);
  assert.equal(data.get('simulation-game:save:v1'),'untouched');
});

test('试验会话拒绝过期并发及非法选项，断写保留待选和随机状态', async () => {
  const {slot,start,data,failAt} = fixture();
  assert.ok(slot.save(null,start).ok);
  assert.ok((await slot.execute(start,{kind:'resume'})).ok);
  const before = slot.load().value!;
  const action = {kind:'choose',id:'life:maintain-health'} as const;
  const saved = new Map(data);
  assert.equal((await slot.execute(before,{kind:'choose',id:'unknown'})).ok,false);
  assert.deepEqual(data,saved);
  failAt(STUDIO_KEY);
  assert.equal((await slot.execute(before,action)).ok,false);
  assert.deepEqual(slot.load().value,before);
  failAt('');
  const results = await Promise.all([slot.execute(before,action),slot.execute(before,action)]);
  assert.equal(results.filter(r=>r.ok).length,1);
  assert.equal(slot.load().value!.world.life!.cash,1150);
  assert.equal((await slot.execute(before,action)).ok,false);
});

test('自由行动和看海共用月界，来回切换不收费', async () => {
  const {slot,start} = fixture();
  start.organization.cash = 200;
  assert.ok(slot.save(null,start).ok);
  assert.ok((await slot.execute(start,{kind:'resume'})).ok);
  assert.ok((await slot.execute(slot.load().value!,{kind:'action',text:'休息'})).ok);
  const after = slot.load().value!;
  assert.equal(after.world.turn,1);
  assert.equal(after.organization.cash,100);
  assert.deepEqual(await slot.execute(after,{kind:'auto',enabled:true}),{ok:true});
  const auto = slot.load().value!;
  assert.equal(auto.organization.settledMonth,1);
  assert.equal((await slot.execute(auto,{kind:'choose',id:'life:maintain-health'})).ok,false);
  assert.ok((await slot.execute(auto,{kind:'step'})).ok);
  const second = slot.load().value!;
  assert.equal(second.organization.settledMonth,2);
  assert.ok((await slot.execute(second,{kind:'auto',enabled:false})).ok);
  assert.equal(slot.load().value!.organization.cash,100);
  assert.ok(slot.load().value!.world.pending);
});

test('注资后按原事件更新可选行动，不重抽，下回合仍可行动', async () => {
  const {slot,start} = fixture();
  assert.ok(slot.save(null,start).ok);
  assert.ok((await slot.execute(start,{kind:'resume'})).ok);
  const before = slot.load().value!;
  const funded = contribute(before,1190);
  assert.ok(slot.save(before,funded).ok);
  const current = slot.load().value!;
  assert.equal(current.world.rngState,before.world.rngState);
  assert.equal(current.world.pending!.eventId,before.world.pending!.eventId);
  assert.ok(!current.world.pending!.choices.some(c=>c.id==='life:maintain-health'));
  assert.deepEqual(await slot.execute(current,{kind:'choose',id:'life:steady-work'}),{ok:true});
});

test('跨年寿终同包封存与试验奖励，断写可重试，领取与恢复不污染正式档', async () => {
  const {slot,start,data,failAt} = fixture();
  const player = start.world.characters[start.world.playerId];
  player.age = player.lifespan - 1;
  start.world.month = 12;
  start.organization.settledMonth = 11;
  start.organization.contracts[0].due = 12;
  assert.ok(slot.save(null,start).ok);
  assert.deepEqual(await slot.execute(start,{kind:'resume'}),{ok:true});
  const before = slot.load().value!;
  const command = {kind:'choose',id:'life:steady-work'} as const;
  for (const key of [STUDIO_KEY + ':backup',STUDIO_KEY]) {
    failAt(key);
    assert.equal((await slot.execute(before,command)).ok,false);
    assert.deepEqual(slot.load().value,before);
  }
  failAt('');
  assert.deepEqual(await slot.execute(before,command),{ok:true});
  const end = slot.load().value!;
  assert.equal(end.world.status,'ended');
  assert.equal(end.archive!.settledMonth,12);
  assert.deepEqual(end.archive!.organization,end.organization);
  assert.equal(end.archive!.organization.contracts[0].remaining,100);
  assert.equal((await slot.execute(before,command)).ok,false);
  const reward = end.rewards!.pendingRewards![0];
  assert.equal(reward.status,'ready');
  const ids = reward.candidateIds.slice(0,reward.pickCount);
  assert.equal(slot.claim(end,['invalid']).ok,false);
  failAt(STUDIO_KEY);
  assert.equal(slot.claim(end,ids).ok,false);
  assert.deepEqual(slot.load().value,end);
  failAt('');
  assert.ok(slot.claim(end,ids).ok);
  const received = slot.load().value!;
  assert.deepEqual(received.rewards!.claimedRunIds,[end.world.runId]);
  assert.equal(slot.claim(end,ids).ok,false);
  assert.equal(slot.claim(received,ids).ok,false);
  assert.equal(data.get('simulation-game:save:v1'),'untouched');
  assert.equal(data.size,3);
  const raw = JSON.parse(data.get(STUDIO_KEY)!);
  raw.payload.archive.version++;
  data.set(STUDIO_KEY,JSON.stringify(raw));
  assert.equal(slot.load().status,'unsupported');
  raw.payload.archive.version--;
  raw.payload.rewards.talents.push({});
  data.set(STUDIO_KEY,JSON.stringify(raw));
  assert.equal(slot.load().source,'backup');
  assert.deepEqual(slot.load().value,end);
  assert.ok(slot.claim(end,ids).ok);
  assert.deepEqual(slot.load().value,received);
});
