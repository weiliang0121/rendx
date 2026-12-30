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
 * 提示框按给定的宽度、行高和内边距布局。长文本可能溢出，自动布局不调整提示框尺寸。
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
  /** 字号，默认 11。文本基线为行顶坐标加字号。 */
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
 * 最后将左上角限制在 plot 内。盒子比 plot 大时仍可能溢出。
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
 * 每行以子层 id 开头。独立调用时直接使用原值，插件默认提示还会应用轴上声明的格式。
 */
export function defaultTooltipLines<T>(hit: ChartHit<T>): string[] {
  return tooltipLines(hit, text);
}

/** 子层专用轴优先。未指定子层的轴只为共用同一标度的通道提供格式。 */
export function axisTooltipLines<T>(hit: ChartHit<T>, guides: readonly GuideSpec[], driver: string | undefined, scaleOf: (child: string | undefined, axis: HitAxis) => Scale | undefined, mode?: 'heatmap' | 'grouped'): string[] {
  const label = (value: unknown, axis: HitAxis, child = driver) => {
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
  };
  return tooltipLines(hit, label, driver, mode);
}

function tooltipLines<T>(hit: ChartHit<T>, label: (value: unknown, axis: HitAxis, child?: string) => string, driver?: string, mode?: 'heatmap' | 'grouped'): string[] {
  const valueChannel = hit.axis === 'x' ? 'y' : 'x';
  const primary = hit.rows[0];
  const title = primary ? primary.values[hit.axis] : hit[hit.axis];
  const lines = [mode === 'heatmap' && primary ? `${label(primary.values.x, 'x')} · ${label(primary.values.y, 'y')}` : label(title, hit.axis)];
  for (const [id, values] of Object.entries(hit.values)) {
    if (id === driver && mode === 'heatmap') {
      lines.push(`${id} ${text(values.value)}`);
      continue;
    }
    if (id === driver && mode === 'grouped') {
      for (const row of hit.rows) {
        const value = row.values[valueChannel];
        if (value != null && value !== '') lines.push(`${text(row.values.color)} ${label(value, valueChannel, id)}`);
      }
      continue;
    }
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
