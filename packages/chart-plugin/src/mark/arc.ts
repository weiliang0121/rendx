import { Node } from '@weiliang0121/rendx-engine';

import { DEFAULT_MARK_COLOR } from '../palette/series';

import { baselineOf, project } from './base';

import type { MarkContext, MarkDefinition, MarkRow } from '../types';
import type { PathShape } from '@weiliang0121/rendx-engine';

const TAU = Math.PI * 2;
const EPS = 1e-9;

const round = (value: number) => Math.round(value * 1000) / 1000;
const at = ([x, y]: readonly [number, number]) => `${round(x)},${round(y)}`;

type Segment = (angle: number, radius: number) => string;

/**
 * 圆角在一圈上的落点：弧上让开 `shift`（弧度），直线上的切点退到半径 `along` 处。
 *
 * 切点是**算出来的**而不是按弧长近似：圆角圆与弧、与径向直线同时相切，两个约束一起解，
 * 得到的圆心必然落在角平分方向上——近似会让圆角在一侧看起来「咬」进扇区一点。
 */
interface Corner {
  readonly shift: number;
  readonly along: number;
}

/** 外角的圆心落在半径 R - r 上，距分界半径 inset + r。 */
function outerCorner(radius: number, corner: number, inset: number): Corner {
  const rho = radius - corner;
  const shift = Math.asin((inset + corner) / rho);
  return { shift, along: rho * Math.cos(shift) };
}

/** 内角的圆心在半径 R + r 上，切边偏移相同。 */
function innerCorner(radius: number, corner: number, inset: number): Corner {
  const rho = radius + corner;
  const shift = Math.asin((inset + corner) / rho);
  return { shift, along: rho * Math.cos(shift) };
}

/** 尖角落在圆心时：两条径向线夹成 `span`，切点离圆心 `r / tan(span / 2)` */
function centerCorner(corner: number, span: number): number {
  return corner / Math.tan(span / 2);
}

/**
 * 这个圆角放不放得下。四个角要同时成立：弧上让出的角度不超过半个扇区，
 * 两个切点之间的直线须保留非负长度。
 */
function fitsCorner(corner: number, span: number, radii: Radii, inset: number): boolean {
  const { inner, outer } = radii;
  const rho = outer - corner;
  if (inset + corner >= rho) return false;
  const o = outerCorner(outer, corner, inset);
  if (o.shift > span / 2) return false;
  if (inner <= 0) {
    // 圆心那个角在内角 > 180° 时是反向的，不切；否则切点不能越过外角
    return span >= Math.PI || centerCorner(corner, span) <= o.along;
  }
  const i = innerCorner(inner, corner, inset);
  return i.shift <= span / 2 && o.along >= i.along;
}

/**
 * 请求的圆角能落实多少。
 *
 * 放不下就按比例缩，缩到 0 就是直角——与 `padAngle` 比扇区还宽时不画是同一个口径：
 * 几何上行不通的事不做，也不悄悄画到扇区外面去。每次乘 0.75，24 次足够收到 1e-3 以下。
 */
function fitCorner(requested: number, span: number, radii: Radii, inset: number): number {
  if (!(requested > 0)) return 0;
  let corner = requested;
  for (let i = 0; i < 24 && corner > EPS; i += 1) {
    if (fitsCorner(corner, span, radii, inset)) return corner;
    corner *= 0.75;
  }
  return 0;
}

/**
 * 一片扇区的路径。
 *
 * 直角版：外弧 → 切边 → 内弧反向（没有内半径时走回圆心）→ 闭合。
 * 圆角版把每个角换成半径 `corner` 的小圆弧，弧上的切点让开 `shift` 弧度，
 * 切边上的切点沿分界半径投影到 `along`，并保持垂直偏移 `inset`。
 *
 * 圆角是**像素**半径，直接写进 `A` 的 `rx`/`ry`——极坐标的 `map` 是刚性变换（旋转 + 平移，
 * 不缩放），屏幕上的圆在参数空间里仍是圆。
 */
function sectorPath(segment: Segment, from: number, to: number, radii: Radii, requested: number, inset: number): string {
  const { inner, outer } = radii;
  const span = to - from;
  // 第三个参数是这一条弧**实际画过**的角度：`largeArc` 只看它，不看整片的 span
  const arc = (radius: number, drawn: number, sweep: 0 | 1, end: string) => `A${round(radius)} ${round(radius)} 0 ${drawn > Math.PI ? 1 : 0} ${sweep} ${end}`;
  const corner = fitCorner(requested, span, radii, inset);

  if (corner <= 0) {
    // 同一切边和内外弧的交点拥有同样的垂直偏移，弧上的让角随半径变化。
    const outerShift = Math.asin(inset / outer);
    let d = `M${segment(from + outerShift, outer)}` + arc(outer, span - 2 * outerShift, 0, segment(to - outerShift, outer));
    if (inner <= 0) return d + `L${segment(0, 0)}Z`;
    const innerShift = Math.asin(inset / inner);
    d += `L${segment(to - innerShift, inner)}` + arc(inner, span - 2 * innerShift, 1, segment(from + innerShift, inner)) + 'Z';
    return d;
  }

  const side = (angle: number, along: number, direction: 1 | -1) => (inset === 0 ? segment(angle, along) : segment(angle + direction * Math.atan2(inset, along), Math.hypot(along, inset)));
  const fillet = (end: string) => `A${round(corner)} ${round(corner)} 0 0 0 ${end}`;
  const o = outerCorner(outer, corner, inset);
  const outerFrom = from + o.shift;
  const outerTo = to - o.shift;

  let d = `M${segment(outerFrom, outer)}`;
  d += arc(outer, outerTo - outerFrom, 0, segment(outerTo, outer)) + fillet(side(to, o.along, -1));

  if (inner > 0) {
    const i = innerCorner(inner, corner, inset);
    const innerFrom = from + i.shift;
    const innerTo = to - i.shift;
    d += `L${side(to, i.along, -1)}` + fillet(segment(innerTo, inner));
    d += arc(inner, innerTo - innerFrom, 1, segment(innerFrom, inner)) + fillet(side(from, i.along, 1));
    d += `L${side(from, o.along, 1)}`;
  } else if (span >= Math.PI) {
    // 圆心那个角的内角 > 180°，切了会往扇区外面鼓：直接走到圆心再出去
    d += `L${segment(to, 0)}L${segment(from, o.along)}`;
  } else {
    const cut = centerCorner(corner, span);
    d += `L${segment(to, cut)}` + fillet(segment(from, cut)) + `L${segment(from, o.along)}`;
  }

  return d + fillet(segment(outerFrom, outer)) + 'Z';
}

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
   * 扇区两侧各内缩一半，剩余角宽为零时隐藏扇区。
   */
  readonly padAngle?: number;
  /** 圆环扇区的等宽间隙（像素）。为正且内半径大于 0 时优先于 padAngle，窄扇区会减小间隙。 */
  readonly gap?: number;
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
  /**
   * 每个角的圆角半径（像素），默认 0。
   *
   * 和轴带宽度、图例格子一样是**给定量**：框架不去按扇区大小推一个「好看」的值。
   * 放不下时按几何上限收缩（见 `fitCorner`）——窄片和大圆角凑不到一起是几何事实，不是选项写错了。
   */
  readonly cornerRadius?: number;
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
    return { inner, outer };
  }

  const inner = options.innerRadius ?? (range ? Math.min(range[0], range[1]) : 0);
  const outer = options.outerRadius ?? (range ? Math.max(range[0], range[1]) : undefined);
  if (outer === undefined || outer <= inner) return null;
  return { inner, outer };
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
  const { padAngle = 0, gap = 0, fill = DEFAULT_MARK_COLOR, palette, stroke = 'none', strokeWidth, cornerRadius = 0 } = options;

  return {
    type: 'arc',
    create() {
      return Node.create('path', { fill, stroke, strokeWidth });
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

      const { inner, outer } = radii;
      const pixelGap = gap > 0 && inner > 0;
      const half = pixelGap ? 0 : Math.max(0, padAngle) / 2;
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
        // 在最窄的内弧上至少保留原角宽的一半；沿整条切边使用同一个偏移。
        const inset = pixelGap ? Math.min(gap / 2, inner * Math.sin(Math.min(span, Math.PI) / 4)) : 0;
        d = sectorPath(segment, from, to, radii, cornerRadius, inset);
      }

      (node.shape as PathShape).from(d);
    },
  };
}

/** 默认扇形 mark：半径取 y 标度 range，无缝隙 */
export const arcMark: MarkDefinition = /* @__PURE__ */ createArcMark();
