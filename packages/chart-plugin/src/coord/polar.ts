import type { Coord, PlotRect } from '../types';

export interface PolarCoordOptions {
  /** 极坐标占据的矩形，圆心取它的中心 */
  plot: PlotRect;
  /** 角度起点，弧度，0 指向正右、逆时针为正 */
  startAngle?: number;
  /** 角度终点，默认一整圈 */
  endAngle?: number;
}

const TAU = Math.PI * 2;

/**
 * 极坐标系。
 *
 * 入参是 **(角度, 半径)**，单位分别是弧度和像素；`cartesian` 的入参是 (x, y) 像素。
 * 两个坐标系的入参空间不同是刻意的：角度换成“归一化 0..1”只会多一层换算，
 * 而角度的自然单位就是弧度（角度标度直接 range 到 `[0, TAU]`）。
 *
 * 半径的取值范围由调用方（通常是半径标度的 range）决定，coord 不做缩放——
 * 这样“饼图挖洞”只改标度，不改坐标系。
 *
 * 屏幕坐标 y 向下，所以角度按 `-sin` 投影：0 在正右，π/2 在正上，和数学约定一致。
 */
export function polar({ plot, startAngle = 0, endAngle = TAU }: PolarCoordOptions): Coord {
  const cx = plot.x + plot.width / 2;
  const cy = plot.y + plot.height / 2;
  const sweep = endAngle - startAngle;

  return {
    plot,
    kind: 'polar',
    map: (angle, radius) => [cx + radius * Math.cos(angle), cy - radius * Math.sin(angle)],
    invert: (px, py) => {
      const dx = px - cx;
      const dy = cy - py;
      const radius = Math.hypot(dx, dy);
      // atan2 给 (-π, π]，先归一化到 [0, TAU) 再按扫掠方向折算成相对起点的偏移
      let turn = Math.atan2(dy, dx);
      if (turn < 0) turn += TAU;
      let offset = (((turn - startAngle) % TAU) + TAU) % TAU;
      if (sweep < 0 && offset !== 0) offset -= TAU;
      return [startAngle + offset, radius];
    },
  };
}

export interface PolarRadiusOptions {
  plot: PlotRect;
  /** 内半径（饼图挖洞），默认 0 */
  innerRadius?: number;
  /** 外半径，默认取矩形短边的一半 */
  outerRadius?: number;
}

/**
 * 半径的取值范围。
 *
 * 单独拿出来是因为它属于“布局”而不是“映射”：半径标度的 range 应当是
 * `polarRadiusRange(...)` 的返回值，角度标度用 `[startAngle, endAngle]`。
 */
export function polarRadiusRange({ plot, innerRadius = 0, outerRadius }: PolarRadiusOptions): readonly [number, number] {
  return [innerRadius, outerRadius ?? Math.min(plot.width, plot.height) / 2];
}
