import type {Coord, PlotRect} from './types';

/**
 * 直角坐标系。
 *
 * 标度的 range 用 `[0, plot.width]` / `[plot.height, 0]` 表达方向，coord 只负责把值平移到
 * plot 矩形里。这样“翻转 y 轴”是标度的事，“图放在画布哪一块”是 coord 的事，两者互不影响。
 */
export function cartesian(plot: PlotRect): Coord {
  return {
    plot,
    map: (x, y) => [plot.x + x, plot.y + y],
    invert: (px, py) => [px - plot.x, py - plot.y],
  };
}
