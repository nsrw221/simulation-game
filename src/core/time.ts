export const MONTHS_PER_YEAR = 12;

export function normalizeMonth(month?: number): number {
  if (typeof month !== 'number' || !Number.isFinite(month)) return 1;
  return Math.min(12, Math.max(1, Math.round(month)));
}

export function formatDate(year: number, month?: number): string {
  return month ? `第 ${year} 年 ${month} 月` : `第 ${year} 年`;
}
