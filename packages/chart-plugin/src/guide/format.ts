import { toNumber } from '../channel/channel';
import { compactUnit, formatNumber, MAX_PRECISION } from '../format/number';
import { formatTime } from '../format/time';
import { checkTimeFormat, TIME_TICK_PATTERNS } from './time';

import type { NumberTickFormat, TickFormat } from './types';

/** 编译器与 JSON Schema 共用数值格式字段，直接传入 tick 选项时也校验精度。 */
export const NUMBER_TICK_FIELDS = {
  precision: { type: 'integer', minimum: 0, maximum: MAX_PRECISION },
  trim: { type: 'boolean' },
  thousands: { type: 'boolean' },
  group: { type: 'string' },
  decimal: { type: 'string' },
  percent: { type: 'boolean' },
  si: { type: 'boolean' },
  compact: { type: 'string', enum: ['zh', 'si'] },
  prefix: { type: 'string' },
  suffix: { type: 'string' },
} satisfies Record<Exclude<keyof NumberTickFormat, 'type'>, { type: 'integer' | 'string' | 'boolean'; minimum?: number; maximum?: number; enum?: string[] }>;

export function checkTickFormat(format: TickFormat, kind: 'time' | 'continuous' | 'ordinal', path: string) {
  if (typeof format === 'string') return checkTimeFormat(format, kind === 'time', path);
  if (!format || typeof format !== 'object' || Array.isArray(format)) throw new TypeError(`${path} must be a UTC time format or number format object`);
  if (format.type !== 'number') throw new TypeError(`${path}.type must be number`);
  for (const [key, value] of Object.entries(format)) {
    if (key === 'type') continue;
    if (!Object.prototype.hasOwnProperty.call(NUMBER_TICK_FIELDS, key)) throw new TypeError(`${path}.${key} is not a supported property`);
    if (value === undefined) continue;
    const rule = NUMBER_TICK_FIELDS[key as keyof typeof NUMBER_TICK_FIELDS];
    if (rule.type === 'integer') {
      if (!Number.isInteger(value) || value < rule.minimum || value > rule.maximum) throw new RangeError(`${path}.${key} must be an integer from ${rule.minimum} to ${rule.maximum}`);
    } else if (typeof value !== rule.type) throw new TypeError(`${path}.${key} must be a ${rule.type}`);
    else if ('enum' in rule && !rule.enum.includes(value)) throw new TypeError(`${path}.${key} must be one of ${rule.enum.join(', ')}`);
  }
  if (format.compact && format.si) throw new TypeError(`${path}.compact must not be combined with si: true`);
  if (kind !== 'continuous') throw new TypeError(`${path} requires a numeric scale`);
}

/** 同一组标签采用能区分不同刻度值的最小精度。重复值不影响选择。 */
export function distinctPrecision(values: readonly unknown[], start: number, limit: number, text: (n: number, digits: number) => string) {
  const seen = new Map<string, number>();
  for (let digits = start; digits < limit; digits++) {
    seen.clear();
    let collision = false;
    for (const value of values) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const label = text(value, digits);
      const previous = seen.get(label);
      if (previous !== undefined && previous !== value) {
        collision = true;
        break;
      }
      seen.set(label, value);
    }
    if (!collision) return digits;
  }
  return limit;
}

/** 轴传入整组可见刻度，tooltip 只有当前原始值。单位放在百分号和自定义后缀之前。 */
export function compactTickLabel(values: readonly unknown[], format: NumberTickFormat) {
  const numbers = values.map(toNumber);
  let peak = 0;
  for (const n of numbers) if (n !== undefined) peak = Math.max(peak, Math.abs(n));
  const multiplier = format.percent ? 100 : 1;
  const { factor, unit } = compactUnit(peak * multiplier, format.compact!);
  const divisor = factor / multiplier;
  const precision = format.precision ?? distinctPrecision(numbers, 2, MAX_PRECISION + 1, (n, digits) => (n / divisor).toFixed(digits));
  const suffix = unit + (format.percent ? '%' : '') + (format.suffix ?? '');
  const options = { ...format, si: false, percent: false, precision, trim: format.trim ?? format.precision === undefined, suffix };
  return (value: unknown) => {
    const n = toNumber(value);
    if (n === undefined) return String(value ?? '');
    const scaled = n / divisor;
    if (precision > MAX_PRECISION || (n !== 0 && Number(scaled.toFixed(precision)) === 0)) {
      const digits = Math.ceil(-Math.log10(Math.abs(scaled)));
      if (precision <= MAX_PRECISION && digits <= MAX_PRECISION) return formatNumber(scaled, { ...options, precision: digits });
      // 缩放使两个数无法区分或发生下溢时，直接移动原值的十进制指数。
      const [mantissa, exponent] = n.toExponential().split('e');
      const power = Number(exponent) - Math.log10(divisor);
      return (format.prefix ?? '') + mantissa.replace('.', () => format.decimal ?? '.') + (n && power ? 'e' + power : '') + suffix;
    }
    return formatNumber(scaled, options);
  };
}

/** 数值字符串与 Date 使用通道的转换规则，轴标签和悬停提示共用。 */
export function formatTick(value: unknown, format: TickFormat): string {
  const n = toNumber(value);
  if (n === undefined) return String(value ?? '');
  if (typeof format === 'string') return formatTime(n, TIME_TICK_PATTERNS[format]);
  return format.compact ? compactTickLabel([n], format)(n) : formatNumber(n, format);
}
