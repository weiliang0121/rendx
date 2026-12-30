import { toNumber } from '../channel/channel';
import { formatNumber, MAX_PRECISION } from '../format/number';
import { formatTime } from '../format/time';
import { checkTimeFormat, TIME_TICK_PATTERNS } from './time';

import type { NumberFormatOptions } from '../format/number';
import type { TickFormat } from './types';

/** 编译器与 JSON Schema 共用数值格式字段，直接传入 tick 选项时也校验精度。 */
export const NUMBER_TICK_FIELDS = {
  precision: { type: 'integer', minimum: 0, maximum: MAX_PRECISION },
  trim: { type: 'boolean' },
  thousands: { type: 'boolean' },
  group: { type: 'string' },
  decimal: { type: 'string' },
  percent: { type: 'boolean' },
  si: { type: 'boolean' },
  prefix: { type: 'string' },
  suffix: { type: 'string' },
} as const satisfies Record<keyof NumberFormatOptions, { type: string; minimum?: number; maximum?: number }>;

export function checkTickFormat(format: TickFormat, kind: 'time' | 'continuous' | 'ordinal', path: string) {
  if (typeof format === 'string') return checkTimeFormat(format, kind === 'time', path);
  if (!format || typeof format !== 'object' || Array.isArray(format)) throw new TypeError(`${path} must be a UTC time format or number format object`);
  if (format.type !== 'number') throw new TypeError(`${path}.type must be number`);
  for (const [key, value] of Object.entries(format)) {
    if (key === 'type') continue;
    if (!Object.prototype.hasOwnProperty.call(NUMBER_TICK_FIELDS, key)) throw new TypeError(`${path}.${key} is not a supported property`);
    if (value === undefined) continue;
    const rule = NUMBER_TICK_FIELDS[key as keyof NumberFormatOptions];
    if (rule.type === 'integer') {
      if (!Number.isInteger(value) || value < rule.minimum || value > rule.maximum) throw new RangeError(`${path}.${key} must be an integer from ${rule.minimum} to ${rule.maximum}`);
    } else if (typeof value !== rule.type) throw new TypeError(`${path}.${key} must be a ${rule.type}`);
  }
  if (kind !== 'continuous') throw new TypeError(`${path} requires a numeric scale`);
}

/** 数值字符串与 Date 使用通道的转换规则，轴标签和悬停提示共用。 */
export function formatTick(value: unknown, format: TickFormat): string {
  const n = toNumber(value);
  if (n === undefined) return String(value ?? '');
  return typeof format === 'string' ? formatTime(n, TIME_TICK_PATTERNS[format]) : formatNumber(n, format);
}
