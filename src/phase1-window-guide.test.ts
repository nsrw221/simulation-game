import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { saveGame } from './core/save.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';

const SAVE_KEY = 'simulation-game:save:v1';
const urban = getBuiltinScenario('urban-life')!;

function setupDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { url: 'http://localhost/' });
  const win = dom.window;
  const storage = win.localStorage as unknown as KeyValueStorage;
  for (const [key, value] of Object.entries({
    window: win, document: win.document, localStorage: storage,
    FormData: win.FormData, Event: win.Event, HTMLElement: win.HTMLElement,
    HTMLButtonElement: win.HTMLButtonElement, HTMLTextAreaElement: win.HTMLTextAreaElement,
    HTMLInputElement: win.HTMLInputElement,
  })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  win.alert = () => undefined;
  win.localStorage.setItem('simulation-game:active-world', 'urban-life');
  return { dom, win, root: win.document.getElementById('app')!, storage };
}

function step(s: WorldState, action: string) {
  s.turn++;
  s.timeline.push({ year:s.year, month:s.month, week:1, age:28, title:'t', narration:'n', deltas:[], eventId:'life-'+action });
  urbanLifeRules.afterTurn!(s);
}
const start = () => createGame(urban, 'local', 20, { phase1Rules:true, storyEvents:false });

test('低精力、独立筹备和落选分别提前给出复查、外单与进修机会，过期不重开', () => {
  for (const [id, action] of [['g10','steady-work'], ['g11','indie-prep'], ['g12','accept-review']]) {
    const s = start();
    const me = s.characters[s.playerId];
    me.stats.health = id === 'g10' ? 19 : 60;
    me.stats.spirit = 45;
    if (id === 'g12') Object.assign(s.life!.goals.find(g=>g.id==='promotion')!,{id:'promotion',status:'cooldown',since:1,due:4});
    step(s,action);
    const find = () => s.life!.opportunities!.filter(o => o.id === 'opp-ev-'+id);
    assert.equal(find()[0]?.windowLeft, 3, id);
    for (let n=0;n<32;n++) step(s,action);
    assert.equal(find().length,1);
    assert.equal(find()[0].status,'missed');
  }
});

test('无条件不提前，常规配对优先，旧契约不生成窗口', () => {
  const s = start();
  s.characters[s.playerId].stats.spirit = 44;
  step(s,'indie-prep');
  assert.ok(!s.life!.opportunities!.some(o=>o.id.startsWith('opp-ev-')));
  s.turn=3;
  s.characters[s.playerId].stats.health=15;
  step(s,'steady-work');
  assert.deepEqual(s.life!.opportunities!.filter(o=>o.id.startsWith('opp-ev-')).map(o=>o.id), ['opp-ev-g01','opp-ev-g02']);
  const old = start();
  old.life!.contract=1;
  old.characters[old.playerId].stats.health=15;
  step(old,'steady-work');
  assert.ok(!old.life!.opportunities!.some(o=>o.id.startsWith('opp-ev-')));
});

test('限时导航按截止顺序排列，每组一个入口，只定位可执行卡片，不提交行动', async () => {
  const s = start();
  s.life!.cash=500;
  for(let i=0;i<4;i++) step(s,'socialize');
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules,urbanLifePriority);
  s.pending=(await driver.presentTurn(s,urban)).presentation;
  const { win, root, storage }=setupDom();
  try {
    assert.equal(saveGame(storage,SAVE_KEY,s).ok,true);
    mountApp(root,{lifeRules:urbanLifeRules});
    const before=storage.getItem(SAVE_KEY);
    const links=[...root.querySelectorAll<HTMLButtonElement>('[data-window-jump]')];
    assert.equal(links.filter(b=>b.dataset.windowJump?.startsWith('ev-g01-')).length,1);
    assert.match(links[0].textContent!, /本回合截止/);
    for(const link of links) {
      assert.ok(!link.hasAttribute('data-choice'));
      link.click();
      assert.equal(win.document.activeElement?.closest('[data-offer-id]')?.getAttribute('data-offer-id'),link.dataset.windowJump);
      assert.equal(storage.getItem(SAVE_KEY),before);
    }
  } finally { win.close(); }
});
