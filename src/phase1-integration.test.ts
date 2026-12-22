import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {createGame} from './core/engine.js';
import {ApiDriver} from './core/api-driver.js';
import {GameSession} from './core/session.js';
import {urbanLifeOpportunitySpecs, urbanLifePriority, urbanLifeRules} from './scenarios/urban-life-v1.js';
import {syncLifeOpportunities} from './core/life-opportunity.js';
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
  const waitForTurn = async (turn: number) => {
    for (let i = 0; i < 100; i++) {
      const state = saved();
      if (state?.turn === turn && state.pending) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('未收到第 ' + turn + ' 回合的待选');
  };
  try {
    win.localStorage.setItem('simulation-game:active-world','urban-life');
    mountApp(root);
    const toggle = root.querySelector<HTMLInputElement>('[data-action="toggle-urban-life"]');
    assert.ok(toggle && !toggle.checked);
    click('[data-action="toggle-urban-project-live"]');
    click('[data-action="toggle-urban-life"]');
    assert.equal(root.querySelector<HTMLInputElement>('[data-action="toggle-urban-project-live"]')!.checked,false);
    click('[data-action="start-local"]');
    await waitForTurn(0);
    assert.equal(saved().version,6);
    click('[data-choice="life:project-advance"]');
    await waitForTurn(1);
    const before = saved();
    assert.equal(before.life!.cash,800);
    assert.equal(before.life!.debt,800);
    const fresh = win.document.createElement('div');
    root.replaceWith(fresh);
    mountApp(fresh);
    assert.deepEqual(saved(),before);
    fresh.querySelector<HTMLButtonElement>('[data-choice="life:buy-tool"]')!.click();
    await waitForTurn(2);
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
    if (!autoPlay) assert.equal((await session.submitAction('休息')).ok, false);
    assert.equal(storage.get('test'),input);
  }
});

test('真实目录看海按相同种子推进，刷新不改变本地与模拟 API 的结算', async () => {
  let requests = 0;
  const run = async (mode: 'local' | 'api', seed: number, storyEvents: boolean) => {
    const storage = new Map<string, string>();
    const deps = {
      initialWorldId: urban.id, resolveScenario, saveKey: 'test',
      storage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k),
      },
      createDriver: () => mode === 'local' ? new LocalDriver() : new ApiDriver({
        baseUrl: 'http://127.0.0.1:9', apiKey: 'fixture', model: 'test',
        fetchImpl: async () => { requests++; throw new Error('不应联网'); },
      }),
      lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
    };
    let session = new GameSession(deps);
    assert.ok((await session.start(mode, true, s => ({...s, seed, rngState: seed}),
      { phase1Rules: true, storyEvents })).ok);
    const outcomes = [];
    for (let turn = 1; turn <= 50 && session.getState()!.status === 'playing'; turn++) {
      const result = await session.stepAuto();
      assert.ok(result.ok, [seed, turn, result.error].join(' '));
      const state = session.getState()!;
      assert.equal(state.turn, turn);
      outcomes.push([state.life, state.timeline.at(-1), state.rngState, state.status, state.ending]);
      if (turn % 4 === 1) {
        session = new GameSession(deps);
        assert.deepEqual(session.getState()!.life, state.life);
      }
    }
    return outcomes;
  };
  for (const storyEvents of [false, true]) for (const seed of [1, 5, 9]) {
    assert.deepEqual(await run('local', seed, storyEvents), await run('api', seed, storyEvents));
  }
  assert.equal(requests, 0);
});

test('已完成目标不重开，重复劳作只记首次经历，离职保留已达成事实', async () => {
  const session = new GameSession({
    initialWorldId: urban.id, resolveScenario, createDriver: () => new LocalDriver(),
    saveKey: 'test', storage: {getItem: () => null, setItem() {}, removeItem() {}},
    lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  });
  assert.ok((await session.start('local', false, s => s, {phase1Rules:true})).ok);
  const choose = async (id: string) => {
    const result = await session.choose('life:' + id);
    assert.ok(result.ok, id + ' ' + result.error);
    return session.getState()!;
  };
  const first = await choose('prepare-skill');
  assert.ok(first.timeline.at(-1)!.deltas?.some(d => d.key === 'health' && d.delta === -6));
  for (const id of ['prepare-skill','prepare-skill']) await choose(id);
  // 职业命令须经世界机会:资格等待≤3 可行动回合后出现。
  for (let step = 0; step < 4
    && urbanLifeRules.offers(session.getState()!).find((o) => o.id === 'apply-review')!.blocked; step += 1) {
    await choose('socialize');
  }
  await choose('apply-review');
  await choose('accept-review');
  for (const id of ['project-advance','project-work','project-work','project-return','project-return']) await choose(id);
  const state = session.getState()!;
  assert.equal(state.life!.history.filter(h => h.choiceId === 'project-work').length, 1);
  assert.ok(!state.pending!.choices.some(c => ['life:project-advance','life:reapply-review'].includes(c.id)));
  assert.doesNotMatch(urbanLifeRules.summary(state).join(''), /[a-z]+-[a-z]+/);
  const resigned = (await choose('resign')).life!.goals;
  assert.equal(resigned.find((g) => g.id === 'promotion')!.status, 'expired', '未达成的晋升随离职结束');
  assert.equal(resigned.find((g) => g.id === 'project')!.status, 'achieved', '已达成事实保留');
});

test('申请期间失去资格后过期，补足专业才能重申', () => {
  const state = createGame(urban, 'local', 5, {phase1Rules:true});
  const goal = state.life!.goals.find(g => g.id === 'promotion')!;
  Object.assign(goal, {status:'pursuing', due:1, reason:'review-pending'});
  state.turn = 1;
  state.flags.push('proven-skill');
  urbanLifeRules.afterTurn!(state);
  assert.equal(goal.status,'expired');
  assert.equal(goal.due, undefined);
  const available = () => urbanLifeRules.offers(state).filter(o => !o.blocked).map(o => o.id);
  assert.ok(!available().includes('reapply-review'));
  state.characters[state.playerId].stats.comprehension = 50;
  // 资格满足后机会最迟 3 个可行动回合内出现(单元路径直接同步机会)
  for (let i = 0; i < 3 && !available().includes('reapply-review'); i += 1) {
    state.turn += 1;
    syncLifeOpportunities(state, urbanLifeOpportunitySpecs(state));
    urbanLifeRules.afterTurn!(state);
  }
  assert.ok(available().includes('reapply-review'));
  assert.ok(!available().includes('accept-review'));
});
