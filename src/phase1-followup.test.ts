import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession, type GameSessionDeps } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { REST_CHOICE_ID, REST_EVENT_ID, REST_RECOVERY_HEALTH } from './core/life-runtime.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import { advanceUrbanV2Events } from './scenarios/urban-events-v2.js';
import type { KeyValueStorage } from './core/storage.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

function makeDeps(storage: KeyValueStorage): GameSessionDeps {
  return {
    storage,
    saveKey: 'm24-followup',
    resolveScenario: (worldId) => {
      const scenario = getBuiltinScenario(worldId);
      assert.ok(scenario);
      return scenario;
    },
    initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules,
    lifePriority: urbanLifePriority,
  };
}

test('[A 回访过劳] seed11 回访扣精力归零进入过劳强休,不能作息绕过,刷新不重复且恢复后可行动', async () => {
  const storage = memoryStorage();
  const session = new GameSession(makeDeps(storage));
  const started = await session.start('local', false, (s) => ({ ...s, seed: 11, rngState: 11 }), { phase1Rules: true, storyEvents: false });
  assert.equal(started.ok, true);

  for (const id of [...Array(11).fill('life:prepare-skill'), 'life:project-advance', 'life:keep-job', 'life:ev-g05-x']) {
    const r = await session.choose(id);
    assert.equal(r.ok, true, `choose ${id} should succeed: ${r.error ?? ''}`);
  }

  const afterPenalty = session.getState()!;
  assert.equal(afterPenalty.turn, 14);
  assert.equal(afterPenalty.status, 'playing');
  assert.equal(afterPenalty.ending, undefined, '精力耗尽不得陨落');
  assert.equal(afterPenalty.life?.work, 'overwork', '回访归零必须进入过劳');
  assert.equal(afterPenalty.characters[afterPenalty.playerId].stats.health, 1, '过劳先恢复最低精力下限');
  assert.equal(afterPenalty.life?.until, 15);
  assert.equal(afterPenalty.pending?.eventId, REST_EVENT_ID, '下一待选必须是强制休整');
  assert.ok(afterPenalty.pending?.choices.some((c) => c.id === REST_CHOICE_ID));
  assert.ok(!afterPenalty.pending?.choices.some((c) => c.id === 'life:maintain-health'), '强休待选不得含作息按钮');

  const followupCauses = () => (session.getState()!.life?.causes ?? []).filter((c) => c.result === 'ev-g05-followup-x').length;
  assert.equal(followupCauses(), 1, '回访只结算一次');

  const escaped = await session.choose('life:maintain-health');
  assert.equal(escaped.ok, false, '过劳强休待选不能选作息绕过');
  assert.equal(session.getState()!.turn, 14, '拒绝选项不推进回合');

  const reloaded = new GameSession(makeDeps(storage));
  assert.equal(reloaded.getSnapshot().loadStatus, 'ok');
  assert.deepEqual(reloaded.getState(), session.getState(), '刷新后存档与待选无损一致');
  assert.equal(followupCauses(), 1, '刷新不重复结算回访');

  const rested = await reloaded.choose(REST_CHOICE_ID);
  assert.equal(rested.ok, true, `休整应成功: ${rested.error ?? ''}`);
  const afterRest = reloaded.getState()!;
  assert.equal(afterRest.turn, 15);
  assert.equal(afterRest.life?.work, 'normal');
  assert.equal(afterRest.life?.until, undefined);
  assert.ok(afterRest.characters[afterRest.playerId].stats.health >= REST_RECOVERY_HEALTH);
  assert.equal(afterRest.status, 'playing');
  const nextLifeAction = afterRest.pending?.choices.find((c) => c.id.startsWith('life:') && c.id !== REST_CHOICE_ID)
    ?? afterRest.pending?.choices[0];
  assert.ok(nextLifeAction, '恢复后必须有可行动选项');
  const resumed = await reloaded.choose(nextLifeAction.id);
  assert.equal(resumed.ok, true, `恢复后行动应成功: ${resumed.error ?? ''}`);
  assert.equal(reloaded.getState()!.turn, 16);
});

test('[A 回访过劳] 回访未归零不误入过劳,ended 局回访不改写', async () => {
  const storage = memoryStorage();
  const session = new GameSession(makeDeps(storage));
  await session.start('local', false, (s) => ({ ...s, seed: 11, rngState: 11 }), { phase1Rules: true, storyEvents: false });
  const base = structuredClone(session.getState()!);

  const openAtFour = structuredClone(base);
  openAtFour.turn = 13;
  openAtFour.life!.commitments.push('evp-g05-x-t13');
  openAtFour.life!.causes!.push({
    id: 'cause-ev-g05-x-12-0', turn: 12, kind: 'choice', result: 'ev-g05-x-chosen',
    change: [], visibility: 'public', causeIds: [],
  });
  openAtFour.characters[openAtFour.playerId].stats.health = 6;
  advanceUrbanV2Events(openAtFour);
  assert.equal(openAtFour.characters[openAtFour.playerId].stats.health, 2);
  assert.equal(openAtFour.life!.work, 'normal', '回访后精力仍为正不触发过劳');

  const ended = structuredClone(openAtFour);
  ended.status = 'ended';
  const snapshot = structuredClone(ended);
  advanceUrbanV2Events(ended);
  assert.deepEqual(ended, snapshot, 'ended 局 afterTurn 原样不动');
});
