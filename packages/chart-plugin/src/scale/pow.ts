import { continuousScale } from './continuous';

import type { Scale } from '../types';

export interface PowScaleOptions {
  domain: readonly [number, number];
  range: readonly [number, number];
  /** 幂次，默认 2；0.5 等价于 sqrtScale */
  exponent?: number;
  clamp?: boolean;
}

/** 保号的幂变换：负数不会变成 NaN，而是按符号对称映射。 */
const powTransform = (exponent: number) => ({
  forward: (x: number) => (x < 0 ? -Math.pow(-x, exponent) : Math.pow(x, exponent)),
  inverse: (y: number) => (y < 0 ? -Math.pow(-y, 1 / exponent) : Math.pow(y, 1 / exponent)),
});

/**
 * 幂标度。
 *
 * 面积正比于数值（exponent=0.5）或数值正比于面积（exponent=2）时用，
 * 刻度仍按未变换的 domain 生成——d3 也是这个选择，变换后的刻度在轴上没法读。
 */
export function powScale({ domain, range, exponent = 2, clamp = false }: PowScaleOptions): Scale {
  return continuousScale({
    domain,
    range,
    clamp,
    transform: exponent === 1 ? undefined : powTransform(exponent),
  });
}

/** 开方标度：`powScale` 的 exponent=0.5 快捷方式，气泡图按面积编码时用。 */
export function sqrtScale({ domain, range, clamp = false }: Omit<PowScaleOptions, 'exponent'>): Scale {
  return powScale({ domain, range, clamp, exponent: 0.5 });
}
