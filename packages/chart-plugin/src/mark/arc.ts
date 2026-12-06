import {Node} from 'rendx-engine';

import {baselineOf, project} from './base';

import type {MarkContext, MarkDefinition, MarkRow} from '../types';
import type {PathShape} from 'rendx-engine';

const TAU = Math.PI * 2;
const EPS = 1e-9;

const round = (value: number) => Math.round(value * 1000) / 1000;
const at = ([x, y]: readonly [number, number]) => `${round(x)},${round(y)}`;

export interface ArcMarkOptions {
  /**
   * 半径从哪来，默认 `'range'`。
   *
   * - `'range'`：取 y 标度的 `range` 两端当内、外半径。饼图 / 环形图就这样用——
   *   半径是**给定的像素区间**（`polarRadiusRange` 的返回值），与数据无关。
   * - `'value'`：外半径由 y 值映射（玫瑰图 / 南丁格尔玫瑰），内半径仍取 `innerRadius`。
   */
  readonly radius?: 'range' | 'value';
  /** 内半径（像素）；不写就用 `range` 的下端（`'value'` 时默认 0） */
  readonly innerRadius?: number;
  /** 外半径（像素）；不写就用 `range` 的上端 */
  readonly outerRadius?: number;
  /**
   * 扇区之间的缝隙（弧度），默认 0。
   *
   * 它是**角度**而不是像素：同一圈上内窄外宽，用像素给会让每个扇区各缺一块。
   * 缝隙比扇区本身还宽时那个扇区不画——画出反向的扇形比空着更难解释。
   */
  readonly padAngle?: number;
  readonly fill?: string;
  /**
   * 逐片配色，按行的**原始下标**取（`row.index % palette.length`）。
   *
   * 颜色是给定量：调色板由调用方给，图例条目也由调用方照着写——
   * 框架既不去数一共有几个类别，也不去生成色阶。
   */
  readonly palette?: readonly string[];
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

interface Radii {
  readonly inner: number;
  readonly outer: number;
}

function radiiOf(options: ArcMarkOptions, ctx: MarkContext, values: Readonly<Record<string, unknown>>): Radii | null {
  const scale = ctx.scales.y;
  const range = scale?.range;

  if (options.radius === 'value') {
    const outer = project(scale, values.y);
    const inner = options.innerRadius ?? 0;
    if (outer === undefined || outer <= inner) return null;
    return {inner, outer};
  }

  const inner = options.innerRadius ?? (range ? Math.min(range[0], range[1]) : 0);
  const outer = options.outerRadius ?? (range ? Math.max(range[0], range[1]) : undefined);
  if (outer === undefined || outer <= inner) return null;
  return {inner, outer};
}

/**
 * 扇形 mark（饼图 / 环形图 / 玫瑰图）。
 *
 * 一行一个扇区，角度来自 **x 通道**：`x0`（行上的累计起点）→ `x`（累计终点），
 * 与柱状图的「基线 → 值」是同一套口径（`baselineOf` 先看行上的 `<通道>0`）。
 * 所以饼图就是**极坐标里的堆叠段**，累计由调用方算——框架不替谁求和。
 *
 * 半径是像素，来自 y 标度的 `range`（见 `ArcMarkOptions.radius`），coord 只负责投影。
 *
 * 一条闭合 path 画完整个扇区（外弧 → 内弧反向 → 闭合）：环孔靠**反向绕行**留出来，
 * 与两段同向的圆做非零环绕填充得到的正是环。整圆（单片饼）不能用一条 `A` 命令——
 * 起点与终点重合会被当成零弧——所以拆成两个半圆。
 *
 * 方向约定：角度增大在 `polar` 里是**屏幕上逆时针**（投影用 `-sin`），
 * 而 SVG 的 sweep=1 是顺时针，所以正向扇区的 sweep 是 0。
 */
export function createArcMark<T = Record<string, unknown>>(options: ArcMarkOptions = {}): MarkDefinition<T> {
  const {padAngle = 0, fill = '#5b8ff9', palette, stroke = 'none', strokeWidth} = options;

  return {
    type: 'arc',
    create() {
      return Node.create('path', {fill, stroke, strokeWidth});
    },
    update(node: Node, row: MarkRow<T>, ctx: MarkContext) {
      const angleScale = ctx.scales.x;
      const start = project(angleScale, baselineOf(ctx, 'x', row.values));
      const end = project(angleScale, row.values.x);
      const radii = start === undefined || end === undefined ? null : radiiOf(options, ctx, row.values);

      if (start === undefined || end === undefined || !radii) {
        // 缺值不画：留在上一帧的形状上会冒充真实数据，而节点身份还要保留
        node.setVisible(false);
        return;
      }

      const half = Math.max(0, padAngle) / 2;
      const from = Math.min(start, end) + half;
      const to = Math.max(start, end) - half;
      const span = to - from;
      if (span <= EPS) {
        // 缝隙比扇区还宽：画出来会是一个反向的小扇形，比空着更误导
        node.setVisible(false);
        return;
      }

      if (!node.visible) node.setVisible(true);

      if (palette && palette.length > 0) {
        const color = palette[row.index % palette.length];
        // 只在真变了的时候写：attrs.set 会标脏，每次 pointermove 都换一遍没有意义
        if (node.attrs.get('fill') !== color) node.attrs.set('fill', color);
      }

      const {inner, outer} = radii;
      const segment = (angle: number, radius: number) => at(ctx.coord.map(angle, radius));

      let d: string;
      if (span >= TAU - EPS) {
        // 整环：两个半圆各画一次。外圈逆时针、内圈顺时针，非零环绕自然留出孔
        const outerEast = segment(0, outer);
        const outerWest = segment(Math.PI, outer);
        d = `M${outerEast}A${round(outer)} ${round(outer)} 0 1 0 ${outerWest}A${round(outer)} ${round(outer)} 0 1 0 ${outerEast}Z`;
        if (inner > 0) {
          const innerEast = segment(0, inner);
          const innerWest = segment(Math.PI, inner);
          d += `M${innerEast}A${round(inner)} ${round(inner)} 0 1 1 ${innerWest}A${round(inner)} ${round(inner)} 0 1 1 ${innerEast}Z`;
        }
      } else {
        const large = span > Math.PI ? 1 : 0;
        const head = segment(from, outer);
        const tail = segment(to, outer);
        // 角度递增在屏幕上是逆时针，SVG 的 sweep=1 是顺时针
        d = `M${head}A${round(outer)} ${round(outer)} 0 ${large} 0 ${tail}`;
        if (inner > 0) {
          d += `L${segment(to, inner)}A${round(inner)} ${round(inner)} 0 ${large} 1 ${segment(from, inner)}Z`;
        } else {
          d += `L${segment(0, 0)}Z`;
        }
      }

      (node.shape as PathShape).from(d);
      node.setDirty(true);
    },
  };
}

/** 默认扇形 mark：半径取 y 标度 range，无缝隙 */
export const arcMark: MarkDefinition = createArcMark();
