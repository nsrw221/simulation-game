import { urbanGuidance } from './ui/app.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve as pathResolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createGame } from './core/engine.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import type { WorldState } from './core/types.js';
import type { KeyValueStorage } from './core/storage.js';

const scenario = getBuiltinScenario('urban-life')!;
const SAVE_KEY = 'simulation-game:save:v1';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

function baseV2(seed = 5, cash = 1000): WorldState {
  const s = createGame(scenario, 'local', seed, { phase1Rules: true, storyEvents: false });
  s.life!.cash = cash;
  return s;
}

function resolveLife(state: WorldState, offerId: string): WorldState {
  const r = urbanLifeRules.resolve(state, {
    runId: state.runId ?? '', turn: state.turn, eventId: 'test', choiceId: `life:${offerId}`,
  });
  assert.ok(r.ok, `${offerId} should resolve: ${r.ok ? '' : r.reason}`);
  return r.state;
}

test('[迭代A 熟练津贴] 履职三次加主管好感60加专业/人脉/工具条件后稳健履职给熟练津贴且文案收入与实收一致', () => {
  const dutyOnly = baseV2(5, 500);
  dutyOnly.life!.commitments = ['duty-1', 'duty-2', 'duty-3'];
  dutyOnly.characters.player.stats.comprehension = 45;
  dutyOnly.characters.player.stats.spirit = 35;
  dutyOnly.characters['npc-mentor'].affinity = 60;

  const unproven = structuredClone(dutyOnly);
  unproven.characters['npc-mentor'].affinity = 55;

  const skilled = structuredClone(dutyOnly);
  skilled.characters.player.stats.comprehension = 55;

  const incomeOf = (s: WorldState) => {
    const offer = urbanLifeRules.offers(s).find((o) => o.id === 'steady-work')!;
    const m = /收入\s*(\d+)/.exec(offer.risks.join('；'));
    assert.ok(m, '稳健履职 risks 公开收入数值');
    return Number(m![1]);
  };

  const baseIncome = incomeOf(dutyOnly);
  const skilledIncome = incomeOf(skilled);
  assert.equal(skilledIncome - baseIncome, 25, '主管好感 60 且有专业积累的熟练津贴 +25 单列在收入内');
  assert.equal(baseIncome - incomeOf(unproven), 10, '主管好感 55 只有原有履职津贴口径,好感 60 才加 +10');
  assert.equal(skilledIncome - incomeOf(unproven), 35, '好感 60 津贴 +10 与熟练津贴 +25 同时兑现');
  assert.equal(incomeOf({ ...skilled, autoPlay: true }), skilledIncome, '手动与看海收入一致');

  const cashBefore = skilled.life!.cash;
  const after = resolveLife(skilled, 'steady-work');
  assert.equal(after.life!.cash - cashBefore, skilledIncome, '实收现金与文案收入完全一致');

  // 工具或人脉路径也可触发熟练津贴
  const toolReady = structuredClone(dutyOnly);
  toolReady.life!.commitments.push('tool-ready');
  assert.equal(incomeOf(toolReady), skilledIncome, '备好工具同样触发熟练津贴');
  const networked = structuredClone(dutyOnly);
  networked.characters.player.stats.spirit = 45;
  assert.equal(incomeOf(networked), skilledIncome, '人脉积累同样触发熟练津贴');

  // v1 旧契约主动选项集与 label 保持原样(不含 v2 稳健履职/作息/独立准备)
  const v1 = structuredClone(skilled);
  v1.life!.contract = 1;
  v1.life!.catalog = 'urban-v1';
  v1.life!.commitments = [];
  v1.characters.player.stats.comprehension = 45;
  const v1Fresh = baseV2(5, 1000);
  v1Fresh.life!.contract = 1;
  v1Fresh.life!.catalog = 'urban-v1';
  v1Fresh.life!.commitments = [];
  v1Fresh.life!.cash = v1.life!.cash;
  assert.deepEqual(urbanLifeRules.offers(v1), urbanLifeRules.offers(v1Fresh), 'v1 旧契约选项集与文案完全不变');
});

test('[迭代A 低精力作息] 经历强休后低精力档恢复更强且代价明确,20以下与50以上保持口径', () => {
  const rested = baseV2(5, 200);
  rested.characters.player.stats.health = 35;
  rested.timeline = [...rested.timeline, {
    year: rested.year, month: rested.month, week: rested.week, age: rested.characters.player.age,
    title: '强制休整', narration: 'n', deltas: [], eventId: 'life-rest',
  }];
  const lowOffer = urbanLifeRules.offers(rested).find((o) => o.id === 'maintain-health')!;
  assert.equal(lowOffer.label, '规律作息');
  assert.match(lowOffer.costs.join('；'), /50/);
  assert.match(lowOffer.risks.join('；'), /恢复精力\s*16/);
  const afterLow = resolveLife(rested, 'maintain-health');
  assert.equal(afterLow.life!.cash, 150, '仍花 50 现金,非无条件回血');
  assert.equal(afterLow.characters.player.stats.health, 51, '精力 20-49 档恢复 16');

  const naive = structuredClone(rested);
  naive.timeline = naive.timeline.filter((entry) => entry.eventId !== 'life-rest');
  assert.match(urbanLifeRules.offers(naive).find((o) => o.id === 'maintain-health')!.risks.join('；'), /恢复精力\s*8/);
  assert.equal(resolveLife(naive, 'maintain-health').characters.player.stats.health, 43, '未经历强休保持原恢复 8');

  const veryLow = structuredClone(rested);
  veryLow.characters.player.stats.health = 10;
  assert.match(urbanLifeRules.offers(veryLow).find((o) => o.id === 'maintain-health')!.risks.join('；'), /恢复精力\s*8/);
  assert.equal(resolveLife(veryLow, 'maintain-health').characters.player.stats.health, 18, '20 以下恢复 8 与既有精力提示一致');

  const mid = structuredClone(rested);
  mid.characters.player.stats.health = 60;
  assert.equal(resolveLife(mid, 'maintain-health').characters.player.stats.health, 68, '50 以上恢复 8 不变');

  mid.characters.player.stats.health = 98;
  assert.match(urbanLifeRules.offers(mid).find(o => o.id === 'maintain-health')!.risks.join(''), /恢复精力 2（/);
  assert.equal(resolveLife(mid, 'maintain-health').characters.player.stats.health, 100);

  const poor = baseV2(5, 30);
  poor.characters.player.stats.health = 35;
  assert.equal(urbanLifeRules.check(poor, { runId: poor.runId ?? '', turn: poor.turn, eventId: 't', choiceId: 'life:maintain-health' }).ok, false);
});

test('[迭代A 过劳补救] 强制休整完成后恢复到返岗缓冲线,普通非休整回合不无条件回血', async () => {
  const storage = memoryStorage();
  const deps: GameSessionDeps = {
    storage, saveKey: SAVE_KEY, resolveScenario: () => scenario, initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(), lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  };
  const session = new GameSession(deps);
  assert.equal((await session.start('local', false, (s) => ({ ...s, seed: 11, rngState: 11 }), { phase1Rules: true, storyEvents: false })).ok, true);
  for (let i = 0; i < 12; i += 1) {
    assert.equal((await session.choose('life:prepare-skill')).ok, true);
  }
  const overwork = session.getState()!;
  assert.equal(overwork.life?.work, 'overwork');
  assert.match(urbanGuidance(overwork).energy, /返岗.*32/);
  assert.equal(overwork.pending?.eventId, 'life-rest');

  assert.equal((await session.choose('life:rest')).ok, true);
  const afterRest = session.getState()!;
  assert.equal(afterRest.life?.work, 'normal');
  const healthBefore = overwork.characters.player.stats.health;
  assert.ok(afterRest.characters.player.stats.health >= 32, `过劳强休后应有返岗缓冲(≥32),实得 ${afterRest.characters.player.stats.health}`);
  const restEntry = afterRest.timeline.at(-1)!;
  assert.equal(restEntry.eventId, 'life-rest');
  const healthDelta = restEntry.deltas.find((d) => d.key === 'health');
  assert.equal(healthDelta?.delta, afterRest.characters.player.stats.health - healthBefore,
    '时间线精力差值与实收一致(显示多少实收多少)');

  const reloaded = new GameSession(deps);
  assert.deepEqual(reloaded.getState(), afterRest, '读档不重复补加恢复');

  const ordinary = baseV2(9, 100);
  ordinary.characters.player.stats.health = 25;
  ordinary.timeline = [...ordinary.timeline, {
    year: ordinary.year, month: ordinary.month, week: ordinary.week, age: ordinary.characters.player.age,
    title: '普通行动', narration: 'n', deltas: [], eventId: 'life-socialize',
  }];
  urbanLifeRules.afterTurn!(ordinary);
  assert.equal(ordinary.characters.player.stats.health, 25, '普通非强休回合不触发过劳缓冲回血');
});

test('[迭代A 独立准备分阶段] 三次准备每次有界兑现好感积累,可嵌在不同顺序且不无限刷', () => {
  let st = baseV2(8, 1000);
  const mentor0 = 60;
  st.characters['npc-mentor'].affinity = mentor0;
  for (let step = 1; step <= 3; step += 1) {
    const offer = urbanLifeRules.offers(st).find((o) => o.id === 'indie-prep')!;
    assert.equal(offer.label, '独立项目准备');
    assert.match(offer.risks.join('；'), new RegExp(`第\\s*${step}/3|${step}/3`));
    const cash0 = st.life!.cash;
    st = resolveLife(st, 'indie-prep');
    assert.equal(st.life!.cash, cash0 - 200, '每次准备基础现金成本不变');
    assert.equal(st.characters['npc-mentor'].affinity, Math.min(100, mentor0 + 3 * step), '主管好感 60 以上时每段独立准备兑现好感积累 +3');
  }
  assert.ok(st.life!.commitments.includes('indie-ready'));

  const cold = baseV2(8, 1000);
  cold.characters['npc-mentor'].affinity = 55;
  const coldOut = resolveLife(cold, 'indie-prep');
  assert.equal(coldOut.characters['npc-mentor'].affinity, 55, '主管好感不足 60 时不预支好感,与冻结种子轨迹兼容');

  const check = urbanLifeRules.check(st, { runId: st.runId ?? '', turn: st.turn, eventId: 't', choiceId: 'life:indie-prep' });
  assert.equal(check.ok, false);
  assert.equal(!check.ok ? check.reason : '', 'indie-ready-done', '满三次后不能继续刷准备');
});

test('[迭代A 小样硬指标] seeds 1-40 random-seas 过劳总次数与百回合未完成低于基线,过劳局数不增', async () => {
  const mod = await import(pathToFileURL(pathResolve('scripts/phase1-strategies.mjs')).href);
  let owRuns = 0, owEntries = 0, still = 0, unexpectedDeath = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const r = await mod.simulateSeedForCheck('random-seas', seed, 100, false);
    const s = r.summary;
    if (s.rest.overworkRuns > 0) owRuns += 1;
    owEntries += s.rest.overworkEntries;
    if (s.exitReason === 'still-playing') still += 1;
    if (s.unexpectedDeath) unexpectedDeath += 1;
  }
  assert.equal(unexpectedDeath, 0, '随机看海非预期死亡保持 0');
  // 基线 5bdd438 实测: owRuns=31, owEntries=103, still=26
  assert.ok(owRuns <= 31, `过劳局数应不高于基线 31,实测 ${owRuns}`);
  assert.ok(owEntries < 103, `过劳次数应低于基线 103,实测 ${owEntries}`);
  assert.ok(still < 26, `百回合未完成应低于基线 26,实测 ${still}`);
});
