import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp, urbanGuidance } from './ui/app.js';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { saveGame } from './core/save.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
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

function memoryMapStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

async function buildSeed49PostLicense(): Promise<WorldState> {
  const storage = memoryMapStorage();
  const deps: GameSessionDeps = {
    storage, saveKey: SAVE_KEY, resolveScenario: () => urban, initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(), lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  };
  const session = new GameSession(deps);
  assert.equal((await session.start('local', false, (s) => ({ ...s, seed: 2958526563, rngState: 2958526563 }), { phase1Rules: true, storyEvents: true })).ok, true);
  while (session.getState()!.turn < 48) {
    const cur = session.getState()!;
    const ids = cur.pending!.choices.map((c) => c.id);
    const health = cur.characters[cur.playerId].stats.health;
    const ready = cur.life!.commitments.includes('indie-ready');
    let pick: string;
    if (health < 28 && cur.life!.cash >= 50 && ids.includes('life:maintain-health')) pick = 'life:maintain-health';
    else if (!ready && cur.life!.cash >= 1120 && ids.includes('life:indie-prep')) pick = 'life:indie-prep';
    else if (cur.characters[cur.playerId].stats.spirit < 50 && health >= 20 && ids.includes('life:socialize')) pick = 'life:socialize';
    else if (cur.characters[cur.playerId].stats.comprehension < 55 && health >= 20 && ids.includes('life:prepare-skill')) pick = 'life:prepare-skill';
    else if (ids.includes('life:steady-work')) pick = 'life:steady-work';
    else pick = ids.find((id) => !id.startsWith('life:')) ?? ids[0];
    assert.equal((await session.choose(pick)).ok, true);
  }
  const pre = session.getState()!;
  assert.equal(pre.life!.opportunities!.find((o) => o.id === 'opp-independent')?.status, 'offered');
  assert.ok(pre.pending!.choices.some((c) => c.id === 'life:license-project'));
  assert.equal((await session.choose('life:license-project')).ok, true);
  const post = session.getState()!;
  assert.equal(post.turn, 49);
  assert.equal(post.life!.opportunities!.find((o) => o.id === 'opp-independent')?.status, 'declined');
  return post;
}

test('[B 筹资提示] 永久放弃独立后 funding 隐藏但强休/精力保留;临时错过/过窗仍可提示;带债与旧局隔离', async () => {
  const post = await buildSeed49PostLicense();
  const gClosed = urbanGuidance(post);
  assert.equal(gClosed.funding, '', 'declined 后不再显示独立筹资');
  assert.deepEqual(Object.keys(gClosed).sort(), ['energy', 'funding']);

  // 强休与精力提示不受筹资隐藏影响
  const overwork = structuredClone(post);
  overwork.life!.work = 'overwork';
  overwork.life!.until = overwork.turn + 1;
  assert.match(urbanGuidance(overwork).energy, /强制休整|20/);

  // 临时错过(missed)与资格重进(qualifying)/过期(expired)仍可提示
  for (const status of ['missed', 'expired', 'qualifying'] as const) {
    const temp = structuredClone(post);
    const opp = temp.life!.opportunities!.find((o) => o.id === 'opp-independent')!;
    opp.status = status;
    opp.windowLeft = status === 'qualifying' ? 0 : opp.windowLeft;
    assert.notEqual(urbanGuidance(temp).funding, '', `${status} 非永久关闭仍可显示筹资`);
  }

  // 未关闭且带债时保留清债提醒
  const withDebt = structuredClone(post);
  const opp = withDebt.life!.opportunities!.find((o) => o.id === 'opp-independent')!;
  opp.status = 'offered';
  opp.windowLeft = 1;
  withDebt.life!.debt = 800;
  assert.match(urbanGuidance(withDebt).funding, /清债另需 800.*最高 B/);

  // 旧契约与终局隔离
  const legacy = structuredClone(post);
  legacy.life!.contract = 1;
  assert.deepEqual(urbanGuidance(legacy), { funding: '', energy: '' });
  const ended = structuredClone(post);
  ended.status = 'ended';
  assert.deepEqual(urbanGuidance(ended), { funding: '', energy: '' });
});

test('[B 筹资提示] 种子2958526563第49回合授权后 JSDOM 面板隐藏筹资卡且不修改持久化待选', async () => {
  const post = await buildSeed49PostLicense();
  const { win, root, storage } = setupDom();
  assert.equal(saveGame(storage, SAVE_KEY, post).ok, true);
  const rawBefore = storage.getItem(SAVE_KEY);
  mountApp(root, { lifeRules: urbanLifeRules });
  assert.equal(root.querySelector('[data-funding-tip]'), null, '授权关闭后 DOM 不渲染独立筹资提示');
  assert.equal(storage.getItem(SAVE_KEY), rawBefore, '挂载渲染不改写持久化存档/待选');
  const goBtn = root.querySelector<HTMLButtonElement>('[data-offer-id="go-independent"] button');
  assert.ok(goBtn);
  assert.equal(goBtn!.disabled, true);
  assert.doesNotMatch(root.querySelector('[data-life-panel]')!.textContent ?? '', /evp-/);
  win.close();
});

test('[B 卡片文案] 收益与留任津贴不挂在风险标签下,互斥/窗口/签约退还标签清晰', async () => {
  let cur = createGame(urban, 'local', 20, { phase1Rules: true, storyEvents: false });
  cur.life!.cash = 500;
  const step = (st: WorldState) => {
    const n = structuredClone(st);
    n.turn += 1;
    n.timeline.push({ year: n.year, month: n.month, week: 1, age: 28, title: 't', narration: 'n', deltas: [], eventId: 'life-socialize' });
    urbanLifeRules.afterTurn!(n);
    return n;
  };
  for (let i = 0; i < 4; i += 1) cur = step(cur);
  const driver = new LocalDriver();
  driver.setLifeRules(urbanLifeRules, urbanLifePriority);
  const { presentation } = await driver.presentTurn(cur, urban);
  const st: WorldState = { ...cur, pending: presentation };

  const { win, root, storage } = setupDom();
  assert.equal(saveGame(storage, SAVE_KEY, st).ok, true);
  mountApp(root, { lifeRules: urbanLifeRules });

  const aCard = root.querySelector<HTMLElement>('[data-offer-id="ev-g01-a"]')!;
  assert.ok(aCard);
  const detailsText = aCard.querySelector('.life-offer-details')!.textContent ?? '';
  assert.match(detailsText, /收益与说明/);
  assert.doesNotMatch(detailsText, /风险：即时收益/);
  assert.match(detailsText, /互斥/);
  assert.match(detailsText, /过窗/);
  assert.equal(detailsText.split('窗口剩余').length - 1, 1, '窗口剩余只出现一次');

  const keepCard = root.querySelector<HTMLElement>('[data-offer-id="keep-job"]')!;
  assert.match(keepCard.textContent ?? '', /留任津贴/);
  assert.doesNotMatch(keepCard.textContent ?? '', /风险：留任津贴/);
  win.close();

  const signState = structuredClone(st);
  signState.life!.cash = 1500;
  signState.life!.debt = 1500;
  signState.life!.commitments.push('exclusive-signed');
  signState.life!.commitments = signState.life!.commitments.filter((c) => c !== 'project-sponsor');
  const { presentation: p2 } = await driver.presentTurn(signState, urban);
  signState.pending = p2;
  const d2 = setupDom();
  assert.equal(saveGame(d2.storage, SAVE_KEY, signState).ok, true);
  mountApp(d2.root, { lifeRules: urbanLifeRules });
  const repayCard = d2.root.querySelector<HTMLElement>('[data-offer-id="project-return"]');
  assert.ok(repayCard);
  assert.match(repayCard!.textContent ?? '', /退还签约金/);
  assert.match(urbanGuidance(signState).funding, /清债另需 1500/);
  d2.win.close();
});

test('[B 强休与回访] 授权关闭后强休提示仍显示,回访反馈区可见且不泄露 evp 标记', async () => {
  const post = await buildSeed49PostLicense();
  const overwork = structuredClone(post);
  overwork.life!.work = 'overwork';
  overwork.life!.until = overwork.turn + 1;
  overwork.life!.causes!.push({
    id: 'c-fu-ui', turn: overwork.turn, kind: 'outcome', result: 'ev-g05-followup-a',
    change: [{ path: 'player.comprehension', before: 57, after: 62 }],
    visibility: 'public', causeIds: [], actorId: overwork.playerId,
  });
  // 构造强休 pending
  const restPending = {
    eventId: 'life-rest', title: '强制休整', narration: '休整', source: 'local' as const,
    choices: [{ id: 'life:rest', label: '休整一回合，精力至少恢复至 20', outcomeText: '', effect: {} }],
  };
  const state = { ...overwork, pending: restPending };
  const { win, root, storage } = setupDom();
  assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
  mountApp(root, { lifeRules: urbanLifeRules });
  assert.equal(root.querySelector('[data-funding-tip]'), null);
  assert.ok(root.querySelector('[data-energy-tip]'));
  assert.match(root.querySelector('[data-energy-tip]')!.textContent ?? '', /强制休整.*20/);
  const fb = root.querySelector<HTMLElement>('[data-life-feedback]');
  assert.ok(fb, '回访反馈区存在');
  assert.match(fb!.textContent ?? '', /后续回访/);
  assert.doesNotMatch(fb!.textContent ?? '', /evp-|cause-ev/);
  win.close();
});
