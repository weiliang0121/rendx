import { toKey, toNumber } from '../channel/channel';

import { boxStats, quantileSorted } from './box';

import type { BoxDatum, BoxSummary } from './box';

/**
 * 核密度估计的一个采样点：值（原始单位）+ 该处的密度。
 *
 * 密度是“每单位值有多少概率质量”，量纲随值轴而变——所以它只能和**同一份数据口径**下的
 * 另一条密度比较，不能直接当比例读。
 */
export interface DensityPoint {
  readonly value: number;
  readonly density: number;
}

export interface DensityOptions {
  /**
   * 网格点数（含两端），默认 32。
   *
   * 这是**采样精度**，不是分辨率判断：它决定这条轮廓有多少个折点，
   * 与数据量、画布宽度都无关。为什么不让它随画布宽度变——那要先量宽度，
   * 而 width 是调用方给定的。
   */
  readonly steps?: number;
  /**
   * 带宽（值单位）；不给就按 Silverman 经验式从数据估：`0.9 · min(σ, IQR/1.34) · n^(-1/5)`。
   *
   * 给了就完全按给的走——挑带宽是分析决定（欠平滑会把两个峰糊成一个，
   * 过平滑会造出并不存在的双峰），框架只提供那个公认的起点。
   */
  readonly bandwidth?: number;
  /**
   * 网格向数据两端各外延多少个带宽，默认 2。
   *
   * 核是对称的，数据端点处的密度并不为零；不外延的话小提琴的两头会是平的切口，
   * 看起来像被截断。外延太多则会拖出两根细长的针（密度已经很低，但仍在图上占长度），
   * 2 个带宽是常用的折中（seaborn 的 `cut` 默认值也是 2）。
   */
  readonly extend?: number;
}

export interface DensityResult {
  readonly points: readonly DensityPoint[];
  readonly bandwidth: number;
  /** 网格上的最大密度：多组并排时用它把宽度归一，否则每根都占满自己的带 */
  readonly maxDensity: number;
  /** 网格下界（已含外延），值轴域至少要覆盖到这里 */
  readonly lo: number;
  readonly hi: number;
}

/** 标准正态核 */
function gaussianKernel(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/**
 * 一组观测 → 密度轮廓。
 *
 * 口径写在函数里、不留选项的地方：
 *
 * - 核固定为高斯核并做正态化（除以 n·h）：峰高不随样本量线性增长，多组并排时高度可比。
 * - 带宽默认只给经验式的那一个值。真正的带宽选择（交叉验证、手挑）属于分析，
 *   传 `bandwidth` 就是你的决定。
 *
 * 观测少于 2 个、或全部取值相同时返回 `undefined`：那时 σ 与 IQR 都是 0，
 * 密度退化成一根没有宽度的尖刺，画出来是一条竖线，容易被读成“这里有个峰”。
 */
export function kernelDensity(values: readonly unknown[], options: DensityOptions = {}): DensityResult | undefined {
  const numbers: number[] = [];
  for (const value of values) {
    const n = toNumber(value);
    if (n !== undefined) numbers.push(n);
  }
  const count = numbers.length;
  if (count < 2) return undefined;

  const sorted = numbers.slice().sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[count - 1];

  let bandwidth = options.bandwidth;
  if (bandwidth === undefined) {
    let sum = 0;
    for (const value of numbers) sum += value;
    const mean = sum / count;
    let variance = 0;
    for (const value of numbers) variance += (value - mean) * (value - mean);
    const sd = Math.sqrt(variance / (count - 1));
    const iqr = quantileSorted(sorted, 0.75) - quantileSorted(sorted, 0.25);
    // Silverman 经验式：σ 与 IQR/1.34 取小者，长尾数据不会把带宽撑得太宽
    bandwidth = 0.9 * Math.min(sd, iqr / 1.34) * Math.pow(count, -1 / 5);
  }
  if (!(bandwidth > 0)) return undefined;

  const extend = options.extend ?? 2;
  const lo = min - extend * bandwidth;
  const hi = max + extend * bandwidth;
  const steps = Math.max(2, Math.round(options.steps ?? 32));
  const scale = 1 / (count * bandwidth);

  const points: DensityPoint[] = [];
  let maxDensity = 0;
  for (let i = 0; i < steps; i += 1) {
    const value = steps === 1 ? lo : lo + ((hi - lo) * i) / (steps - 1);
    let density = 0;
    for (const sample of numbers) density += gaussianKernel((value - sample) / bandwidth);
    density *= scale;
    if (density > maxDensity) maxDensity = density;
    points.push({ value, density });
  }

  return { points, bandwidth, maxDensity, lo, hi };
}

/** 一根小提琴：五数概括（可与箱线图/误差棒共用一行）+ 密度轮廓 */
export interface ViolinDatum<T = unknown> extends BoxDatum<T> {
  readonly points: readonly DensityPoint[];
  readonly bandwidth: number;
  /**
   * 归一化用的最大密度。同一个 `groupViolin` 产出的所有行都是**同一个值**，
   * 因为各组的峰高必须按同一把尺子画——否则峰越高只说明这组样本多，不说明分布更集中。
   *
   * 想让每根都占满自己的带（只比形状、不比峰高）就用 mark 的 `normalize: 'own'`——
   * 那是一个**口径选择**，两种读法不能同时成立。
   */
  readonly maxDensity: number;
  /** 这一组自己的最大密度（mark 的 `normalize: 'own'` 自己算一遍，这个只是给调用方看的） */
  readonly peakDensity: number;
}

export interface GroupViolinOptions<T> extends DensityOptions {
  readonly x: string | ((datum: T, index: number) => unknown);
  readonly y: string | ((datum: T, index: number) => unknown);
}

export interface GroupViolinResult<T> {
  /** 按类别首次出现顺序 */
  readonly violins: readonly ViolinDatum<T>[];
  /** 全部组共用的归一化密度；没有可画的组时是 0 */
  readonly maxDensity: number;
  /** 值轴至少要覆盖到这里（已含外延）：`linearScale({domain: extent})` 可直接用 */
  readonly extent: readonly [number, number];
}

function readField<T>(field: string | ((datum: T, index: number) => unknown), datum: T, index: number): unknown {
  return typeof field === 'function' ? field(datum, index) : (datum as unknown as Record<string, unknown>)[field];
}

/**
 * 原始行 → 每组一根小提琴。
 *
 * 五数概括走 `boxStats`（与箱线图同一个口径），所以同一份数据可以同时喂给
 * `violin`（轮廓）与 `box`（内箱）两个子层，不需要算两遍、也不会两处口径打架。
 */
export function groupViolin<T>(rows: readonly T[], options: GroupViolinOptions<T>): GroupViolinResult<T> {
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

  const draft: { x: string; datum: T; summary: BoxSummary; density: DensityResult }[] = [];
  let maxDensity = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const key of order) {
    const bucket = groups.get(key);
    if (!bucket) continue;
    const summary = boxStats(bucket.values);
    const density = kernelDensity(bucket.values, options);
    // 两样都不能少：没有五数就没法画内箱，没有密度就没有轮廓
    if (!summary || !density) continue;
    draft.push({ x: bucket.x, datum: bucket.datum, summary, density });
    if (density.maxDensity > maxDensity) maxDensity = density.maxDensity;
    if (density.lo < lo) lo = density.lo;
    if (density.hi > hi) hi = density.hi;
  }

  const violins: ViolinDatum<T>[] = draft.map((entry) => ({
    x: entry.x,
    datum: entry.datum,
    ...entry.summary,
    points: entry.density.points,
    bandwidth: entry.density.bandwidth,
    maxDensity,
    peakDensity: entry.density.maxDensity,
  }));

  const extent: readonly [number, number] = Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : [0, 1];
  return { violins, maxDensity, extent };
}
