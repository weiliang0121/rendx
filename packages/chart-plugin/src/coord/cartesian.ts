import type { Coord, PlotRect } from '../types';

/**
 * 直角坐标系。
 *
 * 入参是 **plot 内的像素**：`x` 向右、`y` 向下（canvas 方向）。方向由标度的 range 决定——
 * 想让数值向上就让 y 标度用 `[height, 0]`，这样“翻转轴”是标度的事，“图放在哪一块”是 coord 的事。
 */
export function cartesian(plot: PlotRect): Coord {
  return {
    plot,
    kind: 'cartesian',
    map: (x, y) => [plot.x + x, plot.y + y],
    invert: (px, py) => [px - plot.x, py - plot.y],
  };
}
