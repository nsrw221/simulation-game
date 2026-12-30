import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeRole, receiveCapital, type Organization } from './core/organization.js';
import {
  decodeOrganizationArchive,
  sealOrganizationArchive,
  settleOrganizationArchive,
  type OrganizationArchive,
  type OrganizationArchiveTier,
} from './core/organization-archive.js';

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

test('封存保留义务、历史与版本，拒绝错月、非法组织和快照篡改', () => {
  const covered = changeRole(receiveCapital(fixture(), 'a', 50), { kind: 'revoke', actor: 'b' });
  const archive = sealOrganizationArchive(covered, 'run-archive', covered.settledMonth);
  assert.equal(archive.version, 1);
  assert.equal(archive.runId, 'run-archive');
  assert.equal(archive.settledMonth, 11);
  assert.deepEqual(archive.organization, covered);
  assert.equal(archive.organization.version, 1);
  assert.deepEqual(archive.organization.contracts, covered.contracts);
  assert.deepEqual(archive.organization.history, covered.history);
  assert.deepEqual(Object.keys(archive).sort(), ['organization', 'runId', 'settledMonth', 'version']);
  assert.notEqual(archive.organization, covered);

  const decoded = decodeOrganizationArchive(JSON.parse(JSON.stringify(archive)));
  assert.ok(decoded);
  assert.deepEqual(decoded, archive);
  assert.notEqual(decoded!.organization, archive.organization);
  assert.equal(decodeOrganizationArchive(null), null);
  assert.equal(decodeOrganizationArchive(JSON.parse('[]')), null);

  assert.throws(() => sealOrganizationArchive(covered, 'run-archive', 12));
  assert.throws(() => sealOrganizationArchive(covered, ' ', 11));
  assert.throws(() => sealOrganizationArchive(covered, 'run-archive', -1));
  assert.throws(() => sealOrganizationArchive({
    ...covered, contracts: [...covered.contracts, covered.contracts[0]],
  }, 'run-archive', 11));

  const raw = JSON.parse(JSON.stringify(archive));
  assert.equal(decodeOrganizationArchive({ ...raw, settledMonth: 10 }), null);
  assert.equal(decodeOrganizationArchive({ ...raw, runId: '' }), null);
  assert.equal(decodeOrganizationArchive({ ...raw, version: 2 }), null);
  assert.equal(decodeOrganizationArchive({ ...raw, organization: { ...raw.organization, version: 2 } }), null);
  assert.equal(decodeOrganizationArchive({
    ...raw,
    organization: {
      ...raw.organization,
      contracts: [...raw.organization.contracts, raw.organization.contracts[0]],
    },
  }), null);
  assert.equal(decodeOrganizationArchive({
    ...raw, organization: { ...raw.organization, history: [{ ...raw.organization.history[0], id: 'fake' }] },
  }), null);
  assert.equal(decodeOrganizationArchive({ ...raw, extra: true }), null);

  covered.cash = 1;
  assert.equal(archive.organization.cash, 150);
});

test('转让后封存保留买方产权、合同、历史与原所有者普通劳动，不恢复旧授权', () => {
  const org = fixture();
  org.authority.push({ actor: 'a', scope: 'dispatch', limit: 10, through: 18 });
  const sold = changeRole(org, { kind: 'transfer', actor: 'a', buyer: 'd' });
  assert.equal(sold.owner, 'd');
  const archive = sealOrganizationArchive(sold, 'run-transfer', 11);

  const restored = decodeOrganizationArchive(JSON.parse(JSON.stringify(archive)));
  assert.ok(restored);
  const next = settleOrganizationArchive(restored!, 13, 'background');
  assert.equal(next.organization.owner, 'd');
  assert.deepEqual(next.organization.workers, ['a', 'b']);
  assert.deepEqual(next.organization.contracts.map(c => c.remaining), [0, 0]);
  assert.equal(next.organization.cash, 30);
  assert.equal(next.organization.authority.some(a => a.actor === 'a'), false);
  assert.equal(next.organization.authority.some(a => a.actor === 'b'), true);
  const firstAction = next.organization.history[0].action;
  assert.equal(firstAction.kind, 'transfer');
  if (firstAction.kind === 'transfer') assert.equal(firstAction.actor, 'a');
  assert.equal(archive.organization.owner, 'd');
  assert.equal(archive.organization.history.length, 1);
});

test('辞任与撤权后封存保留产权、未清义务与历史，劳动和授权独立', () => {
  const org = fixture();
  org.authority.push({ actor: 'a', scope: 'dispatch', limit: 10, through: 18 });
  let changed = changeRole(org, { kind: 'revoke', actor: 'b' });
  changed = changeRole(changed, { kind: 'revoke', actor: 'a' });
  changed = changeRole(changed, { kind: 'leave', actor: 'a' });
  assert.equal(changed.owner, 'a');
  assert.deepEqual(changed.workers, ['b']);
  assert.deepEqual(changed.authority, []);

  const archive = sealOrganizationArchive(changed, 'run-leave', 11);
  const next = settleOrganizationArchive(archive, 12, 'direct');
  assert.equal(next.organization.owner, 'a');
  assert.deepEqual(next.organization.workers, ['b']);
  assert.deepEqual(next.organization.authority, []);
  assert.equal(next.organization.cash, 0);
  assert.equal(next.organization.status, 'arrears');
  assert.equal(next.organization.contracts[0].remaining, 50);
  assert.deepEqual(next.organization.history.slice(0, 3).map(h => h.cause), ['b', 'a', 'a']);
  assert.equal(archive.organization.settledMonth, 11);
});

test('死亡封存不需要玩家或世界，欠付和未清合同保留并可在玩家缺席后续算', () => {
  const dead = { ...fixture(), cash: 0 };
  const archive = sealOrganizationArchive(dead, 'run-death', 11);
  const serialized = JSON.stringify(archive);
  assert.equal(serialized.includes('playerId'), false);
  assert.equal(serialized.includes('worldSnapshot'), false);
  assert.equal('world' in archive, false);
  assert.equal('life' in archive, false);

  const restored = decodeOrganizationArchive(JSON.parse(serialized));
  assert.ok(restored);
  const next = settleOrganizationArchive(restored!, 12, 'background');
  assert.equal(next.organization.owner, 'a');
  assert.equal(next.organization.status, 'arrears');
  assert.equal(next.organization.contracts[0].remaining, 150);
  assert.equal(next.organization.contracts[0].direction, 'out');
  assert.equal(next.organization.history.length, 1);
  assert.equal(next.settledMonth, 12);
  assert.equal(archive.settledMonth, 11);
  assert.equal(archive.organization.contracts[0].remaining, 150);
});

test('封存后直接、间接与背景跨层续算一致，逐月恢复也不漂移', () => {
  const sealed = sealOrganizationArchive(fixture(), 'run-layer', 11);
  const direct = settleOrganizationArchive(sealed, 17, 'direct');
  const indirect = settleOrganizationArchive(sealed, 17, 'indirect');
  const background = settleOrganizationArchive(sealed, 17, 'background');
  assert.deepEqual(direct, indirect);
  assert.deepEqual(direct, background);
  assert.equal(background.settledMonth, 17);
  assert.equal(background.organization.version, 1);
  assert.equal(background.organization.rules, 'fixture-1');

  let current: OrganizationArchive = sealed;
  for (let month = 12; month <= 17; month++) {
    const decoded = decodeOrganizationArchive(JSON.parse(JSON.stringify(current)));
    assert.ok(decoded);
    const tier: OrganizationArchiveTier = month % 3 === 0 ? 'background' : month % 2 ? 'indirect' : 'direct';
    current = settleOrganizationArchive(decoded!, month, tier);
  }
  assert.deepEqual(current, background);
  assert.equal(sealed.organization.settledMonth, 11);
});

test('重复恢复与同月重放幂等，拒绝倒退、非整数和非法层级', () => {
  const sealed = sealOrganizationArchive(fixture(), 'run-recover', 11);
  const raw = JSON.parse(JSON.stringify(sealed));
  const first = decodeOrganizationArchive(raw);
  const second = decodeOrganizationArchive(raw);
  assert.ok(first);
  assert.ok(second);
  assert.deepEqual(first, second);
  assert.notEqual(first!.organization, second!.organization);

  const once = settleOrganizationArchive(first!, 13, 'background');
  const again = settleOrganizationArchive(once, 13, 'background');
  assert.deepEqual(again, once);
  assert.equal(new Set(again.organization.history.map(h => h.id)).size,
    again.organization.history.length);
  assert.equal(decodeOrganizationArchive(JSON.parse(JSON.stringify(once)))!.organization.settledMonth, 13);

  assert.throws(() => settleOrganizationArchive(once, 12, 'background'));
  assert.throws(() => settleOrganizationArchive(once, 13.5, 'background'));
  assert.throws(() => settleOrganizationArchive(once, 13, 'invalid' as unknown as OrganizationArchiveTier));

  const tampered = JSON.parse(JSON.stringify(once));
  tampered.settledMonth = 12;
  assert.equal(decodeOrganizationArchive(tampered), null);
  assert.throws(() => settleOrganizationArchive(tampered as OrganizationArchive, 14, 'background'));
});
