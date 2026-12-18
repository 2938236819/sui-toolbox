/** 文件挑选：留下哪些、按什么顺序。order = 留下的文件在输入列表里的序号（从 0 数）；没设置（null / undefined）= 全部，按原来的顺序 */

export type Order = number[] | null | undefined;

/** 把 order 整理成干净的样子：越界的、重复的、不是整数的都不要；没设置 = 全部 */
export function validOrder(order: Order, count: number): number[] {
  if (!Array.isArray(order)) return Array.from({ length: count }, (_, i) => i);
  const seen = new Set<number>(), out: number[] = [];
  for (const value of order) {
    const i = Number(value);
    if (Number.isInteger(i) && i >= 0 && i < count && !seen.has(i)) {
      seen.add(i);
      out.push(i);
    }
  }
  return out;
}

/** 和「全部按原顺序」一模一样就记成没设置，这样以后上游多了文件会自动算进来 */
export function normalizeOrder(order: number[], count: number): number[] | null {
  return order.length === count && order.every((v, i) => v === i) ? null : order;
}
