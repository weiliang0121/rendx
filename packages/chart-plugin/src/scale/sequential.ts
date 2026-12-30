import type { SequentialScale } from '../types';

export interface SequentialScaleOptions<R> {
  domain: readonly [number, number];
  /** t ∈ [0,1] → 任意值；颜色请传自己的插值函数（例如 rendx-interpolate 的 rgb） */
  interpolator: (t: number) => R;
  /** 默认 false，和 d3 一致：越界值交给插值函数外推 */
  clamp?: boolean;
}

/**
 * 连续 → 任意值：把值归一化成 t 再交给插值函数。
 *
 * 和 `linearScale` 的区别只在终点：一个落到像素，一个落到颜色。归一化逻辑共用同一套退化域处理。
 */
export function sequentialScale<R>({ domain, interpolator, clamp = false }: SequentialScaleOptions<R>): SequentialScale<R> {
  const [d0, d1] = domain;
  const span = d1 - d0;
  const flat = span === 0 || !Number.isFinite(span);

  const normalize = (value: unknown) => {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return NaN;
    const t = flat ? 0.5 : (raw - d0) / span;
    return clamp ? Math.min(Math.max(t, 0), 1) : t;
  };

  return {
    domain,
    normalize,
    apply(value) {
      const t = normalize(value);
      return Number.isFinite(t) ? interpolator(t) : undefined;
    },
  };
}
