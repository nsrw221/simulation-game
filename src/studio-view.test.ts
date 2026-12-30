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
