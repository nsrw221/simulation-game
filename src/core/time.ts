import type { TimeUnit } from './types.js';

export const DAYS_PER_WEEK = 7;
export const MONTHS_PER_YEAR = 12;
export const WEEKS_PER_MONTH = 4;
export const MONTHS_PER_QUARTER = 3;
export const DAYS_PER_MONTH = DAYS_PER_WEEK * WEEKS_PER_MONTH;
export const DAYS_PER_QUARTER = DAYS_PER_MONTH * MONTHS_PER_QUARTER;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;

export const TIME_UNITS: TimeUnit[] = ['week', 'month', 'quarter', 'year'];

export const TIME_UNIT_LABELS: Record<TimeUnit, string> = {
  week: '周', month: '月', quarter: '季', year: '年',
};

export const TIME_UNIT_COSTS: Record<TimeUnit, string> = {
  week: '一周', month: '一个月', quarter: '一个季度', year: '一年',
};

/** 简化历法下的日期坐标；日级字段先在纯函数层启用，WorldState 暂不持久化 day。 */
export interface GameDate {
  year: number;
  month: number;
  week: number;
  day: number;
}

export interface PeriodBoundaries {
  weeks: number;
  months: number;
  quarters: number;
  years: number;
}

export interface AdvanceDateResult {
  date: GameDate;
  days: number;
  crossed: PeriodBoundaries;
}

export type WorldClockDate = Pick<GameDate, 'year'> & Partial<Omit<GameDate, 'year'>>;

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function normalizeMonth(month?: number): number {
  return clampInt(month, 1, MONTHS_PER_YEAR, 1);
}

export function normalizeWeek(week?: number): number {
  return clampInt(week, 1, WEEKS_PER_MONTH, 1);
}

/** 将任意合法/部分日期规范化为统一历法坐标；缺省月、周、日均回到该单位起点。 */
export function normalizeGameDate(date: { year: number; month?: number; week?: number; day?: number }): GameDate {
  return {
    year: Math.max(1, Math.round(date.year)),
    month: normalizeMonth(date.month),
    week: normalizeWeek(date.week),
    day: clampInt(date.day, 1, DAYS_PER_WEEK, 1),
  };
}

/** 日期 → 从开局（第 1 年 1 月第 1 周第 1 日 = 0）起经过的整数日索引。 */
export function dateToDayIndex(date: { year: number; month?: number; week?: number; day?: number }): number {
  const d = normalizeGameDate(date);
  return (d.year - 1) * DAYS_PER_YEAR
    + (d.month - 1) * DAYS_PER_MONTH
    + (d.week - 1) * DAYS_PER_WEEK
    + (d.day - 1);
}

/** 整数日索引 → 历法日期；与 dateToDayIndex 往返一致。 */
export function dayIndexToDate(dayIndex: number): GameDate {
  if (!Number.isFinite(dayIndex) || dayIndex < 0) {
    throw new Error(`非法的时间坐标：${dayIndex}`);
  }
  const totalDays = Math.floor(dayIndex);
  const year = Math.floor(totalDays / DAYS_PER_YEAR) + 1;
  const dayOfYear = totalDays % DAYS_PER_YEAR;
  const month = Math.floor(dayOfYear / DAYS_PER_MONTH) + 1;
  const dayOfMonth = dayOfYear % DAYS_PER_MONTH;
  const week = Math.floor(dayOfMonth / DAYS_PER_WEEK) + 1;
  const day = (dayOfMonth % DAYS_PER_WEEK) + 1;
  return { year, month, week, day };
}

/** 比较两个日期：负数表示 a 早于 b，0 表示同一日，正数表示 a 晚于 b。 */
export function compareDates(a: WorldClockDate, b: WorldClockDate): number {
  return dateToDayIndex(a) - dateToDayIndex(b);
}

/** 指定时间单位对应的日数；支持数量倍乘（如 2 个月 = 56 日）。 */
export function timeUnitToDays(unit: TimeUnit, amount = 1): number {
  if (!Number.isInteger(amount) || amount < 0) throw new Error(`非法的时间推进数量：${amount}`);
  switch (unit) {
    case 'week': return amount * DAYS_PER_WEEK;
    case 'month': return amount * DAYS_PER_MONTH;
    case 'quarter': return amount * DAYS_PER_QUARTER;
    case 'year': return amount * DAYS_PER_YEAR;
    default: throw new Error(`未知的时间单位：${String(unit)}`);
  }
}

function periodIndex(dayIndex: number, daysPerPeriod: number): number {
  return Math.floor(dayIndex / daysPerPeriod);
}

/** 从任意日期推进指定日数，保留原有月内/年内偏移，并返回跨越的周期边界数。 */
export function advanceDate(date: WorldClockDate, days: number): AdvanceDateResult {
  if (!Number.isInteger(days) || days < 0) throw new Error(`非法的推进日数：${days}`);
  const startIndex = dateToDayIndex(date);
  const endIndex = startIndex + days;
  return {
    date: dayIndexToDate(endIndex),
    days,
    crossed: {
      weeks: periodIndex(endIndex, DAYS_PER_WEEK) - periodIndex(startIndex, DAYS_PER_WEEK),
      months: periodIndex(endIndex, DAYS_PER_MONTH) - periodIndex(startIndex, DAYS_PER_MONTH),
      quarters: periodIndex(endIndex, DAYS_PER_QUARTER) - periodIndex(startIndex, DAYS_PER_QUARTER),
      years: periodIndex(endIndex, DAYS_PER_YEAR) - periodIndex(startIndex, DAYS_PER_YEAR),
    },
  };
}

/** 从任意日期按可游玩时间单位推进；周/月/季/年统一走整数日坐标。 */
export function advanceByUnit(date: WorldClockDate, unit: TimeUnit, amount = 1): AdvanceDateResult {
  return advanceDate(date, timeUnitToDays(unit, amount));
}

/** 从 WorldState 提取当前时钟日期；旧存档缺省月、周时兼容回退到起点。 */
export function worldClockDate(state: WorldClockDate): GameDate {
  return normalizeGameDate(state);
}

/** 推进 WorldState 的时钟（不修改状态、不触发演化）；供引擎统一调用。 */
export function advanceWorldClock(state: WorldClockDate, unit: TimeUnit): AdvanceDateResult {
  return advanceByUnit(worldClockDate(state), unit);
}

export function formatDate(year: number, month?: number, week?: number, unit: TimeUnit = 'month'): string {
  if (!month) return `第 ${year} 年`;
  if (unit === 'year') return `第 ${year} 年`;
  if (unit === 'quarter') return `第 ${year} 年第 ${Math.ceil(month / 3)} 季`;
  if (unit === 'week' && week) return `第 ${year} 年 ${month} 月第 ${week} 周`;
  return `第 ${year} 年 ${month} 月`;
}
