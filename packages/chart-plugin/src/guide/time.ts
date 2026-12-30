import { formatTime } from '../format/time';
import { UNIT_DURATION } from '../time/interval';

import type { Scale } from '../types';

/** JSON 枚举、类型与渲染共用同一份 UTC 格式表。 */
export const TIME_TICK_PATTERNS = {
  'YYYY-MM-DD': '%Y-%m-%d',
  'YYYY-MM-DD HH:mm': '%Y-%m-%d %H:%M',
  'HH:mm': '%H:%M',
  'HH:mm:ss': '%H:%M:%S',
  'HH:mm:ss.SSS': '%H:%M:%S.%L',
};

export type TimeTickFormat = keyof typeof TIME_TICK_PATTERNS;

export function checkTimeFormat(format: TimeTickFormat, isTime: boolean, path: string) {
  if (!Object.prototype.hasOwnProperty.call(TIME_TICK_PATTERNS, format)) throw new TypeError(`${path} must be a supported UTC time format`);
  if (!isTime) throw new TypeError(`${path} requires a time scale`);
}

/** 用域和实际刻度间距判断粒度，跨 UTC 日界时保留日期。 */
function defaultPattern(domain: readonly unknown[], values: readonly unknown[]) {
  const start = Number(domain[0]);
  const end = Number(domain[domain.length - 1]);
  let step = Math.abs(end - start);
  let seconds = false;
  let milliseconds = false;
  let previous = NaN;
  for (const value of values) {
    const time = Number(value);
    const gap = Math.abs(time - previous);
    if (gap > 0) step = Math.min(step, gap);
    if (time % UNIT_DURATION.minute) seconds = true;
    if (time % UNIT_DURATION.second) milliseconds = true;
    previous = time;
  }
  if (step >= UNIT_DURATION.day) return TIME_TICK_PATTERNS['YYYY-MM-DD'];
  const date = Math.floor(start / UNIT_DURATION.day) === Math.floor(end / UNIT_DURATION.day) ? '' : '%Y-%m-%d ';
  const clock = milliseconds ? 'HH:mm:ss.SSS' : seconds ? 'HH:mm:ss' : 'HH:mm';
  return date + TIME_TICK_PATTERNS[clock];
}

export function timeTickLabel(scale: Scale, values: readonly unknown[], format?: TimeTickFormat) {
  if (format !== undefined) checkTimeFormat(format, scale.kind === 'time', 'tick.format');
  const pattern = format === undefined ? defaultPattern(scale.domain, values) : TIME_TICK_PATTERNS[format];
  return (value: unknown) => formatTime(Number(value), pattern);
}
