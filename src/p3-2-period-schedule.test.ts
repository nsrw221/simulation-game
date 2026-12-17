import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import {
  PERIOD_KIND_ORDER, daysUntil, isAtOrAfter, isBoundaryDue, isDue, nextBoundaryBatch,
  nextPeriodBoundary, periodBoundariesAt, periodBoundariesBetween,
} from './core/period-schedule.js';
import { advanceByUnit, dateToDayIndex, dayIndexToDate } from './core/time.js';
import type { Scenario } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';

const waitChoice = {
  id: 'wait', label: '静待时机', outcomeText: '日子平静地过去了一个月。', effect: {},
};

test('[CONTRACT] periodBoundariesBetween returns every boundary in (start, end] with stable order', () => {
  const boundaries = periodBoundariesBetween({ year: 1 }, { year: 2 });
  const counts = boundaries.reduce<Record<string, number>>((acc, item) => {
    acc[item.kind] = (acc[item.kind] ?? 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(counts, { week: 48, month: 12, quarter: 4, year: 1 });
  assert.equal(boundaries.length, 65);

  const sameDay = boundaries.filter((item) => item.dayIndex === 336);
  assert.deepEqual(sameDay.map((item) => item.kind), ['week', 'month', 'quarter', 'year']);
  assert.deepEqual(sameDay.map((item) => item.completed), [48, 12, 4, 1]);
  assert.deepEqual(sameDay[3].date, { year: 2, month: 1, week: 1, day: 1 });

  // 起始时刻本身不计入，终点计入
  const afterBoundary = periodBoundariesBetween({ year: 2 }, { year: 2, month: 1, week: 2 });
  assert.deepEqual(afterBoundary.map((item) => [item.kind, item.dayIndex]), [['week', 343]]);
});

test('[CONTRACT] cross-period example from year 1 month 12 week 4 to year 2 month 2', () => {
  const boundaries = periodBoundariesBetween(
    { year: 1, month: 12, week: 4, day: 1 },
    { year: 2, month: 2, week: 1, day: 1 },
  );
  assert.deepEqual(boundaries.map((item) => [item.dayIndex, item.kind, item.completed]), [
    [336, 'week', 48],
    [336, 'month', 12],
    [336, 'quarter', 4],
    [336, 'year', 1],
    [343, 'week', 49],
    [350, 'week', 50],
    [357, 'week', 51],
    [364, 'week', 52],
    [364, 'month', 13],
  ]);
});

test('[CONTRACT] multi-year advances return each year boundary and respect kind filters', () => {
  const end = { year: 4 };
  const years = periodBoundariesBetween({ year: 1 }, end, ['year']);
  assert.deepEqual(years.map((item) => [item.dayIndex, item.completed]), [[336, 1], [672, 2], [1008, 3]]);
  assert.deepEqual(years.map((item) => item.date.year), [2, 3, 4]);
  assert.equal(advanceByUnit({ year: 1 }, 'year', 3).crossed.years, 3);
  assert.equal(periodBoundariesBetween({ year: 1 }, end, ['week']).length, 144);
  assert.deepEqual(periodBoundariesBetween({ year: 1 }, end, []), []);
  assert.throws(() => periodBoundariesBetween({ year: 1 }, end, ['decade' as never]), /未知的周期类型/);
});

test('[CONTRACT] zero-length, reversed range, batch stepping and boundary lookup are consistent', () => {
  const same = { year: 2, month: 3, week: 2, day: 4 };
  assert.deepEqual(periodBoundariesBetween(same, same), []);
  assert.throws(() => periodBoundariesBetween(same, { year: 2, month: 3, week: 2, day: 3 }), /不能早于/);

  assert.deepEqual(periodBoundariesAt({ year: 2 }).map((item) => item.kind), ['week', 'month', 'quarter', 'year']);
  assert.deepEqual(periodBoundariesAt({ year: 1 }), []);

  const start = { year: 1, month: 12, week: 4, day: 1 };
  const end = { year: 2, month: 2, week: 1, day: 1 };
  const expected = periodBoundariesBetween(start, end);
  const stepped: typeof expected = [];
  let cursor = start;
  let elapsed = 0;
  let batchCount = 0;
  while (dateToDayIndex(cursor) < dateToDayIndex(end)) {
    const batch = nextBoundaryBatch(cursor, PERIOD_KIND_ORDER);
    assert.ok(batch);
    if (batch!.dayIndex > dateToDayIndex(end)) break;
    stepped.push(...batch!.boundaries);
    elapsed += batch!.days;
    cursor = batch!.date;
    batchCount++;
    assert.ok(batchCount < 20, 'must step by due points, not day-by-day');
  }
  assert.deepEqual(stepped, expected);
  assert.equal(elapsed, dateToDayIndex(end) - dateToDayIndex(start));
  assert.deepEqual(cursor, end);

  const next = nextBoundaryBatch({ year: 1 }, ['year']);
  assert.ok(next);
  assert.equal(next!.dayIndex, 336);
  assert.equal(next!.days, 336);
  assert.deepEqual(next!.boundaries.map((item) => item.kind), ['year']);
  assert.equal(nextPeriodBoundary({ year: 2 })?.kind, 'week');
  assert.equal(nextPeriodBoundary({ year: 2 }, ['year'])?.dayIndex, 672);
});

test('[CONTRACT] due and comparison helpers support future scheduled tasks', () => {
  const now = { year: 2, month: 1, week: 1, day: 1 };
  const due = { year: 2, month: 2, week: 1, day: 1 };
  assert.equal(isAtOrAfter(now, due), false);
  assert.equal(isAtOrAfter(now, now), true);
  assert.equal(isDue(now, due), false);
  assert.equal(isDue(due, due), true);
  assert.equal(daysUntil(now, due), 28);
  assert.equal(daysUntil(due, now), -28);
  const yearBoundary = periodBoundariesBetween({ year: 1 }, now, ['year'])[0];
  assert.equal(isBoundaryDue(now, yearBoundary), true);
  assert.equal(isBoundaryDue({ year: 1, month: 12, week: 4, day: 7 }, yearBoundary), false);
  assert.deepEqual(dayIndexToDate(336), now);
});

test('[T1-D] existing annual evolution order aligns with year boundaries and age growth', () => {
  const seen: Array<{ year: number; age: number; flag: boolean; health: number }> = [];
  const scenario: Scenario = {
    ...cultivationScenario,
    evolveYear: (state, effect) => {
      seen.push({
        year: state.year,
        age: state.characters.player.age,
        flag: state.flags.includes('pre-year'),
        health: state.characters.player.stats.health,
      });
      return cultivationScenario.evolveYear?.(state, effect) ?? [];
    },
  };
  let state = createGame(scenario, 'local', 42);
  const start = { year: state.year, month: state.month, week: state.week, day: state.day };
  const choice = { ...waitChoice, effect: { setFlag: 'pre-year', stats: { health: -1 } } };
  for (let i = 0; i < 36; i++) {
    state = applyChoice(state, choice, state.rngState, scenario);
  }
  const end = { year: state.year, month: state.month, week: state.week, day: state.day };
  const boundaries = periodBoundariesBetween(start, end, ['year']);
  assert.equal(boundaries.length, 3);
  assert.deepEqual(seen.map((item) => item.year), [2, 3, 4]);
  assert.deepEqual(seen.map((item) => item.age), [17, 18, 19]);
  assert.equal(seen.every((item) => item.flag), true, 'event effects settle before annual evolution');
  assert.deepEqual(seen.map((item) => item.health), [68, 56, 44]);
  assert.equal(state.characters.player.age, 19);
});

test('[T1-D] death on a year boundary prevents annual evolution and any further turns', () => {
  let calls = 0;
  const scenario: Scenario = {
    ...cultivationScenario,
    evolveYear: (state, effect) => {
      calls++;
      return cultivationScenario.evolveYear?.(state, effect) ?? [];
    },
  };
  let state = createGame(scenario, 'local', 42);
  state.month = 12;
  state.week = 4;
  state.day = 1;
  state.timeUnit = 'month';
  const from = { year: 1, month: 12, week: 4, day: 1 };
  const fatal = { ...waitChoice, effect: { stats: { health: -100 } } };
  state = applyChoice(state, fatal, state.rngState, scenario);
  assert.equal(state.status, 'ended');
  assert.equal(calls, 0, 'ending check runs before annual evolution');
  assert.ok(periodBoundariesBetween(from, state, ['year']).length === 1, 'a year boundary was crossed');
  assert.throws(() => applyChoice(state, waitChoice, state.rngState, scenario), /ended|已结束/);
  assert.equal(calls, 0);
});
