import { formatTick } from '../guide/format';

import type { GuideSpec, TickFormat } from '../guide';
import type { HitAxis, HitOptions } from './hit';
import type { Key, PlotRect, Scale } from '../types';

/**
 * 一次命中的结果，交给 `format` 与刷选共用。
 *
 * `values` 是**每个子层**里这一行的通道值（柱 + 线的组合图因此一次能拿到两列数），
 * `rows` 是驱动子层在这一列上的所有行（分组柱会有多个 key）。`x` / `y` 是指针反解值——
 * 它回答「指针落在哪」，不回答「这一行是多少」，两者别混。
 */
export interface ChartHit<T = Record<string, unknown>> {
  readonly panel: string | null;
  readonly axis: HitAxis;
  readonly key: Key;
  /** 同一列上的所有 key（类别轴分组时有多个），第一个就是 `key` */
  readonly keys: readonly Key[];
  readonly datum: T;
  readonly x: unknown;
  readonly y: unknown;
  readonly px: number;
  readonly py: number;
  /** 驱动子层在这一列上的行 */
  readonly rows: readonly { readonly key: Key; readonly values: Readonly<Record<string, unknown>> }[];
  /** 子层 id → 这一行的通道值；子层里没有这一行就不出现 */
  readonly values: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** 命中行在屏幕上的位置：驱动轴吸附到那一行，另一轴取指针 */
  readonly snap: readonly [number, number];
}

/**
 * tooltip 的样式与内容。
 *
 * 尺寸全是给定量——宽度、行高、内边距、偏移都是像素常量，这里不测量文本：
 * 文本比盒子长就会溢出，与坐标轴标签、facet 标题同一条口径。
 */
export interface TooltipOptions<T = Record<string, unknown>> {
  /** 盒子宽度（像素） */
  readonly width: number;
  /** 行高（像素） */
  readonly lineHeight: number;
  /** 内边距（像素），默认 8 */
  readonly padding?: number;
  /** 指针到盒子的偏移（像素），默认 `[14, 14]`；靠近右/下边时会自动翻到另一侧 */
  readonly offset?: readonly [number, number];
  /** 字号，默认 11。文本基线按行顶 + 字号算（SVG 没有 `dominant-baseline` 映射，两边同口径） */
  readonly fontSize?: number;
  readonly fontFamily?: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly color?: string;
  /** 返回逐行文本，第一行当标题。省略时沿用对应轴显式声明的数值或 UTC 格式。 */
  readonly format?: (hit: ChartHit<T>) => readonly string[];
  /** 碰哪一行：按哪个通道就近、连续轴的距离上限、用哪个子层做判断 */
  readonly hit?: HitOptions;
  /** 十字准线：贴着命中行的那一刻画一条线，横着还是竖着由 `axis` 决定 */
  readonly crosshair?: { readonly stroke?: string };
}

export interface TooltipLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

export interface TooltipLayout {
  readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly lines: readonly TooltipLine[];
}

/**
 * 盒子与每行文本的位置。
 *
 * 翻边规则：默认摆在指针右下方，右边放不下就翻到左侧，下边放不下就翻到上方，
 * 最后再钳进 plot——所以贴着画布边缘悬停时，盒子不会跑到轴带或画布外面去。
 */
export function tooltipLayout<T>(options: TooltipOptions<T>, plot: PlotRect, pointer: readonly [number, number], lines: readonly string[]): TooltipLayout {
  const padding = options.padding ?? 8;
  const [dx, dy] = options.offset ?? [14, 14];
  const fontSize = options.fontSize ?? 11;
  const width = options.width;
  const height = padding * 2 + Math.max(1, lines.length) * options.lineHeight;

  const maxX = plot.x + plot.width - width;
  const maxY = plot.y + plot.height - height;
  let x = pointer[0] + dx;
  if (x > maxX) x = pointer[0] - dx - width;
  x = Math.min(Math.max(x, plot.x), Math.max(plot.x, maxX));
  let y = pointer[1] + dy;
  if (y > maxY) y = pointer[1] - dy - height;
  y = Math.min(Math.max(y, plot.y), Math.max(plot.y, maxY));

  return {
    box: { x, y, width, height },
    lines: lines.map((text, i) => ({ text, x: x + padding, y: y + padding + options.lineHeight * i + fontSize })),
  };
}

/**
 * 内置内容：第一行是驱动轴上的值，之后一行一个子层。
 *
 * 用子层 id 当初这几行的标签，因为它是调用方唯一给定的名字（`children: [{type: 'bar'}, {type: 'line'}]`
 * 的 id 就是 `bar` / `line`）。要写中文名就自己传 `format`——框架不猜字段的含义。
 */
export function defaultTooltipLines<T>(hit: ChartHit<T>): string[] {
  return tooltipLines(hit, text);
}

/** 子层专用轴优先。未指定子层的轴只为共用同一标度的通道提供格式。 */
export function axisTooltipLines<T>(hit: ChartHit<T>, guides: readonly GuideSpec[], driver: string | undefined, scaleOf: (child: string | undefined, axis: HitAxis) => Scale | undefined): string[] {
  return tooltipLines(hit, (value, axis, child = driver) => {
    let shared: TickFormat | undefined;
    for (const guide of guides) {
      if (guide.type !== 'axis' || (guide.axis ?? 'x') !== axis) continue;
      const format = guide.tick?.format;
      if (format === undefined || typeof format === 'function') continue;
      if (guide.child === child) return formatTick(value, format);
      if (guide.child === undefined) shared ??= format;
    }
    if (shared) {
      const scale = scaleOf(child, axis);
      if (scale && scale === scaleOf(undefined, axis)) return formatTick(value, shared);
    }
    return text(value);
  });
}

function tooltipLines<T>(hit: ChartHit<T>, label: (value: unknown, axis: HitAxis, child?: string) => string): string[] {
  const valueChannel = hit.axis === 'x' ? 'y' : 'x';
  const primary = hit.rows[0];
  const title = primary ? primary.values[hit.axis] : hit[hit.axis];
  const lines = [label(title, hit.axis)];
  for (const [id, values] of Object.entries(hit.values)) {
    const value = values[valueChannel];
    if (value === undefined || value === null || value === '') continue;
    lines.push(`${id} ${label(value, valueChannel, id)}`);
  }
  return lines;
}

function text(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value === undefined || value === null) return '';
  return String(value);
}
