import { ticks as linearTicks } from '@weiliang0121/rendx-core';

import { continuousScale } from './continuous';

import type { Scale } from '../types';

export interface LogScaleOptions {
  domain: readonly [number, number];
  range: readonly [number, number];
  /** 只影响刻度与取整，映射用自然对数，和底数无关 */
  base?: number;
  clamp?: boolean;
}

/**
 * 对数标度。
 *
 * 域必须同号且不含 0：混号或含 0 的域在对数空间没有意义，`map` 会返回 NaN 而不是抛错——
 * 数据脏了应当由上层过滤，标度不适合在这里替调用方做决定。
 */
export function logScale({ domain, range, base = 10, clamp = false }: LogScaleOptions): Scale {
  const [d0, d1] = domain;
  const negative = d0 < 0 && d1 < 0;
  const transform = negative ? { forward: (x: number) => -Math.log(-x), inverse: (y: number) => -Math.exp(-y) } : { forward: (x: number) => Math.log(x), inverse: (y: number) => Math.exp(y) };

  return continuousScale({
    domain,
    range,
    clamp,
    transform,
    ticks: (next, count) => logTicks(base, next, count),
    nice: (next) => logNice(base, next),
  });
}

/** 同号域上的对数刻度：底数为整数且跨度过小时，按 1..base-1 的倍数逐个给出（与 d3 一致）。 */
function logTicks(base: number, [d0, d1]: readonly [number, number], count: number): number[] {
  if (d0 === 0 || d1 === 0 || d0 * d1 < 0) return [];

  const reverse = d1 < d0;
  const negative = d0 < 0;
  const u = Math.abs(reverse ? d1 : d0);
  const v = Math.abs(reverse ? d0 : d1);
  const values = positiveLogTicks(base, u, v, count).map((x) => (negative ? -x : x));
  return reverse ? values.reverse() : values;
}

function positiveLogTicks(base: number, u: number, v: number, count: number): number[] {
  const logp = logOf(base);
  const pows = powOf(base);
  const i0 = logp(u);
  const j0 = logp(v);
  const n = Math.max(1, count);

  if (Number.isInteger(base) && j0 - i0 < n) {
    const z: number[] = [];
    const i = Math.floor(i0);
    const j = Math.ceil(j0);
    for (let p = i; p <= j; p += 1) {
      for (let m = 1; m < base; m += 1) {
        const t = p < 0 ? m / pows(-p) : m * pows(p);
        if (t < u) continue;
        if (t > v) break;
        z.push(t);
      }
    }
    if (z.length * 2 < n) return linearTicks(u, v, n);
    return z;
  }

  return linearTicks(i0, j0, Math.min(j0 - i0, n)).map(pows);
}

/**
 * 取整到 base 的整数次幂，向外扩（保持原方向）。
 *
 * 负域上的「向下」是往更负的方向走，而 `Math.floor` 是对幅值做的，所以取整方向
 * 必须跟着符号翻一次：不翻会得到 `[-90, -2] → [-10, -10]` 这种零宽的域。
 */
function logNice(base: number, [d0, d1]: readonly [number, number]): readonly [number, number] {
  const logp = logOf(base);
  const pows = powOf(base);
  /** 向下扩：正数取幅值 floor，负数取幅值 ceil 再翻回来 */
  const lower = (x: number) => (x < 0 ? -pows(Math.ceil(logp(-x))) : x > 0 ? pows(Math.floor(logp(x))) : 0);
  /** 向上扩：与 lower 相反 */
  const upper = (x: number) => (x < 0 ? -pows(Math.floor(logp(-x))) : x > 0 ? pows(Math.ceil(logp(x))) : 0);
  return d0 <= d1 ? [lower(d0), upper(d1)] : [upper(d0), lower(d1)];
}

// base 10 / 2 用平台上的精确实现：Math.log(x)/Math.log(base) 会把 1e6 算成 5.999999999999999，
// 边界值上的刻度数量会因此差一个
function logOf(base: number): (x: number) => number {
  if (base === 10) return Math.log10;
  if (base === 2) return Math.log2;
  if (base === Math.E) return Math.log;
  const k = Math.log(base);
  return (x: number) => Math.log(x) / k;
}

/** base 10 用 `+('1e' + x)` 取十进制幂：1e-7 这类值比 Math.pow(10, -7) 更接近字面量 */
function powOf(base: number): (x: number) => number {
  if (base === 10) return (x: number) => (!Number.isFinite(x) ? x : x < 0 ? 0 : Number(`1e${x}`));
  if (base === 2) return (x: number) => Math.pow(2, x);
  return (x: number) => Math.pow(base, x);
}
