import { toKey, toNumber } from '../channel/channel';

import type { MarkContext, Scale } from '../types';
import type { Point } from '@weiliang0121/rendx-core';

/**
 * 原始值 → 标度空间像素。
 *
 * 两类标度的取键方式不同：类别标度按 key 查表（`toKey` 归一化，与建 domain 时一致），
 * 连续标度喂数字。空串在类别域内是有效键，在连续轴上视为缺值。缺值与不可映射的值都返回
 * `undefined`——mark 据此把节点隐掉，而不是把它画在零上冒充真实数据。
 */
export function project(scale: Scale | undefined, value: unknown): number | undefined {
  if (!scale || value === null || value === undefined) return undefined;
  const input = typeof scale.bandwidth === 'function' ? toKey(value) : toNumber(value);
  if (input === undefined) return undefined;
  const px = scale.map(input);
  return Number.isFinite(px) ? px : undefined;
}

/** 标度空间 → 屏幕像素；任一轴无效就整点作废，避免半截坐标画到画布角落 */
export function toScreen(ctx: MarkContext, x: number | undefined, y: number | undefined): Point | undefined {
  if (x === undefined || y === undefined) return undefined;
  const [px, py] = ctx.coord.map(x, y);
  return Number.isFinite(px) && Number.isFinite(py) ? [px, py] : undefined;
}

/**
 * 数值通道的基线（原始单位）。
 *
 * 行上带 `<通道>0` 就用行上的（堆叠图的中段柱子、面积的下边界都在这里），
 * 否则退回通道配置里的 `baseline`，再否则是 0——柱状图从零起是通例，
 * 但“零”是兜底而不是写死，配置了 `baseline` 就是配置说了算。
 */
export function baselineOf(ctx: MarkContext, channel: string, values: Readonly<Record<string, unknown>>): number {
  const own = values[`${channel}0`];
  if (own !== undefined && own !== null && own !== '') {
    const n = toNumber(own);
    if (n !== undefined) return n;
  }
  return ctx.baselines[channel] ?? 0;
}

/**
 * 一串行的屏幕坐标，遇到无效点就断开。
 *
 * 返回的是**若干段**而不是一串点：折线在缺值处必须断开，否则会把两个相隔很远的点
 * 连成一条假线段（真实含义是“这段时间没数据”，不是“数据从 a 直线走到 b”）。
 */
export function pointSegments(rows: readonly { values: Readonly<Record<string, unknown>> }[], ctx: MarkContext, valueChannel: string): Point[][] {
  const segments: Point[][] = [];
  let current: Point[] | null = null;

  for (const row of rows) {
    const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values[valueChannel]));
    if (!point) {
      current = null;
      continue;
    }
    if (!current) {
      current = [];
      segments.push(current);
    }
    current.push(point);
  }

  return segments;
}

/**
 * 面积的上、下边界，成对断开。
 *
 * 上下两侧必须共用一个断点：某一行的上边界缺值时，下边界也不能单独延续，
 * 否则生出来的多边形会从缺值处折回去，视觉上是一块多出来的三角。
 */
export function areaSegments(rows: readonly { values: Readonly<Record<string, unknown>> }[], ctx: MarkContext, valueChannel: string, baselineChannel: string): { upper: Point[][]; lower: Point[][] } {
  const upper: Point[][] = [];
  const lower: Point[][] = [];
  let currentUpper: Point[] | null = null;
  let currentLower: Point[] | null = null;

  for (const row of rows) {
    const x = project(ctx.scales.x, row.values.x);
    const top = toScreen(ctx, x, project(ctx.scales.y, row.values[valueChannel]));
    const bottom = toScreen(ctx, x, project(ctx.scales.y, baselineOf(ctx, baselineChannel, row.values)));

    if (!top || !bottom) {
      currentUpper = null;
      currentLower = null;
      continue;
    }

    if (!currentUpper || !currentLower) {
      currentUpper = [];
      currentLower = [];
      upper.push(currentUpper);
      lower.push(currentLower);
    }
    currentUpper.push(top);
    currentLower.push(bottom);
  }

  return { upper, lower };
}

/**
 * 只压缩本次投影生成的点列。各连续段独立处理，面积的上下边界保留相同行。
 * 按原下标写回可同时去重和保序，不用为每个像素列建集合或排序。
 */
export function sampleByPixel(upper: Point[][], lower?: Point[][]) {
  for (let s = 0; s < upper.length; s++) {
    const top = upper[s];
    const bottom = lower?.[s];
    const limit = bottom ? 6 : 4;
    if (top.length <= limit) continue;
    let write = 0;
    let start = 0;
    while (start < top.length) {
      const column = Math.floor(top[start][0]);
      let min = start;
      let max = start;
      let minBase = start;
      let maxBase = start;
      let end = start + 1;
      while (end < top.length && Math.floor(top[end][0]) === column) {
        if (top[end][1] < top[min][1]) min = end;
        if (top[end][1] > top[max][1]) max = end;
        if (bottom) {
          if (bottom[end][1] < bottom[minBase][1]) minBase = end;
          if (bottom[end][1] > bottom[maxBase][1]) maxBase = end;
        }
        end++;
      }
      for (let i = start; i < end; i++) {
        if (end - start > limit && i !== start && i !== end - 1 && i !== min && i !== max && i !== minBase && i !== maxBase) continue;
        top[write] = top[i];
        if (bottom) bottom[write] = bottom[i];
        write++;
      }
      start = end;
    }
    top.length = write;
    if (bottom) bottom.length = write;
  }
}
