import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settleThrough, type Organization } from './core/organization.js';
import { STUDIO_ORDER_TRIAL, confirmStudioOrders } from './scenarios/studio-orders.js';
import { STUDIO_STAFF_WAGE, planStaffMonth, type StaffMonthPlan } from './scenarios/studio-staff.js';

function baseOrg(cash = 800): Organization {
  return {
    id: 'org', version: 1, rules: 'studio-1', settledMonth: 10, cash,
    resources: {}, owner: 'boss', workers: ['boss'],
    authority: [], contracts: [], status: 'active', history: [],
  };
}

/** 把月度计划合并进组织快照供下月测试使用（仅测试夹具这么做，被测模块本身不改组织）。 */
function applyToOrg(org: Organization, plan: StaffMonthPlan): Organization {
  const next = structuredClone(org);
  next.workers = [...plan.workersAfter];
  next.authority = next.authority.filter((a) => next.workers.includes(a.actor));
  next.contracts = [...next.contracts, ...plan.newContracts];
  return next;
}

test('[用工] 复用大订单工资口径，单员工上限与重复招募', () => {
  assert.equal(STUDIO_STAFF_WAGE, STUDIO_ORDER_TRIAL.large.wage);
  assert.equal(STUDIO_STAFF_WAGE, 300);
  const org = baseOrg();
  const snap = structuredClone(org);

  const p1 = planStaffMonth({ org, monthIndex: 11, recruit: { id: 'e1' } });
  assert.deepEqual(p1.recruited, ['e1']);
  assert.ok(p1.workersAfter.includes('e1') && p1.workersAfter.includes('boss'));
  assert.equal(p1.wageAssignments.length, 1, '新员工当月留用产生一笔工资');
  assert.equal(p1.newContracts[0].remaining, 300);

  const full = planStaffMonth({ org: applyToOrg(org, p1), monthIndex: 11, recruit: { id: 'e2' } });
  assert.deepEqual(full.recruited, []);
  assert.ok(full.rejections.some((r) => r.reason.includes('staff-limit')));

  const dup = planStaffMonth({ org: applyToOrg(org, p1), monthIndex: 11, recruit: { id: 'e1' } });
  assert.deepEqual(dup.recruited, []);
  assert.ok(dup.rejections.some((r) => r.reason.includes('already-employed')));
  assert.equal(dup.newContracts.filter((c) => c.party === 'e1').length, 0, '已在职重复招募不多计薪');
  assert.deepEqual(org, snap, '不直接改组织');
});

test('[用工] 无经营指令也照发工资，连续两月各一笔且不重复计薪', () => {
  const org = baseOrg(1000);
  let cur = applyToOrg(org, planStaffMonth({ org, monthIndex: 11, recruit: { id: 'e1' } }));
  const m11 = planStaffMonth({ org: cur, monthIndex: 11 });
  const m11Again = planStaffMonth({ org: cur, monthIndex: 11 });
  assert.deepEqual(m11, m11Again, '同输入重复调用结果确定');
  assert.equal(m11.newContracts.filter((c) => c.party === 'e1').length, 0, '已落账同月工资不重复生成');
  assert.equal(m11.wageAssignments.filter((w) => w.employeeId === 'e1').length, 1, '当月工资映射仍恰好一笔');

  // 现金足够当月结算完工资，推进到下个月无经营指令仍发薪
  const afterPay1 = settleThrough({ ...cur, cash: 1000 }, 11, 'direct').state;
  const m12 = planStaffMonth({ org: afterPay1, monthIndex: 12 });
  assert.deepEqual(m12.departures, []);
  assert.equal(m12.wageAssignments.length, 1);
  assert.equal(m12.wageAssignments[0].amount, 300);
  assert.equal(m12.newContracts.length, 1);
  assert.equal(m12.newContracts[0].due, 12);
  assert.equal(m12.newContracts[0].id, 'staff-wage-e1-12');
});

test('[用工] 有单不重复计薪：大单订单工资已覆盖员工时只关联不另开', () => {
  const org = { ...baseOrg(2000), workers: ['boss', 'e1'] };
  const order = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'ord-big', kind: 'large', clientId: 'c1', assignees: ['boss', 'e1'] }],
  });
  assert.equal(order.ok, true);
  const p = planStaffMonth({
    org, monthIndex: 11,
    assignments: [{ employeeId: 'e1', units: 1, orderId: 'ord-big' }],
    orderPlans: [order.plan!],
  });
  const forE1 = p.wageAssignments.filter((w) => w.employeeId === 'e1');
  assert.equal(forE1.length, 1);
  assert.equal(forE1[0].source, 'order');
  assert.equal(forE1[0].contractId, 'ord-big:wage');
  assert.equal(p.newContracts.length, 0, '不另开第二张员工工资合同');
  assert.equal(forE1[0].amount, 300, '工资总额 300 而非 600');

  // 老板自己单干小单时不占员工工资口径：同月未派给员工，员工仍有留用工资
  const soloSmall = confirmStudioOrders({
    org, monthIndex: 11,
    requests: [{ id: 'ord-s', kind: 'small', clientId: 'c', assignees: ['boss'] }],
  });
  const pSolo = planStaffMonth({ org, monthIndex: 11, orderPlans: [soloSmall.plan!] });
  assert.equal(pSolo.wageAssignments.length, 1);
  assert.equal(pSolo.wageAssignments[0].source, 'staff');
  assert.equal(pSolo.newContracts.length, 1);
});

test('[用工] 工时限制与超负荷拒绝：每人每月一份工时，超负荷整批拒派', () => {
  const org = baseOrg(2000);
  const p = planStaffMonth({
    org, monthIndex: 11, recruit: { id: 'e1' },
    assignments: [
      { employeeId: 'e1', units: 1, orderId: 'o1' },
      { employeeId: 'e1', units: 1, orderId: 'o2' },
    ],
  });
  assert.deepEqual(p.acceptedAssignments, [], '合计 2 份工时超上限，全部拒派');
  assert.ok(p.rejections.some((r) => r.reason.includes('overwork')));
  assert.equal(p.wageAssignments.length, 1, '拒派工不等于欠薪，留用仍只计一笔工资');

  const p2 = planStaffMonth({
    org: applyToOrg(org, planStaffMonth({ org, monthIndex: 11, recruit: { id: 'e1' } })),
    monthIndex: 11,
    assignments: [{ employeeId: 'e1', units: 2 }],
  });
  assert.ok(p2.rejections.some((r) => r.reason.includes('overwork')));
  assert.equal(p2.acceptedAssignments.length, 0);

  const stranger = planStaffMonth({ org, monthIndex: 11, assignments: [{ employeeId: 'ghost', units: 1 }] });
  assert.ok(stranger.rejections.some((r) => r.reason.includes('not-employed')));
});

test('[用工] 欠薪离职但保留欠薪债：到期未付触发离职、当月不再计新薪、旧债可继续清偿', () => {
  let org = baseOrg(0);
  const p11 = planStaffMonth({ org, monthIndex: 11, recruit: { id: 'e1' } });
  // 现金 0，工资合同留为未付 → 模拟月结后形成欠薪
  org = applyToOrg(org, p11);
  org = settleThrough(org, 11, 'direct').state;
  assert.equal(org.contracts.find((c) => c.party === 'e1')?.remaining, 300, '月工资未付形成欠薪');

  const p12 = planStaffMonth({
    org, monthIndex: 12,
    assignments: [{ employeeId: 'e1', units: 1, orderId: 'o-x' }],
  });
  assert.equal(p12.departures.length, 1);
  assert.equal(p12.departures[0].employeeId, 'e1');
  assert.equal(p12.departures[0].reason, 'wage-arrears');
  assert.equal(p12.departures[0].unpaidAmount, 300);
  assert.ok(!p12.workersAfter.includes('e1'), '离职后移出员工名单');
  assert.equal(p12.wageAssignments.filter((w) => w.employeeId === 'e1').length, 0, '离职当月不再计新工资');
  assert.equal(p12.acceptedAssignments.filter((a) => a.employeeId === 'e1').length, 0, '离职后不接受派工');
  assert.equal(p12.retainedDebts.length, 1);
  assert.equal(p12.retainedDebts[0].remaining, 300, '离职不免债');
  assert.equal(p12.retainedDebts[0].id, 'staff-wage-e1-11');

  // 合并后组织仍保留欠薪合同，后续有现金时仍能偿还给已离职员工
  const after = applyToOrg(org, p12);
  assert.ok(after.contracts.some((c) => c.party === 'e1' && c.remaining === 300));
  const paidLater = settleThrough({ ...after, cash: 300 }, 12, 'direct').state;
  assert.equal(paidLater.contracts.find((c) => c.party === 'e1')?.remaining, 0, '旧欠薪可由后续组织资金清偿');
  assert.ok(!paidLater.workers.includes('e1'));

  // 正常月重复请求（同月无欠薪）不触发离职
  const again = planStaffMonth({ org, monthIndex: 11 });
  assert.deepEqual(again.departures, []);
});

test('[用工] 非法月份与确定性', () => {
  const org = baseOrg();
  const past = planStaffMonth({ org, monthIndex: 5, recruit: { id: 'e1' } });
  assert.equal(past.newContracts.length, 0);
  assert.deepEqual(past.recruited, []);
  assert.ok(past.rejections.some((r) => r.reason.includes('past-month')));

  const a = planStaffMonth({ org, monthIndex: 11, recruit: { id: 'e1' } });
  const b = planStaffMonth({ org, monthIndex: 11, recruit: { id: 'e1' } });
  assert.deepEqual(a, b);
});
