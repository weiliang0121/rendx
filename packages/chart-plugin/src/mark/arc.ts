import {Node} from '@weiliang0121/rendx-engine';

import {DEFAULT_MARK_COLOR} from '../palette/series';

import {baselineOf, project} from './base';

import type {MarkContext, MarkDefinition, MarkRow} from '../types';
import type {PathShape} from '@weiliang0121/rendx-engine';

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

/** 外角：圆弧与此处的径向直线成 90°，圆角圆心离圆心 `R - r`，于是 `sin(shift) = r / (R - r)` */
function outerCorner(radius: number, corner: number): Corner {
  const rho = radius - corner;
  const shift = Math.asin(rho > 0 ? Math.min(1, corner / rho) : 1);
  return {shift, along: rho * Math.cos(shift)};
}

/** 内角：弧在另一侧，圆角圆心在 `R + r` 处（`corner / (radius + corner)` 恒小于 1） */
function innerCorner(radius: number, corner: number): Corner {
  const rho = radius + corner;
  const shift = Math.asin(corner / rho);
  return {shift, along: rho * Math.cos(shift)};
}

/** 尖角落在圆心时：两条径向线夹成 `span`，切点离圆心 `r / tan(span / 2)` */
function centerCorner(corner: number, span: number): number {
  return corner / Math.tan(span / 2);
}

/**
 * 这个圆角放不放得下。四个角要同时成立：弧上让出的角度不超过半个扇区，
 * 两个切点之间那段径向直线不能变成负长。
 */
function fitsCorner(corner: number, span: number, radii: Radii): boolean {
  const {inner, outer} = radii;
  const rho = outer - corner;
  // r ≥ R/2 时外角已经没有地方放圆角了
  if (rho <= 0 || corner / rho >= 1) return false;
  const o = outerCorner(outer, corner);
  if (o.shift > span / 2) return false;
  if (inner <= 0) {
    // 圆心那个角在内角 > 180° 时是反向的，不切；否则切点不能越过外角
    return span >= Math.PI || centerCorner(corner, span) <= o.along;
  }
  const i = innerCorner(inner, corner);
  return i.shift <= span / 2 && o.along >= i.along;
}

/**
 * 请求的圆角能落实多少。
 *
 * 放不下就按比例缩，缩到 0 就是直角——与 `padAngle` 比扇区还宽时不画是同一个口径：
 * 几何上行不通的事不做，也不悄悄画到扇区外面去。每次乘 0.75，24 次足够收到 1e-3 以下。
 */
function fitCorner(requested: number, span: number, radii: Radii): number {
  if (!(requested > 0)) return 0;
  let corner = requested;
  for (let i = 0; i < 24 && corner > EPS; i += 1) {
    if (fitsCorner(corner, span, radii)) return corner;
    corner *= 0.75;
  }
  return 0;
}

/**
 * 一片扇区的路径。
 *
 * 直角版：外弧 → 径向直线 → 内弧反向（没有内半径时走回圆心）→ 闭合。
 * 圆角版把每个角换成半径 `corner` 的小圆弧，弧上的切点让开 `shift` 弧度、直线上的切点退到
 * `along` 半径处，两个切点之间仍是直线（这一段必须留着：整条边都圆掉就不再是同一个扇区）。
 *
 * 圆角是**像素**半径，直接写进 `A` 的 `rx`/`ry`——极坐标的 `map` 是刚性变换（旋转 + 平移，
 * 不缩放），屏幕上的圆在参数空间里仍是圆。
 */
function sectorPath(segment: Segment, from: number, to: number, radii: Radii, requested: number): string {
  const {inner, outer} = radii;
  const span = to - from;
  // 第三个参数是这一条弧**实际画过**的角度：`largeArc` 只看它，不看整片的 span
  const arc = (radius: number, drawn: number, sweep: 0 | 1, end: string) => `A${round(radius)} ${round(radius)} 0 ${drawn > Math.PI ? 1 : 0} ${sweep} ${end}`;
  const corner = fitCorner(requested, span, radii);

  if (corner <= 0) {
    // 角度递增在屏幕上是逆时针，SVG 的 sweep=1 是顺时针
    let d = `M${segment(from, outer)}` + arc(outer, span, 0, segment(to, outer));
    d += inner > 0 ? `L${segment(to, inner)}` + arc(inner, span, 1, segment(from, inner)) + 'Z' : `L${segment(0, 0)}Z`;
    return d;
  }

  const fillet = (end: string) => `A${round(corner)} ${round(corner)} 0 0 0 ${end}`;
  const o = outerCorner(outer, corner);
  const outerFrom = from + o.shift;
  const outerTo = to - o.shift;

  let d = `M${segment(outerFrom, outer)}`;
  d += arc(outer, outerTo - outerFrom, 0, segment(outerTo, outer)) + fillet(segment(to, o.along));

  if (inner > 0) {
    const i = innerCorner(inner, corner);
    const innerFrom = from + i.shift;
    const innerTo = to - i.shift;
    d += `L${segment(to, i.along)}` + fillet(segment(innerTo, inner));
    d += arc(inner, innerTo - innerFrom, 1, segment(innerFrom, inner)) + fillet(segment(from, i.along));
    d += `L${segment(from, o.along)}`;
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
  const {padAngle = 0, fill = DEFAULT_MARK_COLOR, palette, stroke = 'none', strokeWidth, cornerRadius = 0} = options;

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
        d = sectorPath(segment, from, to, radii, cornerRadius);
      }

      (node.shape as PathShape).from(d);
    },
  };
}

/** 默认扇形 mark：半径取 y 标度 range，无缝隙 */
export const arcMark: MarkDefinition = createArcMark();
