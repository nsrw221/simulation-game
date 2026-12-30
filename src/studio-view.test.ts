import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studioSlot, type StudioSnapshot } from './scenarios/studio-save.js';
import { drawStudioPaymentEvent } from './scenarios/studio-orders.js';
import { studioPanelView } from './studio-view.js';

const SEED = 987654321; // 仅用于槽位种子泄漏检查
function seedFor(kind: 'small' | 'large', want: 'on-time' | 'delayed') {
  return Array.from({ length: 500 }, (_, i) => 900000001 + i * 100000).find((sd) =>
    drawStudioPaymentEvent({ seed: sd, orderId: `${kind}-${kind === 'large' ? 2 : 1}`, kind }).outcome === want)!;
}

function harness() {
  const data = new Map<string, string>();
  const slot = studioSlot({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  });
  const read = () => slot.load().value!;
  const ready = async () => { await slot.execute(read(), { kind: 'resume' }); return read(); };
  const personal = async (id = 'life:steady-work') => {
    const r = await slot.execute(await ready(), { kind: 'choose', id });
    assert.equal(r.ok, true, r.ok ? '' : r.error);
    return read();
  };
  return { slot, read, ready, personal };
}

async function ownedView(s: StudioSnapshot) {
  const view = studioPanelView(structuredClone(s));
  assert.deepEqual(Object.keys(view).sort(), ['actions', 'briefs', 'organizationVisibleCash', 'payables', 'personalCash', 'receivables', 'staff']);
  return view;
}

test('[视图] 白名单字段完整，不含种子、抽样、合同内部 ID 与原始对象', async () => {
  const { slot, read, ready } = harness();
  const goodSeed = seedFor('large', 'on-time');
  assert.equal(slot.direct(goodSeed).ok, true);
  const s0 = await ready();
  const v0 = await ownedView(s0);
  assert.equal(v0.personalCash, 400);
  assert.equal(v0.organizationVisibleCash, 800);
  assert.deepEqual(v0.actions.map((a) => a.id), ['hire', 'small', 'large', 'back']);
  assert.equal(v0.actions.find((a) => a.id === 'small')!.disabled ?? false, false);
  // 开局未雇人，大单因缺 2 份工时不可执行
  assert.equal(v0.actions.find((a) => a.id === 'large')!.disabled, true);

  assert.equal(slot.manage(await ready(), 'hire').ok, true);
  const vHire = await ownedView(read());
  assert.equal(vHire.actions.find((a) => a.id === 'large')!.disabled, false);

  assert.equal(slot.manage(await ready(), 'large').ok, true);
  const sLarge = read();
  const vLarge = await ownedView(sLarge);
  const text = JSON.stringify(vLarge);
  assert.ok(!text.includes(String(goodSeed)), '不泄漏种子');
  assert.ok(!text.includes(String(sLarge.world.rngState)), '不泄漏 rngState');
  assert.ok(!text.includes('large-2') && !text.includes('staff-wage-') && !text.includes('revenue') && !text.includes('payroll'), '不泄漏合同内部 ID');
  for (const item of vLarge.receivables) {
    assert.equal(typeof item.label, 'string');
    assert.equal(typeof item.amount, 'number');
  }
  assert.ok(vLarge.receivables.some((r) => r.amount === 900), '应收金额可见');
});

test('[视图] 个人现金与组织账分离，只显示已记账应收与欠薪、不泄露未来抽样结果', async () => {
  const { slot, read, ready, personal } = harness();
  const seed = Array.from({ length: 300 }, (_, i) => i + 1).find((sd) =>
    drawStudioPaymentEvent({ seed: sd, orderId: 'large-2', kind: 'large' }).outcome === 'delayed')!;
  slot.direct(seed);
  await ready();
  slot.manage(await ready(), 'hire');
  const beforeLarge = read();
  slot.manage(await ready(), 'large');
  const afterLarge = read();
  const vLarge = await ownedView(afterLarge);
  assert.ok(!JSON.stringify(vLarge).includes('delayed'), '不暴露英文抽样结果');
  assert.ok(!JSON.stringify(vLarge).includes('延付至'), '不提前标注定向延付结果');

  const orgBefore = afterLarge.organization.cash;
  await personal();
  const vAfter = await ownedView(read());
  assert.equal(vAfter.personalCash, read().world.life!.cash);
  assert.equal(vAfter.organizationVisibleCash, read().organization.cash);
  assert.ok(vAfter.personalCash !== orgBefore, '个人现金与组织现金是两个独立数');
});

test('[视图] 限自营、拒非授权：非本人经营或失权时经营按钮禁用且原因干净', () => {
  const { slot, read } = harness();
  slot.direct(SEED);
  const base = read();
  const nonOwner: StudioSnapshot = structuredClone(base);
  nonOwner.organization.owner = 'someone-else';
  nonOwner.organization.authority = [];
  nonOwner.organization.workers = ['someone-else'];
  const v = studioPanelView(nonOwner);
  for (const id of ['hire', 'small', 'large'] as const) {
    const a = v.actions.find((x) => x.id === id)!;
    assert.equal(a.disabled, true, `${id} 非授权禁用`);
    assert.ok(a.disabledReason && a.disabledReason.length > 0);
    assert.ok(!a.disabledReason!.includes('contract') && !a.disabledReason!.includes('undefined'));
  }
  assert.equal(v.actions.find((x) => x.id === 'back')!.disabled ?? false, false, '返回个人生活始终可用');

  const ownerButTransferred: StudioSnapshot = structuredClone(base);
  ownerButTransferred.organization.owner = 'buyer-x';
  ownerButTransferred.organization.authority = [];
  assert.equal(studioPanelView(ownerButTransferred).actions.filter((a) => a.id !== 'back').every((a) => a.disabled), true);
});

test('[视图] 欠薪与离职风险提示可见，欠薪离职后员工从名单消失且旧欠薪保留', async () => {
  const { slot, read, ready, personal } = harness();
  const seed = Array.from({ length: 300 }, (_, i) => i + 1).find((sd) =>
    drawStudioPaymentEvent({ seed: sd, orderId: 'large-2', kind: 'large' }).outcome === 'delayed')!;
  slot.direct(seed);
  await ready();
  slot.manage(await ready(), 'hire');
  const vHired = await ownedView(read());
  assert.equal(vHired.staff.length, 1);
  assert.equal(vHired.staff[0].wage, 300);
  assert.ok(!JSON.stringify(vHired.staff).includes('studio-assistant'), '员工展示名不暴露内部 ID');

  slot.manage(await ready(), 'large');
  const vLarge = await ownedView(read());
  assert.ok(vLarge.payables.length >= 2, '月薪与租金应付可见');

  await personal();
  const afterOw = read();
  const vOw = await ownedView(afterOw);
  assert.equal(vOw.staff.length, 0, '欠薪离职后员工不再显示在职');
  assert.ok(vOw.payables.some((p) => p.amount === 250), '未清欠薪 250 仍保留在应付中');
  assert.ok(vOw.actions.find((a) => a.id === 'hire')!.disabled, 'arrears 状态不可重复招募');
  assert.ok(vOw.actions.find((a) => a.id === 'back')!.disabled === undefined || !vOw.actions.find((a) => a.id === 'back')!.disabled);
});

test('[视图修正] 导出可见性判断；非自营或失权隐藏组织账目、员工与欠款简报，金额占位非实际余额', async () => {
  const { canViewStudioPanel } = await import('./studio-view.js');
  const { slot, read } = harness();
  slot.direct(SEED);
  const base = read();
  assert.equal(canViewStudioPanel(base), true);

  const unauthorized: StudioSnapshot[] = [];
  const otherOwner = structuredClone(base);
  otherOwner.organization.owner = 'buyer-9';
  unauthorized.push(otherOwner);

  const noAuthority = structuredClone(base);
  noAuthority.organization.authority = noAuthority.organization.authority.filter((a) => a.actor !== noAuthority.world.playerId);
  unauthorized.push(noAuthority);

  // 构造有欠租欠薪、有员工、有应收的敏感账目，确认失权时全部隐藏
  const sensitive: StudioSnapshot = structuredClone(base);
  sensitive.organization.cash = 137;
  sensitive.organization.status = 'arrears';
  sensitive.organization.workers.push('studio-assistant');
  sensitive.organization.contracts = [
    { id: 'secret-wage-1', party: 'studio-assistant', direction: 'out', due: 0, remaining: 250 },
    { id: 'secret-rent-1', party: 'landlord', direction: 'out', due: 0, remaining: 100 },
    { id: 'secret-in-1', party: 'client-large', direction: 'in', due: 0, remaining: 900 },
  ];
  const sensOther = structuredClone(sensitive);
  sensOther.organization.owner = 'other-person';
  sensOther.organization.workers = ['other-person'];
  sensOther.organization.authority = [{ actor: 'other-person', scope: 'manage', limit: 1000, through: 999 }];
  assert.equal(canViewStudioPanel(sensOther), false);

  const v = studioPanelView(sensOther);
  assert.equal(Number.isFinite(v.organizationVisibleCash), false, '隐藏时组织现金为非有限占位（面板显示 —），不能伪装成真实余额');
  assert.deepEqual(v.receivables, []);
  assert.deepEqual(v.payables, []);
  assert.deepEqual(v.staff, []);
  const text = JSON.stringify(v);
  for (const leak of ['137', '250', '900', '欠薪', '欠付', '欠租', 'secret-', 'studio-assistant']) {
    assert.ok(!text.includes(leak), `失权视图不得泄露敏感信息: ${leak}`);
  }
  assert.ok(v.briefs.every((b) => !b.includes('工资')) || v.briefs.every((b) => !b.includes('欠薪')));
  for (const id of ['hire', 'small', 'large'] as const) {
    const a = v.actions.find((x) => x.id === id)!;
    assert.equal(a.disabled, true);
    assert.ok(a.disabledReason);
  }
  assert.equal(v.actions.find((x) => x.id === 'back')!.disabled, false);

  for (const s of unauthorized) {
    assert.equal(canViewStudioPanel(s), false);
    const view = studioPanelView(s);
    assert.equal(Number.isFinite(view.organizationVisibleCash), false);
    assert.deepEqual(view.payables, []);
    assert.deepEqual(view.staff, []);
  }
});

test('[视图修正] 延付大单首次到期前与正常大单视图一致，到期未收才报告延期', async () => {
  const runCase = async (want: 'on-time' | 'delayed') => {
    const { slot, read, ready } = harness();
    const seed = Array.from({ length: 500 }, (_, i) => 900000001 + i * 100000).find((sd) =>
      drawStudioPaymentEvent({ seed: sd, orderId: 'large-2', kind: 'large' }).outcome === want)!;
    slot.direct(seed);
    await ready();
    assert.equal(slot.manage(await ready(), 'hire').ok, true);
    assert.equal(slot.manage(await ready(), 'large').ok, true);
    return { slot, read, ready, snap: read() };
  };

  const onTime = await runCase('on-time');
  const delayed = await runCase('delayed');
  const baseDueMonth = onTime.snap.organization.contracts.find((c) => c.direction === 'in')!.due;
  const delayedDueMonth = delayed.snap.organization.contracts.find((c) => c.direction === 'in')!.due;
  assert.ok(delayedDueMonth > baseDueMonth, '夹具确认内部到期日已延后');

  const vOnTime = studioPanelView(onTime.snap);
  const vDelayed = studioPanelView(delayed.snap);
  assert.deepEqual(vDelayed.receivables, vOnTime.receivables, '首次约定到期前：延付与正常大单的应收视图完全一致，不提前暴露延期');

  // 推进一个结算月（第3月）后，正常大单已收；延付大单已逾期仍未收
  for (let step = 0; step < 1; step += 1) {
    await delayed.slot.execute(await delayed.ready(), { kind: 'choose', id: 'life:steady-work' });
  }
  const vOverdue = studioPanelView(delayed.read());
  assert.ok(vOverdue.receivables.some((r) => r.note && r.note.includes('延期')), '到期未收后才报告延期');
  assert.ok(!vOverdue.receivables.some((r) => r.due && r.due.includes(`${delayedDueMonth - delayed.snap.organization.settledMonth}`)));
});

test('[视图修正] 欠薪离职按当月末已离职口径表述', async () => {
  const { slot, read, ready } = harness();
  const seed = Array.from({ length: 500 }, (_, i) => 900000001 + i * 100000).find((sd) =>
    drawStudioPaymentEvent({ seed: sd, orderId: 'large-2', kind: 'large' }).outcome === 'delayed')!;
  slot.direct(seed);
  await ready();
  slot.manage(await ready(), 'hire');
  const vWageRisk = studioPanelView(read());
  assert.ok(vWageRisk.staff[0].status!.includes('当月末'), '在聘员工欠薪风险按当月末未付清离职表述');
  slot.manage(await ready(), 'large');
  await slot.execute(await ready(), { kind: 'choose', id: 'life:steady-work' });
  const vAfter = studioPanelView(read());
  assert.equal(vAfter.staff.length, 0);
  assert.ok(vAfter.briefs.some((b) => b.includes('已离职') || b.includes('欠薪')), '简报说明欠薪离职与欠薪保留');
});

test('接大单前说明撤单风险，撤单后说明零应收与本月实付',async ()=>{
  const {slot,read,ready} = harness();
  const seed = Array.from({length:500},(_,i)=>i+1).find(seed=>
    drawStudioPaymentEvent({seed,orderId:'large-2',kind:'large'}).outcome==='cancelled')!;
  assert.ok(slot.direct(seed).ok);
  assert.ok(slot.manage(await ready(),'hire').ok);
  assert.match(studioPanelView(read()).actions.find(a=>a.id==='large')!.risk!,/撤单/);
  assert.ok(slot.manage(await ready(),'large').ok);
  const view = studioPanelView(read());
  assert.equal(view.receivables.length,0);
  assert.match(view.briefs.join(' '),/实付 650/);
  assert.match(view.briefs.join(' '),/客户已撤单/);
});
