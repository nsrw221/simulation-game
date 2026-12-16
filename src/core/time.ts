import type { TimeUnit } from './types.js';

export const MONTHS_PER_YEAR = 12;
export const WEEKS_PER_MONTH = 4;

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

export function formatDate(year: number, month?: number, week?: number, unit: TimeUnit = 'month'): string {
  if (!month) return `第 ${year} 年`;
  if (unit === 'year') return `第 ${year} 年`;
  if (unit === 'quarter') return `第 ${year} 年第 ${Math.ceil(month / 3)} 季`;
  if (unit === 'week' && week) return `第 ${year} 年 ${month} 月第 ${week} 周`;
  return `第 ${year} 年 ${month} 月`;
}
