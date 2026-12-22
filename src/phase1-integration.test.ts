import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {createGame} from './core/engine.js';
import {GameSession} from './core/session.js';
import {urbanLifeRules, urbanLifePriority} from './scenarios/urban-life-v1.js';
import {isEventEligible, LocalDriver} from './core/local-driver.js';
import {getBuiltinScenario} from './scenarios/registry.js';
import {mountApp} from './ui/app.js';
import {resolveScenario} from './ui/world-editor.js';
import {loadGameResult} from './core/save.js';

const urban = getBuiltinScenario('urban-life')!;

test('urban-v1 新局与恢复使用同一版本故事，职业机会不再经过一次性抽取', () => {
  const current = createGame(urban, 'local', 5, {phase1Rules:true, storyEvents:true});
  const old = createGame(urban, 'local', 5, {storyEvents:true});
  const restored = resolveScenario(current.scenarioId, current.worldSnapshot);
  for (const scenario of [urban, restored]) {
    for (const state of [old, current]) {
      state.flags.push('proven-skill', 'promoted', 'lead');
      const actor = state.characters[state.playerId];
      actor.realmIndex = 2;
      actor.stats.comprehension = 60;
      actor.stats.spirit = 45;
      for (const id of ['urban-review', 'urban-lead', 'urban-partner']) {
        const event = scenario.eventPool.find(item => item.id === id)!;
        assert.equal(isEventEligible(state, scenario, event), !state.life, id);
      }
    }
    const stories = scenario.buildDynamicEvents!({...current,flags:[]});
    assert.equal(stories.length,280);
    // 固定内容和效果，变更需新目录，不能覆盖存量局。
    assert.equal(createHash('sha256').update(JSON.stringify(stories)).digest('hex'),'a5cda249ec5287eb487080365c00df5a4f9f07d041a3e531dd06d698824cd9a0');
    assert.equal(scenario.buildDynamicEvents!({...current,life:{...current.life!,stories:false}}).length,0);
    assert.equal(scenario.buildDynamicEvents!(old).length,280);
  }
});

test('都市首页显式切换，真实目录交易能从待选刷新后继续', async () => {
  const dom = new JSDOM('<div id="app"></div>', {url:'http://localhost/'});
  const win = dom.window;
  const globals = {window:win, document:win.document, localStorage:win.localStorage,
    FormData:win.FormData, Event:win.Event, HTMLElement:win.HTMLElement, HTMLButtonElement:win.HTMLButtonElement,
    HTMLTextAreaElement:win.HTMLTextAreaElement, HTMLInputElement:win.HTMLInputElement};
  for (const [key,value] of Object.entries(globals)) Object.defineProperty(globalThis,key,{value,configurable:true});
  const root = win.document.querySelector<HTMLElement>('#app')!;
  const saved = () => loadGameResult(win.localStorage,'simulation-game:save:v1').value!;
  const click = (key:string) => {
    const el = root.querySelector<HTMLButtonElement>(key);
    assert.ok(el && !el.disabled, key);
    el.click();
  };
  const idle = async () => { await new Promise(resolve=>setTimeout(resolve,10)); };
  try {
    win.localStorage.setItem('simulation-game:active-world','urban-life');
    mountApp(root);
    const toggle = root.querySelector<HTMLInputElement>('[data-action="toggle-urban-life"]');
    assert.ok(toggle && !toggle.checked);
    click('[data-action="toggle-urban-project-live"]');
    click('[data-action="toggle-urban-life"]');
    assert.equal(root.querySelector<HTMLInputElement>('[data-action="toggle-urban-project-live"]')!.checked,false);
    click('[data-action="start-local"]');
    await idle();
    assert.equal(saved().version,6);
    click('[data-choice="life:project-advance"]');
    await idle();
    const before = saved();
    assert.equal(before.life!.cash,800);
    assert.equal(before.life!.debt,800);
    const fresh = win.document.createElement('div');
    root.replaceWith(fresh);
    mountApp(fresh);
    assert.deepEqual(saved(),before);
    fresh.querySelector<HTMLButtonElement>('[data-choice="life:buy-tool"]')!.click();
    await idle();
    assert.equal(saved().life!.cash,600);
    assert.equal(saved().life!.items.workstation,1);
    assert.equal(saved().turn,before.turn+1);
    fresh.querySelector<HTMLButtonElement>('[data-action="restart"]')!.click();
    assert.ok(fresh.querySelector('[data-action="toggle-urban-life"]'), '读档重开后仍能显式选择新局规则');
  } finally { win.close(); }
});

test('待选读档后按冻结目录验证，篡改效果和顺序均不能手动或自动提交', async () => {
  const raw = createGame(urban,'local',1,{phase1Rules:true});
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules, urbanLifePriority);
  const {presentation,nextRngState} = await driver.presentTurn(raw,urban);
  for (const autoPlay of [true,false]) for (const corruptEffect of [true,false]) {
    const pending = structuredClone(presentation);
    if (corruptEffect) pending.choices[0].effect = {stats:{health:10}};
    else pending.choices.reverse();
    const input = JSON.stringify({...raw,pending,rngState:nextRngState,autoPlay});
    const storage = new Map([['test',input]]);
    const session = new GameSession({
      initialWorldId:urban.id, resolveScenario, createDriver:()=>new LocalDriver(),
      storage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>void storage.set(k,v),removeItem:k=>void storage.delete(k)},
      saveKey:'test',lifeRules:urbanLifeRules,lifePriority:urbanLifePriority,
    });
    const result = autoPlay ? await session.stepAuto() : await session.choose(pending.choices[0].id);
    assert.equal(result.ok,false);
    assert.equal(storage.get('test'),input);
  }
});
