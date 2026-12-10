import { toKey, toNumber } from '../channel/channel';

import { quantileSorted } from './box';

/**
 * 误差棒的区间口径。
 *
 * 这是一个**口径**而不是风格选项：同一份数据选 `sd` 还是 `se`，画出来差 √n 倍。
 * 所以类型里不写默认值——调用方必须说明“这个区间代表什么”，
 * 只有 `groupError` 的便捷默认取 `se`（可加性最好：多测几次会变窄，语义上就是均值的精度）。
 */
export type ErrorType = 'sd' | 'se' | 'ci' | 'iqr' | 'minmax';

export interface ErrorStatsOptions {
  /** 区间口径，默认 `'se'`（均值的标准误） */
  readonly type?: ErrorType;
  /**
   * 倍数，默认随口径给：`sd` 取 1、`ci` 取 1.96，其余忽略。
   *
   * 写 `ci` 又改倍数（例如 1.645 表 90%）是允许的，但 1.96 是 95% 的正态分位数，
   * 这里不做 t 分布修正：小样本下正态近似偏窄，样本量 n 自己会通过 `se` 缩窄，
   * 而 n 有多小、要不要改用 t 分位数属于统计口径，由调用方在拿数之前决定。
   */
  readonly multiplier?: number;
}

/** 一根误差棒的三样东西：中心、下界、上界（原始单位） */
export interface ErrorSummary {
  /** 参与统计的观测个数（非有限数字已剔除） */
  readonly count: number;
  readonly center: number;
  readonly lo: number;
  readonly hi: number;
}

/** 一条误差棒：身份（类别）+ 概括 + 原始行 */
export interface ErrorDatum<T = unknown> extends ErrorSummary {
  /** 类别键，已按 `toKey` 归一成字符串；与箱线图同一条理由，`key: d => d.x` 可直接用 */
  readonly x: string;
  readonly datum: T;
}

/** 样本标准差（n − 1）。单个观测没有离散度可言，返回 0 而不是 NaN */
export function sampleStdev(values: readonly number[], mean: number): number {
  const n = values.length;
  if (n < 2) return 0;
  let sum = 0;
  for (const value of values) sum += (value - mean) * (value - mean);
  return Math.sqrt(sum / (n - 1));
}

/**
 * 一组观测 → 中心与区间。
 *
 * 空组或全是非有限数字时返回 `undefined`：区间两端都取自数据，
 * 没有数据时连“零宽”都不该画——那会让人以为测到了一个确定值。
 */
export function errorStats(values: readonly unknown[], options: ErrorStatsOptions = {}): ErrorSummary | undefined {
  const type = options.type ?? 'se';
  const numbers: number[] = [];
  for (const value of values) {
    const n = toNumber(value);
    if (n !== undefined) numbers.push(n);
  }
  const count = numbers.length;
  if (count === 0) return undefined;

  let sum = 0;
  for (const value of numbers) sum += value;
  const center = sum / count;

  if (type === 'minmax') {
    let lo = numbers[0];
    let hi = numbers[0];
    for (const value of numbers) {
      if (value < lo) lo = value;
      if (value > hi) hi = value;
    }
    return { count, center, lo, hi };
  }

  if (type === 'iqr') {
    const sorted = numbers.slice().sort((a, b) => a - b);
    return { count, center, lo: quantileSorted(sorted, 0.25), hi: quantileSorted(sorted, 0.75) };
  }

  const sd = sampleStdev(numbers, center);
  const multiplier = options.multiplier ?? (type === 'ci' ? 1.96 : 1);
  // se 与 ci 共用一个公式：ci 就是 se 再乘一个正态分位数，分开写会把同一件事算两遍
  const half = type === 'sd' ? multiplier * sd : (multiplier * sd) / Math.sqrt(count);
  return { count, center, lo: center - half, hi: center + half };
}

export interface GroupErrorOptions<T> extends ErrorStatsOptions {
  /** 分组字段：一条误差棒的身份 */
  readonly x: string | ((datum: T, index: number) => unknown);
  /** 观测字段：每组要概括的那一列 */
  readonly y: string | ((datum: T, index: number) => unknown);
}

function readField<T>(field: string | ((datum: T, index: number) => unknown), datum: T, index: number): unknown {
  return typeof field === 'function' ? field(datum, index) : (datum as unknown as Record<string, unknown>)[field];
}

/**
 * 原始行 → 每组一条误差棒。
 *
 * 与 `groupBox` 同一条边界：只分组、只概括，不排序、不建标度、不碰坐标系；
 * `x` 归一成字符串键，与类别标度的 domain 一致。
 */
export function groupError<T>(rows: readonly T[], options: GroupErrorOptions<T>): ErrorDatum<T>[] {
  const groups = new Map<string, { x: string; datum: T; values: number[] }>();
  const order: string[] = [];

  rows.forEach((datum, index) => {
    const raw = readField(options.x, datum, index);
    if (raw === null || raw === undefined || raw === '') return;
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

  const out: ErrorDatum<T>[] = [];
  for (const key of order) {
    const bucket = groups.get(key);
    if (!bucket) continue;
    const summary = errorStats(bucket.values, options);
    if (!summary) continue;
    out.push({ x: bucket.x, datum: bucket.datum, ...summary });
  }
  return out;
}
