import {guideTicks} from './ticks';

import type {Scale} from '../types';
import type {GuideContext, GuideNodeSpec, GuideTick, TickOptions} from './types';

export interface AxisLineOptions {
  readonly color?: string;
  readonly width?: number;
  readonly hidden?: boolean;
}

export interface AxisTickLineOptions {
  readonly color?: string;
  readonly width?: number;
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
  const {coord, plot} = ctx;
  const axis = options.axis ?? 'x';
  const scale: Scale | undefined = ctx.scales[axis];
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
  const lineWidth = options.line?.width ?? 1;
  const tickColor = options.tickLine?.color ?? lineColor;

  const ticks = guideTicks(scale, extent, options.tick ?? {}, ctx.dpr ?? 1);
  const out: GuideNodeSpec[] = [];
  // 坐标系只负责“plot 内偏移 → 屏幕”，轴本身不知道 plot 在哪
  const at = (x: number, y: number) => coord.map(x, y);

  if (axis === 'x') {
    const [x0, yBase] = at(0, plot.height);
    const [x1] = at(plot.width, plot.height);
    const axisY = yBase + offset;

    if (!options.line?.hidden) {
      out.push({
        id: `${prefix}:line`,
        layer: 'guides',
        attrs: {stroke: lineColor, lineWidth},
        geometry: {kind: 'line', x1: x0, y1: axisY, x2: x1, y2: axisY},
      });
    }

    const anchor = options.label?.anchor ?? 'middle';
    const baseline = options.label?.baseline ?? 'hanging';
    const rotate = options.label?.rotate ?? 0;

    ticks.forEach((tick: GuideTick, i: number) => {
      const [tx] = at(tick.position, plot.height);
      if (tickLength > 0 && !options.tickLine?.hidden) {
        out.push({
          id: `${prefix}:tick:${i}`,
          layer: 'guides',
          attrs: {stroke: tickColor, lineWidth: 1},
          geometry: {kind: 'line', x1: tx, y1: axisY, x2: tx, y2: axisY + tickLength},
        });
      }
      if (!options.label?.hidden) {
        out.push({
          id: `${prefix}:label:${i}`,
          layer: 'labels',
          attrs: {fill: labelFill, fontSize, fontFamily, textAnchor: anchor, dominantBaseline: baseline},
          geometry: {kind: 'text', text: tick.label, x: tx, y: axisY + tickLength + labelOffset, rotate},
        });
      }
    });

    if (options.title) {
      const titleSize = options.title.fontSize ?? DEFAULT_TITLE_SIZE;
      out.push({
        id: `${prefix}:title`,
        layer: 'labels',
        attrs: {fill: options.title.fill ?? TITLE_COLOR, fontSize: titleSize, fontFamily: options.title.fontFamily ?? fontFamily, textAnchor: 'middle', dominantBaseline: 'middle'},
        geometry: {kind: 'text', text: options.title.text, x: (x0 + x1) / 2, y: axisY + size - titleSize / 2 - (options.title.offset ?? 0)},
      });
    }
    return out;
  }

  const [xLeft, y0] = at(0, 0);
  const [, y1] = at(0, plot.height);
  const axisX = xLeft - offset;

  if (!options.line?.hidden) {
    out.push({
      id: `${prefix}:line`,
      layer: 'guides',
      attrs: {stroke: lineColor, lineWidth},
      geometry: {kind: 'line', x1: axisX, y1: y0, x2: axisX, y2: y1},
    });
  }

  const anchor = options.label?.anchor ?? 'end';
  const baseline = options.label?.baseline ?? 'middle';
  const rotate = options.label?.rotate ?? 0;

  ticks.forEach((tick: GuideTick, i: number) => {
    const [, ty] = at(0, tick.position);
    if (tickLength > 0 && !options.tickLine?.hidden) {
      out.push({
        id: `${prefix}:tick:${i}`,
        layer: 'guides',
        attrs: {stroke: tickColor, lineWidth: 1},
        geometry: {kind: 'line', x1: axisX, y1: ty, x2: axisX - tickLength, y2: ty},
      });
    }
    if (!options.label?.hidden) {
      out.push({
        id: `${prefix}:label:${i}`,
        layer: 'labels',
        attrs: {fill: labelFill, fontSize, fontFamily, textAnchor: anchor, dominantBaseline: baseline},
        geometry: {kind: 'text', text: tick.label, x: axisX - tickLength - labelOffset, y: ty, rotate},
      });
    }
  });

  if (options.title) {
    const titleSize = options.title.fontSize ?? DEFAULT_TITLE_SIZE;
    out.push({
      id: `${prefix}:title`,
      layer: 'labels',
      attrs: {fill: options.title.fill ?? TITLE_COLOR, fontSize: titleSize, fontFamily: options.title.fontFamily ?? fontFamily, textAnchor: 'middle', dominantBaseline: 'middle'},
      // y 轴标题竖排：绕锚点转 -90°，位置在轴带外缘
      geometry: {kind: 'text', text: options.title.text, x: axisX - size + titleSize / 2 + (options.title.offset ?? 0), y: (y0 + y1) / 2, rotate: -90},
    });
  }
  return out;
}

/** 轴带的像素厚度：调用方据此从画布尺寸里扣出 plot，guide 不测量文本 */
export function axisSize(options: AxisGuideOptions): number {
  return options.size ?? DEFAULT_SIZE;
}
