import { guideScales } from './scales';
import { guideTicks } from './ticks';

import type { Scale } from '../types';
import type { GuideContext, GuideNodeSpec, GuideTick, TickOptions } from './types';

/** 轴画在哪一侧。y 轴用 `left` / `right`，x 轴用 `bottom` / `top` */
export type AxisSide = 'left' | 'right' | 'bottom' | 'top';

export interface AxisLineOptions {
  readonly color?: string;
  /** 轴线粗细，像素。渲染层的属性名是 `strokeWidth`（canvas 与 svg 两个后端读同一套） */
  readonly strokeWidth?: number;
  readonly hidden?: boolean;
}

export interface AxisTickLineOptions {
  readonly color?: string;
  readonly strokeWidth?: number;
  readonly hidden?: boolean;
}

export interface AxisLabelOptions {
  /** 旋转角，度；正数顺时针。旋转以标签锚点为中心 */
  readonly rotate?: number;
  readonly anchor?: 'start' | 'middle' | 'end';
  /** `dominantBaseline` 的取值；x 轴默认 `hanging`（文字向下挂），y 轴默认 `middle` */
  readonly baseline?: string;
  /** 距刻度线末端的距离，默认 6 */
  readonly offset?: number;
  readonly fontSize?: number;
  readonly fill?: string;
  readonly fontFamily?: string;
  readonly hidden?: boolean;
}

export interface AxisTitleOptions {
  readonly text: string;
  /** 沿轴带方向的距离，默认 0；正值往轴带外侧推 */
  readonly offset?: number;
  readonly fontSize?: number;
  readonly fill?: string;
  readonly fontFamily?: string;
}

/**
 * 一条轴。
 *
 * 全部尺寸都是给定的：`size` 是轴带厚度、`tickLength` 是刻度线长度、`label.offset` 是
 * 标签离刻度线的距离。**没有一项来自文本测量**——标签靠 `textAnchor` + `dominantBaseline`
 * 对齐，所以换字体、换语言、在 CI 里跑 headless，坐标都完全一样。
 *
 * 轴画在 plot **外面**：这就是 guide 不能和 marks 共用裁剪框的原因（见 `GuideLayerName`）。
 * `size` 只影响标题位置，以及给调用方一个“这条轴占多厚”的口径——plot 矩形始终由调用方给。
 */
export interface AxisGuideOptions {
  readonly type: 'axis';
  readonly id?: string;
  /** 轴方向，默认 `'x'` */
  readonly axis?: 'x' | 'y';
  /**
   * 画在哪一侧：y 轴 `'left'` / `'right'`，x 轴 `'bottom'` / `'top'`。
   * 缺省 x 走下边、y 走左边；给了与方向不匹配的值（比如 x 轴写 `'left'`）按缺省算。
   *
   * **右侧留白归调用方**：库不分配 gutter，plot 矩形始终是你给的——`side: 'right'` 时
   * 得自己把 plot 右边留够（偏移 + 刻度线 + 标签 + 轴带厚度），否否则会画到画布外面去。
   */
  readonly side?: AxisSide;
  /**
   * 读哪个 mark 子层的标度，缺省是图级（第一个子层）。
   * 双轴图就靠它：`{type: 'axis', axis: 'y', side: 'right', child: 'rate'}` 的刻度来自
   * `rate` 子层的 y 标度——两份域不同，所以同一个数值在左右两边的高度也不同。
   * 子层不存在时这条轴不画，不会悄悄改用另一条轴的数值。
   */
  readonly child?: string;
  /** 轴线离 plot 边的距离，正数朝外，默认 0 */
  readonly offset?: number;
  /** 轴带厚度：只用于标题位置与调用方布局，默认 28 */
  readonly size?: number;
  /** 刻度线长度，默认 4；0 表示不画刻度线 */
  readonly tickLength?: number;
  readonly tick?: TickOptions;
  readonly label?: AxisLabelOptions;
  readonly line?: AxisLineOptions;
  readonly tickLine?: AxisTickLineOptions;
  readonly title?: AxisTitleOptions;
}

const DEFAULT_SIZE = 28;
const DEFAULT_TICK_LENGTH = 4;
const DEFAULT_LABEL_OFFSET = 6;
const DEFAULT_LABEL_SIZE = 11;
const DEFAULT_TITLE_SIZE = 12;
const LINE_COLOR = '#c8d0da';
const LABEL_COLOR = '#56606d';
const TITLE_COLOR = '#364152';

export function buildAxis(options: AxisGuideOptions, ctx: GuideContext, prefix: string): GuideNodeSpec[] {
  const { coord, plot } = ctx;
  const axis = options.axis ?? 'x';
  const scale: Scale | undefined = guideScales(ctx, options.child)[axis];
  if (!scale) return [];

  const extent = axis === 'x' ? plot.width : plot.height;
  const offset = options.offset ?? 0;
  const size = options.size ?? DEFAULT_SIZE;
  const tickLength = Math.max(0, options.tickLength ?? DEFAULT_TICK_LENGTH);
  const labelOffset = options.label?.offset ?? DEFAULT_LABEL_OFFSET;
  const fontSize = options.label?.fontSize ?? DEFAULT_LABEL_SIZE;
  const fontFamily = options.label?.fontFamily;
  const labelFill = options.label?.fill ?? LABEL_COLOR;
  const lineColor = options.line?.color ?? LINE_COLOR;
  const strokeWidth = options.line?.strokeWidth ?? 1;
  // 刻度线的粗细是**自己的**：默认 1，和轴线分开给（写在一个字段里会让「轴线加粗」连刻度一起变）
  const tickStrokeWidth = options.tickLine?.strokeWidth ?? 1;
  const tickColor = options.tickLine?.color ?? lineColor;

  const ticks = guideTicks(scale, extent, options.tick ?? {}, ctx.dpr ?? 1);
  const out: GuideNodeSpec[] = [];
  // 坐标系只负责“plot 内偏移 → 屏幕”，轴本身不知道 plot 在哪
  const at = (x: number, y: number) => coord.map(x, y);

  // 镜像只翻一个符号：轴线朝外推、刻度朝外伸，两个方向始终一致。
  // 但两个轴的外侧不是同一个方向：x 轴下边朝下（+1）、y 轴左边朝左（-1），所以基准符号不同。
  const flipped = axis === 'x' ? options.side === 'top' : options.side === 'right';
  const dir = (axis === 'x') !== flipped ? 1 : -1;

  if (axis === 'x') {
    // top 贴 plot 上边、bottom 贴下边；`at` 的第二个参数就是这条边在 plot 内的偏移
    const edge = flipped ? 0 : plot.height;
    const [x0, yBase] = at(0, edge);
    const [x1] = at(plot.width, edge);
    const axisY = yBase + dir * offset;

    if (!options.line?.hidden) {
      out.push({
        id: `${prefix}:line`,
        layer: 'guides',
        attrs: { stroke: lineColor, strokeWidth },
        geometry: { kind: 'line', x1: x0, y1: axisY, x2: x1, y2: axisY },
      });
    }

    const anchor = options.label?.anchor ?? 'middle';
    // 下边的字向下挂，上边的字应当“压在锚点上方”，所以用 alphabetic（'auto'）基线
    const baseline = options.label?.baseline ?? (flipped ? 'auto' : 'hanging');
    const rotate = options.label?.rotate ?? 0;

    ticks.forEach((tick: GuideTick) => {
      const [tx] = at(tick.position, edge);
      if (tickLength > 0 && !options.tickLine?.hidden) {
        out.push({
          id: `${prefix}:tick:${tick.index}`,
          layer: 'guides',
          attrs: { stroke: tickColor, strokeWidth: tickStrokeWidth },
          geometry: { kind: 'line', x1: tx, y1: axisY, x2: tx, y2: axisY + dir * tickLength },
        });
      }
      if (!options.label?.hidden) {
        out.push({
          id: `${prefix}:label:${tick.index}`,
          layer: 'labels',
          attrs: { fill: labelFill, fontSize, fontFamily, textAnchor: anchor, dominantBaseline: baseline },
          geometry: { kind: 'text', text: tick.label, x: tx, y: axisY + dir * (tickLength + labelOffset), rotate },
        });
      }
    });

    if (options.title) {
      const titleSize = options.title.fontSize ?? DEFAULT_TITLE_SIZE;
      out.push({
        id: `${prefix}:title`,
        layer: 'labels',
        attrs: { fill: options.title.fill ?? TITLE_COLOR, fontSize: titleSize, fontFamily: options.title.fontFamily ?? fontFamily, textAnchor: 'middle', dominantBaseline: 'middle' },
        geometry: { kind: 'text', text: options.title.text, x: (x0 + x1) / 2, y: axisY + dir * (size - titleSize / 2 - (options.title.offset ?? 0)) },
      });
    }
    return out;
  }

  // left 贴 plot 左边、right 贴右边；标记、标签、标题都朝外排
  const edge = flipped ? plot.width : 0;
  const [xLeft, y0] = at(edge, 0);
  const [, y1] = at(edge, plot.height);
  const axisX = xLeft + dir * offset;

  if (!options.line?.hidden) {
    out.push({
      id: `${prefix}:line`,
      layer: 'guides',
      attrs: { stroke: lineColor, strokeWidth },
      geometry: { kind: 'line', x1: axisX, y1: y0, x2: axisX, y2: y1 },
    });
  }

  // 左边的字右对齐、右边的字左对齐：都是向轴外伸长，不需要知道文本有多宽
  const anchor = options.label?.anchor ?? (flipped ? 'start' : 'end');
  const baseline = options.label?.baseline ?? 'middle';
  const rotate = options.label?.rotate ?? 0;

  ticks.forEach((tick: GuideTick) => {
    const [, ty] = at(edge, tick.position);
    if (tickLength > 0 && !options.tickLine?.hidden) {
      out.push({
        id: `${prefix}:tick:${tick.index}`,
        layer: 'guides',
        attrs: { stroke: tickColor, strokeWidth: tickStrokeWidth },
        geometry: { kind: 'line', x1: axisX, y1: ty, x2: axisX + dir * tickLength, y2: ty },
      });
    }
    if (!options.label?.hidden) {
      out.push({
        id: `${prefix}:label:${tick.index}`,
        layer: 'labels',
        attrs: { fill: labelFill, fontSize, fontFamily, textAnchor: anchor, dominantBaseline: baseline },
        geometry: { kind: 'text', text: tick.label, x: axisX + dir * (tickLength + labelOffset), y: ty, rotate },
      });
    }
  });

  if (options.title) {
    const titleSize = options.title.fontSize ?? DEFAULT_TITLE_SIZE;
    out.push({
      id: `${prefix}:title`,
      layer: 'labels',
      attrs: { fill: options.title.fill ?? TITLE_COLOR, fontSize: titleSize, fontFamily: options.title.fontFamily ?? fontFamily, textAnchor: 'middle', dominantBaseline: 'middle' },
      // y 轴标题竖排：绕锚点转 -90°，位置在轴带外缘（左右两侧阅读方向一致，不随 side 翻）
      geometry: { kind: 'text', text: options.title.text, x: axisX + dir * (size - titleSize / 2 - (options.title.offset ?? 0)), y: (y0 + y1) / 2, rotate: -90 },
    });
  }
  return out;
}

/** 轴带的像素厚度：调用方据此从画布尺寸里扣出 plot，guide 不测量文本 */
export function axisSize(options: AxisGuideOptions): number {
  return options.size ?? DEFAULT_SIZE;
}
