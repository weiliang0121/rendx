/**
 * 窗口 = 数据数组上的一个半开区间 `[start, end)`。
 *
 * 它是“逻辑过滤”的落点：缩放换的是 `scale.domain`，窗口由 domain 反推得到，
 * 于是同一份数据在大窗口与细窗口下建出的节点数完全不同，而场景矩阵始终不动。
 */
export interface WindowRange {
  readonly start: number;
  readonly end: number;
}

export interface WindowOptions {
  /**
   * 两侧各多留多少行。
   *
   * 注意：多留的行会被**真的画出来**，因为它们落在 plot 矩形之外但仍在画布里。
   * 只有等 plot 裁剪就位之后 overscan 才有意义，所以默认 0。
   */
  readonly overscan?: number;
  /**
   * 单侧额外多带几行，给折线 / 面积用：线段跨越窗口边界时两端都要有邻点，否则边缘会断线。
   * `pad >= 1` 时同样会画到 plot 之外，和 `overscan` 一样依赖裁剪。
   */
  readonly pad?: number;
}

/**
 * 按某个通道值排好的索引。
 *
 * `order[i]` 是第 i 个有效行在输入数组里的下标，`values[i]` 是它的值。
 * 值不是有限数的行不进索引——没有数值就无法定位，画出来只会贴在零上或中线。
 */
export interface SortedIndex {
  readonly order: readonly number[];
  readonly values: readonly number[];
  /** 输入本身已是升序时为真（不需要排序，`order[i] === i`） */
  readonly sorted: boolean;
}

/**
 * 为窗口建索引。
 *
 * 输入有序时只做一次线性扫描（不排序、不分配下标表），乱序时才排序。`order` 里只保留
 * 值有效的行，所以“x 通道缺值的行在窗口模式下不会被画”是这里定下的规则。
 */
export function indexByValue<T>(data: readonly T[], valueOf: (datum: T, index: number) => number | undefined): SortedIndex {
  const n = data.length;
  const raw = new Array<number>(n);
  const order: number[] = [];
  let sorted = true;
  let previous = -Infinity;

  for (let i = 0; i < n; i += 1) {
    const value = valueOf(data[i], i);
    if (value === undefined || !Number.isFinite(value)) {
      raw[i] = NaN;
      continue;
    }
    raw[i] = value;
    if (value < previous) sorted = false;
    previous = value;
    order.push(i);
  }

  if (!sorted) order.sort((a, b) => raw[a] - raw[b] || a - b);

  const values = new Array<number>(order.length);
  for (let i = 0; i < order.length; i += 1) values[i] = raw[order[i]];
  return { order, values, sorted };
}

/** 第一个 `values[i] >= x` 的下标 */
export function lowerBound(values: readonly number[], x: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 第一个 `values[i] > x` 的下标 */
function upperBound(values: readonly number[], x: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * 由值区间推出窗口。
 *
 * `domain` 允许反序（y 轴常用的 `[100, 0]`），这里自己取 min/max；
 * 端点不是有限数就退化成整个数组——宁可多画，不能因为一个 `NaN` 把整张图清空。
 */
export function windowIndices(values: readonly number[], domain: readonly [number, number], options: WindowOptions = {}): WindowRange {
  const n = values.length;
  const [d0, d1] = domain;
  const lo = Math.min(d0, d1);
  const hi = Math.max(d0, d1);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { start: 0, end: n };

  const extra = Math.max(0, options.overscan ?? 0) + Math.max(0, options.pad ?? 0);
  const start = lowerBound(values, lo);
  const end = upperBound(values, hi);
  return {
    start: Math.max(0, start - extra),
    end: Math.min(n, end + extra),
  };
}

/** 窗口内的元素个数 */
export function windowLength(range: WindowRange): number {
  return Math.max(0, range.end - range.start);
}

/** 取窗口内的元素；区间已被 slice 自动裁剪到边界内 */
export function windowSlice<T>(items: readonly T[], range: WindowRange): T[] {
  return items.slice(Math.max(0, range.start), Math.max(0, range.end));
}
