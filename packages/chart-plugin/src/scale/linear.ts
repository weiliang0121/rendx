import { continuousScale } from './continuous';

import type { Scale } from '../types';

export interface LinearScaleOptions {
  domain: readonly [number, number];
  range: readonly [number, number];
  /** 是否把结果夹在 range 内，默认 false */
  clamp?: boolean;
}

/**
 * 线性标度。
 *
 * 只有 `domain` 参与放缩：窗口化就是把 domain 换成可见区间的端点，`map` / `invert` 不变。
 */
export function linearScale({ domain, range, clamp = false }: LinearScaleOptions): Scale {
  return continuousScale({ domain, range, clamp });
}
