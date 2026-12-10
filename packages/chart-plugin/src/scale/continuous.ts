import { nice as niceDomain, ticks as linearTicks } from '@weiliang0121/rendx-core';

import type { Scale } from '../types';

/** 单调变换：log / pow 通过它接入同一套连续标度实现，映射与反解都只写一次。 */
export interface ScaleTransform {
  forward(value: number): number;
  inverse(value: number): number;
}

const IDENTITY: ScaleTransform = {
  forward: (value) => value,
  inverse: (value) => value,
};

export interface ContinuousScaleConfig {
  domain: readonly [number, number];
  range: readonly [number, number];
  /** 夹取到 domain 内，默认 false：越界值交给 mark 决定画不画 */
  clamp?: boolean;
  transform?: ScaleTransform;
  /** 自定义刻度；默认按 domain 生成线性刻度 */
  ticks?: (domain: readonly [number, number], count: number) => number[];
  /** 自定义取整；默认把端点推到“好”的数值 */
  nice?: (domain: readonly [number, number], count: number) => readonly [number, number];
}

/**
 * 连续标度的公共实现。
 *
 * 只做三件事：把值变换到 `t ∈ [0,1]`、把 t 插值到 range、把像素反解回值。
 * 变换前后的域都只有两个端点——多段线性（d3 的 piecewise）故意不支持：图表的域来自数据，
 * 分段线性会让“换 domain 就是缩放”这条语义失效。
 *
 * 退化域（端点相同）固定落在 range 中点，和 d3 的 `normalize` 一致：
 * 单值数据贴在边上会看起来像画错，落在中间更合常理。
 */
export function continuousScale(config: ContinuousScaleConfig): Scale {
  const { domain, range } = config;
  const transform = config.transform ?? IDENTITY;
  const [r0, r1] = range;
  const [d0, d1] = domain;
  const lo = Math.min(d0, d1);
  const hi = Math.max(d0, d1);
  const t0 = transform.forward(d0);
  const t1 = transform.forward(d1);
  const span = t1 - t0;
  // 退化域：端点相同，固定落在 range 中点
  const flat = span === 0;
  // 域进了变换之后不可用（如对数域的负端点、含 0），整支标度都算不出值
  const usable = Number.isFinite(t0) && Number.isFinite(t1);
  const clampValue = (value: number) => (value < lo ? lo : value > hi ? hi : value);

  return {
    kind: 'continuous',
    domain,
    range,
    map(value) {
      if (value === null || value === undefined) return NaN;
      const raw = Number(value);
      // null / NaN 不抛错：图表里缺值很常见，交给 mark 决定画不画
      if (!usable || !Number.isFinite(raw)) return NaN;
      const x = config.clamp ? clampValue(raw) : raw;
      const t = flat ? 0.5 : (transform.forward(x) - t0) / span;
      return r0 * (1 - t) + r1 * t;
    },
    invert(pixel) {
      const p = Number(pixel);
      if (!usable || !Number.isFinite(p)) return NaN;
      const t = r1 === r0 ? 0.5 : (p - r0) / (r1 - r0);
      const value = transform.inverse(flat ? t0 : t0 + t * span);
      return config.clamp ? clampValue(value) : value;
    },
    ticks(count = 10) {
      return config.ticks ? config.ticks(domain, count) : linearTicks(d0, d1, count);
    },
    nice(count = 10) {
      const next = config.nice ? config.nice(domain, count) : niceLinear(domain, count);
      return continuousScale({ ...config, domain: [next[0], next[1]] });
    },
  };
}

/** 线性取整，保持原方向：递减域取整后仍然是递减域。 */
export function niceLinear([d0, d1]: readonly [number, number], count: number): readonly [number, number] {
  if (d0 > d1) {
    const [a, b] = niceDomain(d1, d0, count);
    return [b, a];
  }
  return niceDomain(d0, d1, count);
}
