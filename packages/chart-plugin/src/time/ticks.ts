import { tickStep } from '@weiliang0121/rendx-core';

import { timeInterval, UNIT_DURATION } from './interval';

import type { TimeInterval, TimeUnit } from './interval';

/** 刻度候选表：与 d3 的选择一致，按“两种步长的相对误差”挑更整齐的那个 */
const TICK_TABLE: readonly (readonly [TimeUnit, number])[] = [
  ['second', 1],
  ['second', 5],
  ['second', 15],
  ['second', 30],
  ['minute', 1],
  ['minute', 5],
  ['minute', 15],
  ['minute', 30],
  ['hour', 1],
  ['hour', 3],
  ['hour', 6],
  ['hour', 12],
  ['day', 1],
  ['day', 2],
  ['week', 1],
  ['month', 1],
  ['month', 3],
  ['year', 1],
];

const DURATIONS = /* @__PURE__ */ TICK_TABLE.map(([unit, step]) => step * UNIT_DURATION[unit]);

/**
 * 按目标间隔挑一个日历间隔。
 *
 * 选中的是“粒度”而不是数量：`every(3)` 表示每三个边界取一个（每季度、每 6 小时），
 * 这样刻度永远落在自然边界上，不会出现“3 月 17 日 04:00”这种读数。
 */
export function timeTickInterval(start: number, stop: number, count = 10): TimeInterval | undefined {
  const target = Math.abs(stop - start) / Math.max(1, count);
  if (!Number.isFinite(target)) return undefined;

  let index = 0;
  while (index < DURATIONS.length && DURATIONS[index] <= target) index += 1;

  if (index === DURATIONS.length) {
    const step = Math.max(1, tickStep(start / UNIT_DURATION.year, stop / UNIT_DURATION.year, count));
    return timeInterval('year').every(step);
  }
  if (index === 0) {
    const step = Math.max(tickStep(start, stop, count), 1);
    return timeInterval('millisecond').every(step);
  }

  const previous = DURATIONS[index - 1];
  const current = DURATIONS[index];
  const picked = target / previous < current / target ? index - 1 : index;
  const [unit, step] = TICK_TABLE[picked];
  return timeInterval(unit).every(step);
}

/**
 * 时间刻度。
 *
 * 首尾都是**包含**的：d3 的 `utcTicks` 也把 stop 算进去，轴上的最后一个刻度通常就是域的右端。
 */
export function timeTicks(start: number, stop: number, count = 10): Date[] {
  const reverse = stop < start;
  const from = reverse ? stop : start;
  const to = reverse ? start : stop;
  const interval = timeTickInterval(from, to, count);
  if (!interval) return [];
  const values = interval.range(from, to + 1);
  return reverse ? values.reverse() : values;
}
