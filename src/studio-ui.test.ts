import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountStudio } from './ui/studio.js';
import { STUDIO_KEY, studioSlot } from './scenarios/studio-save.js';
import { createGame } from './core/engine.js';
import { saveGame } from './core/save.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { LocalDriver } from './core/local-driver.js';
import { urbanLifeRules } from './scenarios/urban-life-v1.js';

const key = 'simulation-game:save:v1';
function fixture() {
  const dom = new JSDOM('<main></main>',{url:'https://example.org/?studio=1'});
  const storage = dom.window.localStorage;
  const root = dom.window.document.querySelector('main')!;
  const button = (s:string) => root.querySelector<HTMLButtonElement>(s)!;
  const read = () => studioSlot(storage).load().value!;
  return {storage,root,button,read};
}
const tick = () => new Promise(resolve=>setTimeout(resolve,10));

test('工作室后台只写试验槽，恢复待选时锁定，换视角与刷新不重复结算',async () => {
  const {storage,root,button,read} = fixture();
  storage.setItem(key,'damaged');
  await mountStudio(root,storage);
  button('[data-trial="direct"]').click();
  await tick();
  const small = button('[data-studio-action="small"]');
  small.click();
  assert.ok(!root.contains(small) || small.disabled);
  small.click();
  await tick();
  assert.equal(read().world.turn,1);
  button('[data-studio-action="back"]').click();
  await tick();
  assert.equal(read().world.turn,1);
  button('[data-trial="life:steady-work"]').click();
  await tick();
  const previous = read();
  assert.equal(previous.world.turn,2);
  await mountStudio(root,storage);
  assert.deepEqual(read(),previous);
  assert.equal(storage.getItem(key),'damaged');
  assert.equal(storage.length,3);
  storage.setItem(STUDIO_KEY,'{');
  storage.setItem(STUDIO_KEY+':backup','{');
  await mountStudio(root,storage);
  assert.match(root.textContent!,/损坏/);
  assert.equal(button('[data-trial="direct"]'),null);
});

test('自然创业从当前正式存档只读分支，再次核对过期待选',async () => {
  const {storage,root,button,read} = fixture();
  const scenario = getBuiltinScenario('urban-life')!;
  const world = createGame(scenario,'local',7,{phase1Rules:true});
  world.life!.cash = 1200;
  world.life!.commitments = ['indie-step-1','indie-step-2','indie-step-3','indie-ready'];
  Object.assign(world.characters[world.playerId].stats,{comprehension:55,spirit:45});
  world.life!.opportunities = [{id:'opp-independent',goalId:'project',stage:'independent',
    status:'offered',since:0,windowTurns:2,windowLeft:2,qualifiedWait:0,causeIds:[]}];
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules);
  const turn = await driver.presentTurn(world,scenario);
  world.pending = turn.presentation;
  world.rngState = turn.nextRngState;
  saveGame(storage,key,world);
  const saved = storage.getItem(key)!;
  await mountStudio(root,storage);
  storage.removeItem(key);
  button('[data-trial="found"]').click();
  await tick();
  assert.equal(storage.getItem(STUDIO_KEY),null);
  storage.setItem(key,saved);
  await mountStudio(root,storage);
  button('[data-trial="found"]').click();
  await tick();
  assert.equal(read().organization.cash,700);
  assert.equal(read().world.life!.cash,400);
  assert.equal(storage.getItem(key),saved);
});
