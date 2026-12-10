import { toNumber } from '../channel';
import { rowPixel } from './hit';

import type { HitQuery } from './hit';
import type { Key, PlotRect, Scale } from '../types';

/**
 * 刷选沿哪个方向取数。
 *
 * `'x'` / `'y'` 是「单轴选区」：矩形在另一轴上铺满 plot，看起来就是一段区间；
 * `'xy'` 是真正的矩形选区，两个轴都要落在框里。
 */
export type BrushAxes = 'x' | 'y' | 'xy';

/** 屏幕矩形，与 `PlotRect` 同一坐标空间 */
export interface BrushBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * 刷选的选项。
 *
 * 只做三件事：把拖拽框钳进 plot、用 `invert` 把框换成数据、把框里的行算出来。
 * 缩放与联动不在这里——那是拿着 `keys` / 区间去改 `domain` 的调用方策略。
 */
export interface BrushOptions {
  /** 取数方向，默认 `'x'` */
  readonly axes?: BrushAxes;
  readonly fill?: string;
  readonly stroke?: string;
  /** 拖拽距离小于这个像素数就不算刷选（当作点击），默认 3 */
  readonly threshold?: number;
  /** 选完（松手）时回调。拖拽过程中不叫，避免每帧一次上位逻辑 */
  readonly onSelect?: (selection: BrushSelection) => void;
}

/**
 * 刷选的结果。
 *
 * 主输出是 `keys`——**选了哪些行**，按数据算，不按图形算：线上的点、被柱盖住的点、
 * 压到亚像素的类别都算得进来。`x` / `y` 是附带的反解区间，只有连续 / 时间轴才有：
 * 类别轴上「区间」没有意义（域是有序 key 列表，不是一段连续的值），那里恒为 `null`。
 */
export interface BrushSelection {
  readonly panel: string | null;
  /** 选区矩形，已钳在 plot 内 */
  readonly box: BrushBox;
  /** 驱动轴上的数值区间（升序）；类别轴上是 `null` */
  readonly x: readonly [number, number] | null;
  readonly y: readonly [number, number] | null;
  readonly keys: readonly Key[];
}

/** 选区矩形，已钳在 plot 内；`axis: 'x'` 时竖直方向铺满 plot（横向同理） */
export function brushBox(plot: PlotRect, from: readonly [number, number], to: readonly [number, number], axes: BrushAxes): BrushBox {
  const clamp = (value: number, lo: number, hi: number) => (value < lo ? lo : value > hi ? hi : value);
  const x0 = clamp(from[0], plot.x, plot.x + plot.width);
  const y0 = clamp(from[1], plot.y, plot.y + plot.height);
  const x1 = clamp(to[0], plot.x, plot.x + plot.width);
  const y1 = clamp(to[1], plot.y, plot.y + plot.height);
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  if (axes === 'x') return { x: left, y: plot.y, width: right - left, height: plot.height };
  if (axes === 'y') return { x: plot.x, y: top, width: plot.width, height: bottom - top };
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * 选区矩形 → 选中的行。
 *
 * 判据是每行的**位置是否落在框里**，而不是图形是否与框相交：这样框住一根柱的中段也算选中，
 * 不会因为柱子很高、框很矮而漏掉。缺值行没有位置，因此永远选不中——它本来就没画出来。
 */
export function brushSelection(query: HitQuery, box: BrushBox, axes: BrushAxes, panel: string | null): BrushSelection {
  const [l0x, l0y] = query.coord.invert(box.x, box.y);
  const [l1x, l1y] = query.coord.invert(box.x + box.width, box.y + box.height);
  const loX = Math.min(l0x, l1x);
  const hiX = Math.max(l0x, l1x);
  const loY = Math.min(l0y, l1y);
  const hiY = Math.max(l0y, l1y);

  const keys: Key[] = [];
  for (const row of query.rows) {
    const [px, py] = rowPixel(query, row);
    if (px === undefined || py === undefined) continue;
    const inX = axes === 'y' || (px >= loX && px <= hiX);
    const inY = axes === 'x' || (py >= loY && py <= hiY);
    if (inX && inY) keys.push(row.key);
  }

  return {
    panel,
    box,
    x: axes === 'y' ? null : numericRange(query.scales.x, loX, hiX),
    y: axes === 'x' ? null : numericRange(query.scales.y, loY, hiY),
    keys,
  };
}

/**
 * 反解出来的区间。
 *
 * 类别标度返回 `null`：`invert` 给的是 key，两个 key 之间没有「区间」。连续标度按数值排好序，
 * 时间标度给的是毫秒（与 `invert` 的口径一致）。
 */
function numericRange(scale: Scale | undefined, lo: number, hi: number): readonly [number, number] | null {
  if (!scale || typeof scale.step === 'function') return null;
  const a = toNumber(scale.invert(lo));
  const b = toNumber(scale.invert(hi));
  if (a === undefined || b === undefined) return null;
  return a <= b ? [a, b] : [b, a];
}
