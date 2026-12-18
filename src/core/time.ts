import type { TimeUnit } from './types.js';

export const MONTHS_PER_YEAR = 12;
export const WEEKS_PER_MONTH = 4;
export const WEEKS_PER_YEAR = MONTHS_PER_YEAR * WEEKS_PER_MONTH;

export const TIME_UNIT_WEEKS: Record<TimeUnit, number> = {
  week: 1,
  month: WEEKS_PER_MONTH,
  quarter: 3 * WEEKS_PER_MONTH,
  year: WEEKS_PER_YEAR,
};

export const TIME_UNITS: TimeUnit[] = ['week', 'month', 'quarter', 'year'];

export const TIME_UNIT_LABELS: Record<TimeUnit, string> = {
  week: '周', month: '月', quarter: '季', year: '年',
};

export const TIME_UNIT_COSTS: Record<TimeUnit, string> = {
  week: '一周', month: '一个月', quarter: '一个季度', year: '一年',
};

export function normalizeMonth(month?: number): number {
  if (typeof month !== 'number' || !Number.isFinite(month)) return 1;
  return Math.min(12, Math.max(1, Math.round(month)));
}

export function normalizeWeek(week?: number): number {
  if (typeof week !== 'number' || !Number.isFinite(week)) return 1;
  return Math.min(WEEKS_PER_MONTH, Math.max(1, Math.round(week)));
}

/** 当前周在一年内的下标（0–47）。 */
export function weekOfYear(month?: number, week?: number): number {
  return (normalizeMonth(month) - 1) * WEEKS_PER_MONTH + (normalizeWeek(week) - 1);
}

/** 距离下一次跨年还差多少个整周（1–48）。 */
export function weeksUntilNextYear(month?: number, week?: number): number {
  return WEEKS_PER_YEAR - weekOfYear(month, week);
}

export function formatDate(year: number, month?: number, week?: number, unit: TimeUnit = 'month'): string {
  if (!month) return `第 ${year} 年`;
  if (unit === 'year') return `第 ${year} 年`;
  if (unit === 'quarter') return `第 ${year} 年第 ${Math.ceil(month / 3)} 季`;
  if (unit === 'week' && week) return `第 ${year} 年 ${month} 月第 ${week} 周`;
  return `第 ${year} 年 ${month} 月`;
}
