import { toKey, toNumber } from '../channel/channel';

/**
 * 箱线图的五数概括。
 *
 * 这是一个**数据变换**，不是渲染：它只把一组原始观测压成 min / q1 / q2 / q3 / max
 * 加一份异常值清单，与怎么画无关。放在 `stat/` 而不是 `mark/`，是因为同一份概括
 * 可能被箱线图、小提琴图、误差棒共享，而 mark 只该关心几何。
 *
 * 分位数用 R-7（线性插值），与 Excel 的 `PERCENTILE.INC`、numpy 的默认行为一致；
 * 换口径会让同一份数据在旧图上多出一两个异常点，所以这里不留选项。
 */
export interface BoxSummary {
  /** 参与统计的观测个数（非有限数字已剔除） */
  readonly count: number;
  /** 下须：落在下栅栏内的**最远实际值**，不是栅栏本身 */
  readonly min: number;
  readonly q1: number;
  readonly q2: number;
  readonly q3: number;
  /** 上须：落在上栅栏内的最远实际值 */
  readonly max: number;
  readonly mean: number;
  /** 落在 [q1 - 1.5·IQR, q3 + 1.5·IQR] 之外的观测，升序 */
  readonly outliers: readonly number[];
}

/** 一个箱：身份（类别）+ 概括 */
export interface BoxDatum<T = unknown> extends BoxSummary {
  /**
   * 类别键，已按 `toKey` 归一成字符串。
   *
   * 归一不是随手做的：类别标度的 domain 存的就是 `toKey` 后的键，
   * 行身份若还留着原始数字 `1`，窗口化时 `rows.has('1')` 会落空，整箱凭空消失。
   * 归一之后 `key: (d) => d.x` 可以直接用，不需要再包一层 `String`。
   */
  readonly x: string;
  readonly datum: T;
}

/** 一条异常值，摊平成可以喂给 point mark 的行 */
export interface OutlierDatum {
  readonly x: string;
  readonly y: number;
}

/** 已排序数组上的分位数（R-7）。调用方负责排序——一组观测只该排一次 */
export function quantileSorted(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0];
  if (p <= 0) return sorted[0];
  if (p >= 1) return sorted[n - 1];
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const a = sorted[lo];
  const b = sorted[Math.min(lo + 1, n - 1)];
  return a + (b - a) * (h - lo);
}

// 只在栅栏附近按原始十进制读数复核。R-7 的四分位插值分母为 4，
// 栅栏再乘 1.5，统一放大 8 倍即可精确比较，包括恰好越界的相邻小数。
function outsideFence(sorted: number[], value: number) {
  function units(n: number) {
    const [base, exponent = '0'] = String(n).split('e');
    const [whole, fraction = ''] = base.split('.');
    return BigInt(whole + fraction) * 10n ** BigInt(324 + Number(exponent) - fraction.length);
  }
  function quartile(position: number) {
    const weight = BigInt(position % 4);
    return units(sorted[Math.floor(position / 4)]) * (4n - weight) + units(sorted[Math.ceil(position / 4)]) * weight;
  }
  const lower = quartile(sorted.length - 1);
  const upper = quartile(3 * (sorted.length - 1));
  const scaled = units(value) * 8n;
  return scaled < 5n * lower - 3n * upper || scaled > 5n * upper - 3n * lower;
}

/** 一组观测 → 五数概括。空组或全是非有限数字时返回 `undefined`（不该画一个空箱） */
export function boxStats(values: readonly unknown[]): BoxSummary | undefined {
  const numbers: number[] = [];
  for (const value of values) {
    const n = toNumber(value);
    if (n !== undefined) numbers.push(n);
  }
  if (numbers.length === 0) return undefined;
  numbers.sort((a, b) => a - b);

  const q1 = quantileSorted(numbers, 0.25);
  const q2 = quantileSorted(numbers, 0.5);
  const q3 = quantileSorted(numbers, 0.75);
  const iqr = q3 - q1;
  const lowFence = q1 - 1.5 * iqr;
  const highFence = q3 + 1.5 * iqr;
  const margin = 16 * Number.EPSILON * Math.max(Math.abs(q1), Math.abs(q3)) + 8 * Number.MIN_VALUE;

  // 须延伸到栅栏内的最远实际观测：Tukey 的定义，也是原仓库 iqrMin / iqrMax 的
  // “取相对于理论上下界更接近的值”。栅栏本身不是数据，画到栅栏上等于编造一个观测。
  // iqr 为 0 时栅栏退化成一个点，箱内只剩等于中位数的观测，两端退回中位数——
  // 若退回观测极值，同一个值会既被画成须端又被画成异常点。
  let sum = 0;
  let min = Number.NaN;
  let max = Number.NaN;
  let previous = Number.NaN;
  let outside = false;
  const outliers: number[] = [];
  for (const value of numbers) {
    sum += value;
    // 已排序，相同读数只需判定一次，仍逐条保留所有离群观测。
    if (value !== previous) {
      previous = value;
      const near = Math.abs(value - lowFence) <= margin || Math.abs(value - highFence) <= margin;
      outside = near ? outsideFence(numbers, value) : value < lowFence || value > highFence;
    }
    if (outside) outliers.push(value);
    else {
      if (Number.isNaN(min)) min = value;
      max = value;
    }
  }
  if (Number.isNaN(min)) min = q2;
  if (Number.isNaN(max)) max = q2;

  return { count: numbers.length, min, q1, q2, q3, max, mean: sum / numbers.length, outliers };
}

export interface GroupBoxOptions<T> {
  /** 分组字段：箱的身份 */
  readonly x: string | ((datum: T, index: number) => unknown);
  /** 观测字段：每个箱要概括的那一列 */
  readonly y: string | ((datum: T, index: number) => unknown);
}

export interface GroupBoxResult<T> {
  /** 按类别**首次出现顺序**，不排序：绘制顺序即数据顺序，排序是调用方的事 */
  readonly boxes: readonly BoxDatum<T>[];
  /** 全部异常值摊平，可单独交给 `point` 一类的 mark */
  readonly outliers: readonly OutlierDatum[];
}

function readField<T>(field: string | ((datum: T, index: number) => unknown), datum: T, index: number): unknown {
  return typeof field === 'function' ? field(datum, index) : (datum as unknown as Record<string, unknown>)[field];
}

/**
 * 原始行 → 每个类别一个箱。
 *
 * 只做分组与概括，不做排序、不建标度、不碰坐标系——那些属于配置。
 * 返回的 `x` 已归一成字符串键（见 `BoxDatum.x`），所以 `key: d => d.x` 可以直接用。
 */
export function groupBox<T>(rows: readonly T[], options: GroupBoxOptions<T>): GroupBoxResult<T> {
  const groups = new Map<string, { x: string; datum: T; values: number[] }>();
  const order: string[] = [];

  rows.forEach((datum, index) => {
    const raw = readField(options.x, datum, index);
    if (raw === null || raw === undefined || raw === '') return;
    // 归一成字符串：`toKey` 对数字原样返回，而类别标度的 domain 存的是归一后的键，
    // 两者必须一致，否则 `rows.has(key)` 在窗口化时会落空
    const key = String(toKey(raw));
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = { x: key, datum, values: [] };
      groups.set(key, bucket);
      order.push(key);
    }
    const value = toNumber(readField(options.y, datum, index));
    if (value !== undefined) bucket.values.push(value);
  });

  const boxes: BoxDatum<T>[] = [];
  const outliers: OutlierDatum[] = [];
  for (const key of order) {
    const bucket = groups.get(key);
    if (!bucket) continue;
    const summary = boxStats(bucket.values);
    if (!summary) continue;
    boxes.push({ x: bucket.x, datum: bucket.datum, ...summary });
    for (const y of summary.outliers) outliers.push({ x: bucket.x, y });
  }

  return { boxes, outliers };
}
