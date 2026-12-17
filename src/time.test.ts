import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import {
  DAYS_PER_MONTH, DAYS_PER_WEEK, DAYS_PER_YEAR,
  advanceByUnit, advanceDate, advanceWorldClock, compareDates, dateToDayIndex,
  dayIndexToDate, formatDate, normalizeGameDate, timeUnitToDays, worldClockDate,
} from './core/time.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import { cultivationScenario } from './scenarios/cultivation.js';

const waitChoice = {
  id: 'wait', label: '静待时机', outcomeText: '日子平静地过去了一个月。', effect: {},
};

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

test('[CONTRACT] date and integer day-index conversion round-trips across the calendar', () => {
  const samples = [
    { year: 1, month: 1, week: 1, day: 1 },
    { year: 1, month: 1, week: 1, day: 7 },
    { year: 1, month: 5, week: 3, day: 4 },
    { year: 1, month: 12, week: 4, day: 7 },
    { year: 2, month: 1, week: 1, day: 1 },
    { year: 7, month: 9, week: 2, day: 6 },
  ];
  for (const date of samples) {
    const index = dateToDayIndex(date);
    assert.deepEqual(dayIndexToDate(index), date);
    assert.equal(dateToDayIndex(dayIndexToDate(index)), index);
  }
  assert.equal(dateToDayIndex({ year: 2, month: 1, week: 1, day: 1 }), DAYS_PER_YEAR);
  assert.equal(DAYS_PER_YEAR, 336);
  assert.equal(DAYS_PER_MONTH, 28);
  assert.equal(DAYS_PER_WEEK, 7);
  assert.throws(() => dayIndexToDate(-1), /非法的时间坐标/);
  assert.deepEqual(normalizeGameDate({ year: 1, month: 99, week: 0, day: 99 }), { year: 1, month: 12, week: 1, day: 7 });
});

test('[CONTRACT] time unit durations and mid-month/mid-year advances preserve offsets', () => {
  assert.equal(timeUnitToDays('week'), 7);
  assert.equal(timeUnitToDays('month'), 28);
  assert.equal(timeUnitToDays('quarter'), 84);
  assert.equal(timeUnitToDays('year'), 336);
  assert.equal(timeUnitToDays('quarter', 4), 336);
  assert.throws(() => timeUnitToDays('month', -1), /非法的时间推进数量/);

  const midMonth = { year: 1, month: 5, week: 3, day: 4 };
  assert.deepEqual(advanceByUnit(midMonth, 'week').date, { year: 1, month: 5, week: 4, day: 4 });
  assert.deepEqual(advanceByUnit(midMonth, 'month').date, { year: 1, month: 6, week: 3, day: 4 });
  assert.deepEqual(advanceByUnit(midMonth, 'quarter').date, { year: 1, month: 8, week: 3, day: 4 });
  assert.deepEqual(advanceByUnit(midMonth, 'year').date, { year: 2, month: 5, week: 3, day: 4 });
});

test('[CONTRACT] week, month, quarter and year boundaries are detected from any offset', () => {
  const weekEdge = advanceDate({ year: 1, month: 12, week: 4, day: 7 }, 7);
  assert.deepEqual(weekEdge.date, { year: 2, month: 1, week: 1, day: 7 });
  assert.deepEqual(weekEdge.crossed, { weeks: 1, months: 1, quarters: 1, years: 1 });

  const monthEdge = advanceByUnit({ year: 1, month: 12, week: 3, day: 1 }, 'month');
  assert.deepEqual(monthEdge.date, { year: 2, month: 1, week: 3, day: 1 });
  assert.equal(monthEdge.crossed.months, 1);
  assert.equal(monthEdge.crossed.quarters, 1);
  assert.equal(monthEdge.crossed.years, 1);

  const withinQuarter = advanceByUnit({ year: 1, month: 2, week: 2, day: 1 }, 'month');
  assert.equal(withinQuarter.crossed.months, 1);
  assert.equal(withinQuarter.crossed.quarters, 0);
  assert.equal(withinQuarter.crossed.years, 0);

  const quarterEdge = advanceByUnit({ year: 2, month: 10, week: 4, day: 2 }, 'quarter');
  assert.deepEqual(quarterEdge.date, { year: 3, month: 1, week: 4, day: 2 });
  assert.equal(quarterEdge.crossed.months, 3);
  assert.equal(quarterEdge.crossed.quarters, 1);
  assert.equal(quarterEdge.crossed.years, 1);
  assert.equal(compareDates(quarterEdge.date, { year: 2, month: 10, week: 4, day: 2 }), 84);
});

test('[CONTRACT] advancing one year equals twelve months or four quarters in the pure clock layer', () => {
  const start = { year: 3, month: 4, week: 2, day: 5 };
  const once = advanceByUnit(start, 'year');
  let monthly = start;
  let monthCrossings = 0;
  let yearCrossings = 0;
  for (let i = 0; i < 12; i++) {
    const step = advanceByUnit(monthly, 'month');
    monthly = step.date;
    monthCrossings += step.crossed.months;
    yearCrossings += step.crossed.years;
  }
  let quarterly = start;
  for (let i = 0; i < 4; i++) quarterly = advanceByUnit(quarterly, 'quarter').date;
  let weekly = start;
  for (let i = 0; i < 48; i++) weekly = advanceByUnit(weekly, 'week').date;

  assert.deepEqual(monthly, once.date);
  assert.deepEqual(quarterly, once.date);
  assert.deepEqual(weekly, once.date);
  assert.equal(monthCrossings, 12);
  assert.equal(yearCrossings, 1);
  assert.equal(dateToDayIndex(once.date) - dateToDayIndex(start), DAYS_PER_YEAR);
});

test('[CONTRACT] world clock adapter defaults missing month/week for legacy states', () => {
  assert.deepEqual(worldClockDate({ year: 2 }), { year: 2, month: 1, week: 1, day: 1 });
  const result = advanceWorldClock({ year: 1, month: 12, week: 4 }, 'month');
  assert.deepEqual(result.date, { year: 2, month: 1, week: 4, day: 1 });
});

test('[CONTRACT] engine month/year advances from mid-month preserve week and month offsets', () => {
  let state = createGame(cultivationScenario, 'local', 42);
  state.month = 5;
  state.week = 3;
  state.timeUnit = 'month';
  const afterMonth = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  assert.equal(afterMonth.year, 1);
  assert.equal(afterMonth.month, 6);
  assert.equal(afterMonth.week, 3);
  assert.equal(afterMonth.characters.player.age, 16);
  assert.equal(afterMonth.characters.npc_su.lastActionYear, undefined);

  const yearly = { ...afterMonth, timeUnit: 'year' as const };
  const afterYear = applyChoice(yearly, waitChoice, yearly.rngState, cultivationScenario);
  assert.equal(afterYear.year, 2);
  assert.equal(afterYear.month, 6);
  assert.equal(afterYear.week, 3);
  assert.equal(afterYear.characters.player.age, 17);
  assert.equal(afterYear.characters.npc_su.lastActionYear, 2);
  assert.equal(afterYear.timeline.at(-1)?.month, 6);
  assert.equal(afterYear.timeline.at(-1)?.week, 3);
});

test('[COMPAT] mid-month/week save and legacy save without month/week round-trip cleanly', () => {
  const storage = memoryStorage();
  const state = createGame(cultivationScenario, 'local', 42);
  state.month = 7;
  state.week = 4;
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const loaded = loadGameResult(storage, 'save').value;
  assert.equal(loaded?.month, 7);
  assert.equal(loaded?.week, 4);

  const legacy = { ...state } as Record<string, unknown>;
  legacy.version = 2;
  delete legacy.month;
  delete legacy.week;
  delete legacy.day;
  delete legacy.timeUnit;
  storage.map.set('legacy', JSON.stringify(legacy));
  const restored = loadGameResult(storage, 'legacy').value;
  assert.equal(restored?.month, 1);
  assert.equal(restored?.week, 1);
  assert.equal(restored?.day, 1);
  assert.equal(restored?.timeUnit, 'month');
  const next = applyChoice(restored!, waitChoice, restored!.rngState, cultivationScenario);
  assert.equal(next.year, 1);
  assert.equal(next.month, 2);
  assert.equal(next.week, 1);
  assert.equal(next.day, 1);
});

test('[REGRESSION] clock layer rejects NaN, Infinity, fractional and unsafe integer inputs', () => {
  for (const badYear of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -1, 1.5, '2000']) {
    assert.throws(() => normalizeGameDate({ year: badYear as number }), /年份/);
    assert.throws(() => dateToDayIndex({ year: badYear as number }), /年份/);
    assert.throws(() => formatDate(badYear as number), /年份/);
  }
  for (const badField of [Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
    assert.throws(() => normalizeGameDate({ year: 1, month: badField }), /月份/);
    assert.throws(() => normalizeGameDate({ year: 1, week: badField }), /周次/);
    assert.throws(() => normalizeGameDate({ year: 1, day: badField }), /日期/);
  }
  for (const badIndex of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => dayIndexToDate(badIndex), /安全整数|非法的时间坐标/);
  }
  for (const badDays of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => advanceDate({ year: 1 }, badDays), /推进日数/);
    assert.throws(() => timeUnitToDays('week', badDays), /推进数量/);
  }
  assert.throws(() => timeUnitToDays('unknown' as never), /未知的时间单位/);
});

test('[REGRESSION] clock arithmetic rejects results beyond the safe integer coordinate range', () => {
  assert.throws(() => dateToDayIndex({ year: Number.MAX_SAFE_INTEGER }), /安全整数范围/);
  assert.throws(() => timeUnitToDays('year', Number.MAX_SAFE_INTEGER), /安全整数范围/);
  assert.throws(() => advanceDate({ year: 2, month: 1, week: 1, day: 1 }, Number.MAX_SAFE_INTEGER), /安全整数范围/);

  // 最大安全坐标本身仍可往返（说明只拒绝越界而非一刀切限制上限）
  const boundary = dayIndexToDate(Number.MAX_SAFE_INTEGER);
  assert.equal(dateToDayIndex(boundary), Number.MAX_SAFE_INTEGER);
});

test('[CONTRACT] zero-length advance and split sequential advances match a single advance', () => {
  const start = { year: 4, month: 7, week: 3, day: 5 };
  const zero = advanceDate(start, 0);
  assert.deepEqual(zero.date, start);
  assert.deepEqual(zero.crossed, { weeks: 0, months: 0, quarters: 0, years: 0 });
  const zeroByUnit = advanceByUnit(start, 'month', 0);
  assert.deepEqual(zeroByUnit.date, start);
  assert.equal(timeUnitToDays('year', 0), 0);

  const once = advanceDate(start, 400);
  const chunks = [1, 6, 27, 83, 219, 64];
  let cursor = start;
  const crossed = { weeks: 0, months: 0, quarters: 0, years: 0 };
  for (const chunk of chunks) {
    const step = advanceDate(cursor, chunk);
    cursor = step.date;
    crossed.weeks += step.crossed.weeks;
    crossed.months += step.crossed.months;
    crossed.quarters += step.crossed.quarters;
    crossed.years += step.crossed.years;
  }
  assert.equal(chunks.reduce((a, b) => a + b, 0), 400);
  assert.deepEqual(cursor, once.date);
  assert.deepEqual(crossed, once.crossed);
});

test('twelve monthly turns roll over into the next year and birthday', () => {
  let state = createGame(cultivationScenario, 'local', 123);
  assert.equal(state.year, 1);
  assert.equal(state.month, 1);
  assert.equal(state.characters.player.age, 16);
  for (let i = 0; i < 11; i++) {
    state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  }
  assert.equal(state.year, 1);
  assert.equal(state.month, 12);
  assert.equal(state.characters.player.age, 16);
  state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  assert.equal(state.year, 2);
  assert.equal(state.month, 1);
  assert.equal(state.characters.player.age, 17);
  assert.equal(state.timeline.at(-1)?.month, 1);
  assert.equal(state.log.at(-1)?.month, 1);
});

test('npc yearly evolution only runs on year rollover', () => {
  let state = createGame(cultivationScenario, 'local', 7);
  const initialAction = state.characters.npc_su.lastAction;
  state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  assert.equal(state.characters.npc_su.lastAction, initialAction);
  assert.equal(state.characters.npc_su.lastActionYear, undefined);
  for (let i = 0; i < 11; i++) {
    state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  }
  assert.equal(state.year, 2);
  const npc = state.characters.npc_su;
  assert.equal(npc.lastActionYear, 2);
  assert.notEqual(npc.lastAction, initialAction);
});

test('week unit advances one week and rolls over every four weeks', () => {
  let state = createGame(cultivationScenario, 'local', 123);
  state.timeUnit = 'week';
  state.week = 4;
  state.month = 12;
  state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  assert.equal(state.year, 2);
  assert.equal(state.month, 1);
  assert.equal(state.week, 1);
  assert.equal(state.characters.player.age, 17);
  assert.equal(formatDate(1, 2, 3, 'week'), '第 1 年 2 月第 3 周');
});

test('quarter unit advances three months and year unit advances a year', () => {
  let quarterly = createGame(cultivationScenario, 'local', 1);
  quarterly.timeUnit = 'quarter';
  quarterly.month = 10;
  quarterly = applyChoice(quarterly, waitChoice, quarterly.rngState, cultivationScenario);
  assert.equal(quarterly.year, 2);
  assert.equal(quarterly.month, 1);
  assert.equal(quarterly.characters.player.age, 17);
  assert.equal(formatDate(2, 4, 1, 'quarter'), '第 2 年第 2 季');

  let yearly = createGame(cultivationScenario, 'local', 1);
  yearly.timeUnit = 'year';
  yearly = applyChoice(yearly, waitChoice, yearly.rngState, cultivationScenario);
  assert.equal(yearly.year, 2);
  assert.equal(yearly.month, 1);
  assert.equal(yearly.characters.player.age, 17);
  assert.equal(formatDate(2, 4, 1, 'year'), '第 2 年');
});
