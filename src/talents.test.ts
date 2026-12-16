import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import {
  SYNTHESIS_RATES,
  checkSynthesis,
  effectiveTalentStats,
  getTalentDef,
  makeTalentInstance,
  synthesizeTalents,
  trueRandom,
  type TalentStars,
} from './core/talents.js';
import {
  STORE_EQUIPMENT_COST,
  STORE_TALENT_COST,
  applyLoadoutToState,
  buyEquipmentWithStardust,
  buyTalentWithStardust,
  claimReward,
  generatePendingReward,
  loadMeta,
  rewardConfig,
  saveMeta,
  setLoadoutEquipment,
  toggleLoadoutTalent,
  type MetaProgress,
} from './core/meta.js';
import type { KeyValueStorage } from './core/save.js';
import { makeEquipmentInstance } from './core/equipment.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

test('true random stays in range and synthesis rates shrink by star', () => {
  for (let i = 0; i < 50; i++) {
    const r = trueRandom();
    assert.ok(r >= 0 && r < 1);
  }
  assert.ok(SYNTHESIS_RATES[1] > SYNTHESIS_RATES[2]);
  assert.ok(SYNTHESIS_RATES[2] > SYNTHESIS_RATES[3]);
  assert.ok(SYNTHESIS_RATES[3] > SYNTHESIS_RATES[4]);
});

test('same-category same-star synthesis requires valid pair', () => {
  const a = makeTalentInstance('sword-bone', 1, 'a');
  const b = makeTalentInstance('sword-azure', 1, 'b');
  const c = makeTalentInstance('alchemy-furnace', 1, 'c');
  const d = makeTalentInstance('sword-bone', 2, 'd');
  assert.equal(checkSynthesis(a, b).ok, true);
  assert.equal(checkSynthesis(a, c).ok, false);
  assert.equal(checkSynthesis(a, d).ok, false);
  assert.equal(checkSynthesis(makeTalentInstance('sword-bone', 5, 'x'), makeTalentInstance('sword-azure', 5, 'y')).ok, false);
});

test('synthesis success upgrades star; failure consumes both into stardust', () => {
  const a = makeTalentInstance('sword-bone', 1, 'a');
  const b = makeTalentInstance('sword-azure', 1, 'b');

  const ok = synthesizeTalents([a, b], 'a', 'b', () => 0);
  assert.equal(ok.result.success, true);
  assert.equal(ok.inventory.length, 1);
  assert.equal(ok.inventory[0].stars, 2);
  assert.equal(getTalentDef(ok.inventory[0].defId)?.category, 'sword');

  const fail = synthesizeTalents([a, b], 'a', 'b', () => 0.99);
  assert.equal(fail.result.success, false);
  assert.equal(fail.inventory.length, 0);
  assert.equal(fail.result.stardustGained, 40);
  assert.equal(fail.result.result, undefined);
});

test('reward config matches S/A/B-D N-choose-M rules', () => {
  assert.deepEqual(rewardConfig('S'), { candidateCount: 8, pickCount: 3 });
  assert.deepEqual(rewardConfig('A'), { candidateCount: 5, pickCount: 2 });
  for (const rank of ['B', 'C', 'D'] as const) {
    assert.deepEqual(rewardConfig(rank), { candidateCount: 3, pickCount: 1 });
  }
  const pending = generatePendingReward('S', 'cultivation', 'run-1', () => 0.42);
  assert.equal(pending.candidateIds.length, 8);
  assert.equal(pending.pickCount, 3);
  assert.equal(new Set(pending.candidateIds).size, 8);
});

test('claimReward enforces pick count and grants talents plus dropped equipment', () => {
  const pending = generatePendingReward('A', 'cultivation', 'run-2', () => 0.1);
  pending.equipmentDefId = 'azure-sword';
  let meta: MetaProgress = { version: 1, stardust: 0, talents: [], equipment: [], loadout: { talentUids: [] }, pendingReward: pending };
  assert.throws(() => claimReward(meta, []), /需要选择/);
  const selected = pending.candidateIds.slice(0, pending.pickCount);
  const claimed = claimReward(meta, selected);
  assert.equal(claimed.talents.length, pending.pickCount);
  assert.equal(claimed.equipment.length, 1);
  assert.equal(claimed.pendingReward, undefined);
});

test('stardust shop deducts cost and refuses when insufficient', () => {
  const base: MetaProgress = { version: 1, stardust: 0, talents: [], equipment: [], loadout: { talentUids: [] } };
  assert.equal(buyTalentWithStardust(base, 'cultivation').talent, undefined);
  const rich: MetaProgress = { ...base, stardust: STORE_TALENT_COST + STORE_EQUIPMENT_COST };
  const boughtTalent = buyTalentWithStardust(rich, 'cultivation', 'sword', () => 0);
  assert.ok(boughtTalent.talent);
  assert.equal(boughtTalent.meta.stardust, STORE_EQUIPMENT_COST);
  const boughtEquip = buyEquipmentWithStardust(boughtTalent.meta, 'cultivation', () => 0);
  assert.ok(boughtEquip.equipment);
  assert.equal(boughtEquip.meta.stardust, 0);
});

test('loadout carries talents and equipment into the next run', () => {
  const talent = makeTalentInstance('sword-bone', 1, 't1');
  const equip = makeEquipmentInstance('azure-sword', 'e1');
  let meta: MetaProgress = {
    version: 1, stardust: 0, talents: [talent], equipment: [equip], loadout: { talentUids: [], equipmentUid: undefined },
  };
  assert.deepEqual(effectiveTalentStats(talent), { comprehension: 4, health: 2 });
  meta = toggleLoadoutTalent(meta, 't1');
  meta = setLoadoutEquipment(meta, 'e1');
  assert.deepEqual(meta.loadout.talentUids, ['t1']);
  assert.equal(meta.loadout.equipmentUid, 'e1');

  const state = createGame(cultivationScenario, 'local', 1);
  const before = { ...state.characters.player.stats };
  const boosted = applyLoadoutToState(state, meta);
  const player = boosted.characters.player;
  assert.ok(player.stats.comprehension > before.comprehension);
  assert.ok(player.memory.some((m) => m.includes('剑骨天成')));
  assert.ok(player.memory.some((m) => m.includes('青云剑')));

  // 存档往返
  const storage = memoryStorage();
  saveMeta(storage, meta);
  const loaded = loadMeta(storage);
  assert.equal(loaded.version, 2);
  assert.deepEqual(loaded.talents, meta.talents);
  assert.deepEqual(loaded.equipment, meta.equipment);
  assert.deepEqual(loaded.loadout, meta.loadout);
  assert.deepEqual(loaded.pendingRewards, []);
  assert.deepEqual(loaded.claimedRunIds, []);
});

test('loadout caps carried talents at three', () => {
  const talents = ['t1', 't2', 't3', 't4'].map((id, i) => makeTalentInstance(['sword-bone', 'sword-azure', 'alchemy-furnace', 'body-iron'][i], 1, id));
  let meta: MetaProgress = { version: 1, stardust: 0, talents, equipment: [], loadout: { talentUids: [] } };
  for (const t of talents) meta = toggleLoadoutTalent(meta, t.uid);
  assert.equal(meta.loadout.talentUids.length, 3);
});
