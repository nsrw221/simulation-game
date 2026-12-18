import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalDriver } from './core/local-driver.js';
import { GameSession } from './core/session.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { guardRequestSource } from './scenarios/guard-request.js';
import { composeChoices, type EventSituation } from './core/event-composition.js';

test('seed 3: sect member checks prices, reloads, then posts them on the next guard request', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const store = new Map<string, string>();
  const open = () => new GameSession({
    storage: {
      getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v),
      removeItem: k => void store.delete(k),
    },
    saveKey: 'save', initialWorldId: scenario.id, resolveScenario: () => scenario,
    createDriver: () => new LocalDriver(),
  });
  let session = open();
  assert.ok((await session.start('local', false, s => ({ ...s, seed: 3, rngState: 3 }))).ok);
  for (let turn = 1; turn <= 40; turn++) {
    const player = session.getState()!.characters.player;
    if (player.stats.spirit >= 30 && player.realmIndex < 2) assert.ok(session.breakthrough().ok);
    const pending = session.getState()!.pending!;
    const id = turn === 21 ? 'check-herb-prices' : turn === 40 ? 'post-herb-prices' : pending.choices[0].id;
    const choice = pending.choices.find(c => c.id === id)!;
    assert.ok(choice, 'turn ' + turn);
    if (turn === 21 || turn === 40) {
      assert.equal(scenario.canAcceptApiEffect!(session.getState()!, choice.effect), false);
      session.dispose();
      session = open();
      assert.deepEqual(session.getState()!.pending, pending);
    }
    const before = session.getState()!;
    assert.ok((await session.choose(id)).ok);
    const after = session.getState()!;
    if (turn === 21) {
      assert.equal(after.characters.player.stats.health, before.characters.player.stats.health - 2);
      assert.ok(after.flags.includes('guard-prices-checked'));
    }
    if (turn === 40) {
      assert.ok(after.flags.includes('guard-prices-settled'));
      assert.ok(after.society!.stability > before.society!.stability);
    }
  }
  session.dispose();
});

test('guard source checks identity, realm, health, local history and prosperity', () => {
  const facts = { flags: ['sect-member'], playerRealm: 2, playerHealth: 3, prosperity: 49 };
  const situation: EventSituation = {
    archetypeId: 'companion-request', motive: 'guard', facts,
    participants: [{ id: 'npc_mo', name: '莫老樵', alive: true, traits: [], memory: [] }],
  };
  for (const change of [{ flags: [] }, { playerRealm: 1 }, { playerHealth: 2 }]) {
    assert.equal(guardRequestSource.applies({ ...situation, facts: { ...facts, ...change } }), false);
  }
  assert.equal(guardRequestSource.applies({ ...situation, motive: 'exploration' }), false);
  assert.equal(composeChoices(situation, [guardRequestSource])[0].id, 'check-herb-prices');
  facts.flags.push('guard-prices-checked');
  const pooled = composeChoices(situation, [guardRequestSource])[0];
  assert.equal(pooled.id, 'pool-herb-orders');
  assert.deepEqual(pooled.effect.society, { prosperity: 2 });
  facts.prosperity = 50;
  assert.equal(composeChoices(situation, [guardRequestSource])[0].id, 'post-herb-prices');
  facts.flags.push('guard-prices-settled');
  assert.equal(guardRequestSource.applies(situation), false);
});
