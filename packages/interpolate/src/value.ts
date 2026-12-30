import { lerp } from './number';
import { interpolateColor } from './color';

/**
 * 两端均为数字时线性插值，均为字符串时按颜色插值，类型不同时保持起始值。
 * @param a 起始值（number 或 color string）
 * @param b 结束值
 * @returns 插值函数
 */
export const interpolateValue = (a: number | string, b: number | string) => {
  if (typeof a === 'number' && typeof b === 'number') return lerp(a, b);
  if (typeof a === 'string' && typeof b === 'string') return interpolateColor(a, b);
  return () => a;
};
