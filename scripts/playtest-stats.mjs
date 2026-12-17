#!/usr/bin/env node
/** 可玩性自动试玩统计：多种子本地看海（自动首选项），统计事件覆盖、重复与兜底情况。 */
import { createGame, applyAutoTurn, attemptBreakthrough } from '../dist/core/engine.js';
import { LocalDriver } from '../dist/core/local-driver.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';
import { isCharacterDead } from '../dist/core/rules.js';

const worldId = process.argv[2] ?? 'cultivation';
const seedStart = Number(process.argv[3] ?? 1);
const seedCount = Number(process.argv[4] ?? 12);
const maxTurns = Number(process.argv[5] ?? 100);

async function playSeed(seed) {
  const scenario = getBuiltinScenario(worldId);
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', seed);
  const events = [];
  const titles = [];
  const gaps = new Map(); // eventId -> number[]
  const lastSeen = new Map();
  let interlude = 0;
  const realmSeen = new Set();
  let companionRequests = 0;
  let companionTitles = 0;
  const companionTitleSet = new Set();
  const legalityIssues = [];
  const initialPool = scenario.eventPool.filter((event) => event.weight > 0
    && (event.minRealm ?? 0) <= 0
    && (!event.requiredFlag)
    && (!event.excludedFlag)
    && (!event.requirement)).length;

  for (let turn = 0; turn < maxTurns && state.status === 'playing'; turn++) {
    // 看海模式照常在跨年自动突破前给出修仙修炼机会；此处复现自动回合逻辑
    const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
    const id = result.eventId ?? 'unknown';
    events.push(id);
    titles.push(result.title ?? '');
    if (id === 'quiet-interlude') interlude++;
    if (id === 'companion-request') {
      companionRequests++;
      companionTitleSet.add(result.title ?? '');
    }
    if (lastSeen.has(id)) {
      const gap = turn - lastSeen.get(id);
      if (!gaps.has(id)) gaps.set(id, []);
      gaps.get(id).push(gap);
    }
    lastSeen.set(id, turn);
    state = applyAutoTurn(state, result, nextRngState, scenario);
    realmSeen.add(state.characters.player.realmIndex);
    // 合法性：已故 NPC 不得在本回合被事件改写记忆/行动（年度演化寿终置死亡除外）
    for (const npc of Object.values(state.characters)) {
      if (npc.id === state.playerId) continue;
      const dead = isCharacterDead(npc);
      const changedThisYear = npc.lastActionYear === state.year && state.year > 1;
      if (dead && changedThisYear && !(npc.lastAction ?? '').includes('坐化')) {
        legalityIssues.push(`${npc.id} dead but acted year ${state.year}`);
      }
    }
  }
  const companionTitlesCount = companionTitleSet.size;
  const distinct = new Set(events);
  const gapAll = [...gaps.values()].flat();
  return {
    seed, turns: events.length, ended: state.status === 'ended', initialPool,
    distinct30: new Set(events.slice(0, 30)).size,
    distinctAll: distinct.size,
    distinctTitles: new Set(titles).size,
    repeats: events.length - distinct.size,
    companionRequests, companionTitles: companionTitlesCount,
    companionRepeatRatio: companionRequests ? +(1 - companionTitlesCount / companionRequests).toFixed(3) : null,
    minGap: gapAll.length ? Math.min(...gapAll) : null,
    avgGap: gapAll.length ? +(gapAll.reduce((a, b) => a + b, 0) / gapAll.length).toFixed(1) : null,
    interlude,
    realms: [...realmSeen].sort((a, b) => a - b),
    legalityIssues,
    npcDeathIssue: Object.values(state.characters).some((c) => c.id !== 'player' && !isCharacterDead(c) && (c.lastAction ?? '').includes('坐化')),
  };
}

const runs = [];
for (let i = 0; i < seedCount; i++) runs.push(await playSeed(seedStart + i));
const avg = (list) => +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(2);
const summary = {
  worldId, seeds: seedCount, maxTurns,
  initialPoolAvg: avg(runs.map((r) => r.initialPool)),
  distinct30Avg: avg(runs.map((r) => r.distinct30)),
  distinctAllAvg: avg(runs.map((r) => r.distinctAll)),
  turnsAvg: avg(runs.map((r) => r.turns)),
  repeatRateAvg: avg(runs.map((r) => +(r.turns ? (r.repeats / r.turns).toFixed(3) : 0))),
  minGapMin: Math.min(...runs.map((r) => r.minGap ?? Infinity).filter(Number.isFinite)),
  avgGapAvg: avg(runs.map((r) => r.avgGap ?? 0)),
  interludeAvg: avg(runs.map((r) => r.interlude)),
  companionRequestsAvg: avg(runs.map((r) => r.companionRequests ?? 0)),
  companionTitlesAvg: avg(runs.map((r) => r.companionTitles ?? 0)),
  legalityIssueCount: runs.reduce((n, r) => n + (r.legalityIssues?.length ?? 0), 0),
  endedCount: runs.filter((r) => r.ended).length,
  realmCoverage: runs.reduce((acc, r) => { r.realms.forEach((x) => acc.add(x)); return acc; }, new Set()),
};
console.log(JSON.stringify({ summary, runs }, (key, value) => (value instanceof Set ? [...value] : value), 2));
