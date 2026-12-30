import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Organization } from './core/organization.js';
import {
  STUDIO_MONTHLY_RENT,
  applyStudioPaymentOutcome,
  confirmStudioOrders,
  drawStudioPaymentEvent,
  quoteStudioOrders,
} from './scenarios/studio-orders.js';

function baseOrg(cash = 800): Organization {
  return {
    id: 'org', version: 1, rules: 'studio-1', settledMonth: 11, cash,
    resources: {}, owner: 'boss', workers: ['boss', 'hire1'],
    authority: [], contracts: [], status: 'active', history: [],
  };
}

test('[订单] 纸面试算对齐：独做小单月末 1000，大单雇人月末 150 加应收 900 与延付缺口 250', () => {
  const org = baseOrg(800);
  const snap = structuredClone(org);
  const small = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'ord-small', kind: 'small', clientId: 'client-a', assignees: ['boss'] }],
  });
  assert.equal(small.ok, true, small.reasons.join(','));
  assert.equal(small.plan!.materialOut, 100);
  assert.equal(small.plan!.wageOut, 0);
  assert.equal(small.plan!.rentOut, STUDIO_MONTHLY_RENT);
  assert.equal(small.plan!.cashAfterMonth, 1000, '800 - 耗材100 - 月租100 + 当月回款400 = 1000');
  const smallIn = small.plan!.dueContracts.find((c) => c.direction === 'in')!;
  assert.equal(smallIn.remaining, 400);
  assert.equal(smallIn.due, 11);
  assert.equal(smallIn.party, 'client-a');

  const large = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'ord-large', kind: 'large', clientId: 'client-b', assignees: ['boss', 'hire1'] }],
  });
  assert.equal(large.ok, true);
  assert.equal(large.plan!.materialOut, 250);
  assert.equal(large.plan!.wageOut, 300);
  assert.equal(large.plan!.cashAfterMonth, 150, '800 - 耗材250 - 工资300 - 月租100 = 150');
  const largeIn = large.plan!.dueContracts.find((c) => c.direction === 'in')!;
  assert.equal(largeIn.remaining, 900);
  assert.equal(largeIn.due, 12, '大单应收次月到期');
  assert.equal(large.plan!.delayRisk.nextMonthFixedOut, 400);
  assert.equal(large.plan!.delayRisk.delayShortfall, 250, '客户延付时次月固定支出 400 出现 250 缺口');

  assert.deepEqual(org, snap, '纯函数不自行月结、不改写组织');
  assert.ok(small.plan!.costLines.every((line) => line.orderId === 'ord-small'), '成本行可按订单 ID 回查');
});

test('[订单] 工时与人员约束：超派、少派、重复派工与非成员拒绝', () => {
  const org = baseOrg(2000);
  const tooFew = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'o1', kind: 'large', clientId: 'c', assignees: ['boss'] }],
  });
  assert.equal(tooFew.ok, false);
  assert.ok(tooFew.reasons.some((r) => r.includes('workload')));

  const dupPerson = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [
      { id: 'o1', kind: 'small', clientId: 'c', assignees: ['boss'] },
      { id: 'o2', kind: 'small', clientId: 'c2', assignees: ['boss'] },
    ],
  });
  assert.equal(dupPerson.ok, false, '每人每月只有一份工时，禁止跨单重复派工');
  assert.ok(dupPerson.reasons.some((r) => r.includes('worker-busy')));

  const sameInOrder = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'o1', kind: 'large', clientId: 'c', assignees: ['boss', 'boss'] }],
  });
  assert.equal(sameInOrder.ok, false);

  const stranger = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'o1', kind: 'small', clientId: 'c', assignees: ['stranger'] }],
  });
  assert.equal(stranger.ok, false);
  assert.ok(stranger.reasons.some((r) => r.includes('unknown-worker')));

  // 两人各一份工时可以同月各交一单
  const parallel = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [
      { id: 'o1', kind: 'small', clientId: 'c1', assignees: ['boss'] },
      { id: 'o2', kind: 'small', clientId: 'c2', assignees: ['hire1'] },
    ],
  });
  assert.equal(parallel.ok, true);
});

test('[订单] 资金不足拒绝确认，个人资金再多也不调用', () => {
  const poorOrg = baseOrg(50);
  const req = { id: 'o1', kind: 'small' as const, clientId: 'c', assignees: ['boss'] };
  const quote = quoteStudioOrders({ org: poorOrg, monthIndex: 11, requests: [req] });
  assert.equal(quote.feasible, false, '试算只标记不可行，仍可看报价');
  assert.ok(quote.plan, '试算仍给出成本与到期计划');

  const input = { org: poorOrg, monthIndex: 11, requests: [req], personalCash: 999999 };
  const confirmed = confirmStudioOrders(input);
  assert.equal(confirmed.ok, false, '个人资金不可用来填组织耗材缺口');
  assert.ok(confirmed.reasons.some((r) => r.includes('insufficient-funds')));

  // 够耗材但不够全部固定支出时允许记应付，但缺口在试算中如实暴露
  const tight = confirmStudioOrders({ org: baseOrg(300), monthIndex: 11, requests: [{ id: 'o2', kind: 'large', clientId: 'c', assignees: ['boss', 'hire1'] }] });
  assert.equal(tight.ok, true);
  assert.ok(tight.plan!.shortfallNow > 0);
});

test('[订单] 交付与延付纯函数：确定抽样、状态可复现、不叠加延期', () => {
  const org = baseOrg(800);
  const req = { id: 'ord-d', kind: 'large' as const, clientId: 'client-z', assignees: ['boss', 'hire1'] };
  const plan = confirmStudioOrders({ org, monthIndex: 11, requests: [req] }).plan!;
  const draw1 = drawStudioPaymentEvent({ seed: 42, orderId: 'ord-d', kind: 'large' });
  const draw2 = drawStudioPaymentEvent({ seed: 42, orderId: 'ord-d', kind: 'large' });
  assert.deepEqual(draw1, draw2, '同种子同输入抽样一致');

  const outcomes = new Set<string>();
  for (let seed = 1; seed <= 60; seed += 1) {
    outcomes.add(drawStudioPaymentEvent({ seed, orderId: 'ord-d', kind: 'large' }).outcome);
  }
  assert.ok(outcomes.has('on-time') && outcomes.has('delayed') && outcomes.has('cancelled'));

  const delayed = applyStudioPaymentOutcome(plan, 'ord-d', { outcome: 'delayed', delayMonths: 2 });
  const delayedIn = delayed.dueContracts.find((c) => c.id === 'ord-d:revenue')!;
  assert.equal(delayedIn.due, 14, '12 + 延期 2 个月 = 14');
  const delayedTwice = applyStudioPaymentOutcome(delayed, 'ord-d', { outcome: 'delayed', delayMonths: 2 });
  assert.deepEqual(delayedTwice, delayed, '重复应用同一延付事件幂等不叠加');
  assert.ok(delayed.notes.some((n) => n.includes('ord-d') && n.includes('延')));

  const cancelled = applyStudioPaymentOutcome(plan, 'ord-d', { outcome: 'cancelled', delayMonths: 0 });
  assert.equal(cancelled.dueContracts.some((c) => c.id === 'ord-d:revenue'), false, '撤单后不再生成应收');

  const onTime = applyStudioPaymentOutcome(plan, 'ord-d', { outcome: 'on-time', delayMonths: 0 });
  assert.equal(onTime.dueContracts.find((c) => c.id === 'ord-d:revenue')?.due, 12);
});

test('[订单] 复现与拒绝非法参数', () => {
  const org = baseOrg(800);
  const input = {
    org, monthIndex: 11, seed: 7,
    requests: [{ id: 'o1', kind: 'large' as const, clientId: 'c', assignees: ['boss', 'hire1'] }],
  };
  const a = confirmStudioOrders(input);
  const b = confirmStudioOrders(input);
  assert.deepEqual(a, b, '同输入两次确认逐字段一致');
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.ok(a.plan?.paymentDraws?.length === 1, '传入 seed 时附带确定性抽样轨迹');

  const dupIds = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [
      { id: 'same', kind: 'small', clientId: 'c', assignees: ['boss'] },
      { id: 'same', kind: 'small', clientId: 'c', assignees: ['hire1'] },
    ],
  });
  assert.equal(dupIds.ok, false);

  const past = confirmStudioOrders({ org, monthIndex: 5, requests: [{ id: 'o1', kind: 'small', clientId: 'c', assignees: ['boss'] }] });
  assert.equal(past.ok, false);
});
