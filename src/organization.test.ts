import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleThrough, changeRole, canOperate, type Organization } from './core/organization.js';

function fixture(): Organization {
  return {
    id: 'org', version: 1, rules: 'fixture-1', settledMonth: 11, cash: 100,
    resources: { units: 3 }, owner: 'a', workers: ['a', 'b'],
    authority: [{ actor: 'b', scope: 'dispatch', limit: 50, through: 12 }],
    contracts: [
      { id: 'pay', party: 'b', direction: 'out', due: 12, remaining: 150 },
      { id: 'receive', party: 'c', direction: 'in', due: 13, remaining: 80 },
    ], history: [], status: 'active',
  };
}

test('月内零操作，欠付保留，跨年回款后按期补付，不动原快照', () => {
  const start = fixture();
  const m = settleThrough(start, 12, 'indirect');
  assert.deepEqual(start, fixture());
  assert.equal(m.state.cash, 0);
  assert.equal(m.state.status, 'arrears');
  assert.equal(m.state.contracts[0].remaining, 50);
  assert.equal(m.summary.paid, 100);
  assert.deepEqual(settleThrough(m.state, 12, 'direct').state, m.state);
  const next = settleThrough(m.state, 13, 'background');
  assert.equal(next.state.cash, 30);
  assert.equal(next.state.status, 'active');
  assert.equal(next.state.contracts[0].remaining, 0);
  assert.deepEqual(next.state.history.map(h => h.cause), ['pay','receive','pay']);
});

test('独立快照跨层补算与逐月事实一致，拒绝倒退和非整数月份', () => {
  const full = settleThrough(fixture(), 17, 'background');
  let state = fixture();
  for (let month = 12; month <= 17; month++) {
    state = settleThrough(JSON.parse(JSON.stringify(state)), month, month % 2 ? 'indirect' : 'direct').state;
  }
  assert.deepEqual(state, full.state);
  assert.equal(full.summary.received, 80);
  assert.equal(full.summary.paid, 150);
  assert.throws(() => settleThrough(state, 16, 'background'));
  assert.throws(() => settleThrough(state, 17.5, 'direct'));
});

test('三权独立，代理按额度、期限及范围校验，撤权与离职分离', () => {
  const org = fixture();
  assert.equal(canOperate(org, 'a', 'dispatch', 1), false);
  assert.equal(canOperate(org, 'b', 'dispatch', 50), true);
  assert.equal(canOperate(org, 'b', 'dispatch', 51), false);
  assert.equal(canOperate(org, 'b', 'other', 1), false);
  assert.equal(canOperate(org, 'b', 'dispatch', -1), false);
  assert.equal(canOperate(settleThrough(org, 12, 'direct').state, 'b', 'dispatch', 1), false);
  const revoked = changeRole(org, { kind: 'revoke', actor: 'b' });
  assert.equal(canOperate(revoked, 'b', 'dispatch', 1), false);
  assert.deepEqual(revoked.workers, ['a','b']);
  const resigned = changeRole(revoked, { kind: 'leave', actor: 'a' });
  assert.equal(resigned.owner, 'a');
  assert.deepEqual(resigned.workers, ['b']);
});

test('欠付时转让保留合同，原所有者退出后组织仍可结清', () => {
  const org = fixture();
  org.authority.push({ actor: 'a', scope: 'dispatch', limit: 10, through: 18 });
  const due = settleThrough(org, 12, 'direct').state;
  const sold = changeRole(due, { kind: 'transfer', actor: 'a', buyer: 'd' });
  assert.equal(sold.owner, 'd');
  assert.equal(canOperate(sold, 'a', 'dispatch', 1), false);
  assert.deepEqual(sold.workers, due.workers);
  assert.deepEqual(sold.contracts, due.contracts);
  assert.throws(() => changeRole(sold, { kind: 'transfer', actor: 'a', buyer: 'e' }));
  const left = changeRole(sold, { kind: 'leave', actor: 'a' });
  assert.equal(settleThrough(left, 13, 'background').state.cash, 30);
});

test('重复合同、非法余额和加法溢出拒绝提交', () => {
  const org = fixture();
  assert.throws(() => settleThrough({ ...org, contracts: [...org.contracts, org.contracts[0]] }, 13, 'direct'));
  assert.throws(() => settleThrough({ ...org, cash: -1 }, 13, 'direct'));
  assert.throws(() => settleThrough({ ...org, cash: Number.MAX_SAFE_INTEGER, contracts: org.contracts.slice(1) }, 13, 'direct'));
});

test('无款可付仍记录首次欠付，零差额往返无漂移，背景层跳过空月', () => {
  const start = { ...fixture(), cash: 0 };
  const blocked = settleThrough(start, 12, 'direct');
  assert.deepEqual(JSON.parse(JSON.stringify(blocked.state)), blocked.state);
  assert.equal(blocked.state.history.length, 1);
  const full = settleThrough(start, 48, 'direct');
  const sparse = settleThrough(start, 48, 'background');
  assert.equal(full.monthly.length, 37);
  assert.deepEqual(sparse.monthly, []);
  assert.deepEqual(full.state, sparse.state);
  assert.equal(sparse.state.status, 'arrears');
  assert.equal(sparse.state.contracts[0].remaining, 70);
});

test('同月先收后付，最早到期优先，同日按合同顺序，事实不覆盖', () => {
  const start = fixture();
  start.contracts.unshift({ id: 'first', direction: 'out', party: 'x', due: 12, remaining: 105 });
  const result = settleThrough(start, 13, 'indirect').state;
  assert.deepEqual(result.contracts.map(c => c.remaining), [0, 75, 0]);
  assert.equal(new Set(result.history.map(h => h.id)).size, result.history.length);
  assert.equal(result.cash, 0);
});
