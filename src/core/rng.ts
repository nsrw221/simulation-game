/** Mulberry32 伪随机数：可注入种子，便于单元测试与复盘同一局 */
export function nextRandom(currentState: number): {
  value: number;
  nextState: number;
} {
  const t = (currentState + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  const value = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  return { value, nextState: t >>> 0 };
}

export function pickWeighted<T extends { weight: number }>(
  items: readonly T[],
  random: number,
): T {
  if (items.length === 0) {
    throw new Error('Cannot pick from an empty weighted list');
  }
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let cursor = random * total;
  for (const item of items) {
    cursor -= item.weight;
    if (cursor <= 0) {
      return item;
    }
  }
  return items[items.length - 1];
}
