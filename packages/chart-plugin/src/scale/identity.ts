import type { Scale } from '../types';

/**
 * 恒等标度：值本身就是像素。
 *
 * 用于已经算好屏幕坐标的场景（例如把别的库的布局结果接进来），
 * 或者调试时绕开标度看原始几何。`domain` / `range` 只是为了满足接口，不参与运算。
 */
export function identityScale(): Scale {
  return {
    kind: 'identity',
    domain: [0, 1],
    range: [0, 1],
    map: (value) => Number(value),
    invert: (pixel) => pixel,
  };
}
