export type TimeUnit = 'millisecond' | 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** 各单位的“名义长度”，只用于在刻度表里比较量级，不是日历运算 */
export const UNIT_DURATION: Record<TimeUnit, number> = {
  millisecond: 1,
  second: SECOND,
  minute: MINUTE,
  hour: HOUR,
  day: DAY,
  week: WEEK,
  // 月和年没有固定长度，比较量级时取 30 天 / 365 天，与 d3 的选择一致
  month: 30 * DAY,
  year: 365 * DAY,
};

interface UnitSpec {
  floor(time: number): number;
  offset(time: number, count: number): number;
  count(start: number, end: number): number;
  /** 用于 every(step) 的取模基准；没有自然字段的单位返回 null（改用“距 epoch 的第几个”判断） */
  field(time: number): number | null;
}

const floorMultiple = (time: number, unit: number) => Math.floor(time / unit) * unit;
const utc = (time: number) => new Date(time);

const SPECS: Record<TimeUnit, UnitSpec> = {
  millisecond: {
    floor: (time) => time,
    offset: (time, count) => time + count,
    count: (start, end) => end - start,
    field: () => null,
  },
  second: {
    floor: (time) => floorMultiple(time, SECOND),
    offset: (time, count) => time + count * SECOND,
    count: (start, end) => (end - start) / SECOND,
    field: (time) => utc(time).getUTCSeconds(),
  },
  minute: {
    floor: (time) => floorMultiple(time, MINUTE),
    offset: (time, count) => time + count * MINUTE,
    count: (start, end) => (end - start) / MINUTE,
    field: (time) => utc(time).getUTCMinutes(),
  },
  hour: {
    floor: (time) => floorMultiple(time, HOUR),
    offset: (time, count) => time + count * HOUR,
    count: (start, end) => (end - start) / HOUR,
    field: (time) => utc(time).getUTCHours(),
  },
  // 日、周用固定长度推进：UTC 没有夏令时，`+n*DAY` 与日历推进等价
  day: {
    floor: (time) => floorMultiple(time, DAY),
    offset: (time, count) => time + count * DAY,
    count: (start, end) => (end - start) / DAY,
    field: () => null,
  },
  week: {
    floor: (time) => {
      const day = floorMultiple(time, DAY);
      return day - utc(day).getUTCDay() * DAY;
    },
    offset: (time, count) => time + count * WEEK,
    count: (start, end) => (end - start) / WEEK,
    field: () => null,
  },
  month: {
    floor: (time) => Date.UTC(utc(time).getUTCFullYear(), utc(time).getUTCMonth(), 1),
    offset: (time, count) => Date.UTC(utc(time).getUTCFullYear(), utc(time).getUTCMonth() + count, 1),
    count: (start, end) => {
      const a = utc(start);
      const b = utc(end);
      return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
    },
    field: (time) => utc(time).getUTCMonth(),
  },
  year: {
    floor: (time) => Date.UTC(utc(time).getUTCFullYear(), 0, 1),
    offset: (time, count) => Date.UTC(utc(time).getUTCFullYear() + count, 0, 1),
    count: (start, end) => utc(end).getUTCFullYear() - utc(start).getUTCFullYear(),
    field: (time) => utc(time).getUTCFullYear(),
  },
};

const positiveMod = (value: number, base: number) => ((value % base) + base) % base;

/**
 * 日历间隔（UTC）。
 *
 * `every(step)` 不是“把间隔乘 step”，而是“只保留落在 step 的整数倍上的边界”，
 * 例如 `month.every(3)` 得到每季度（1/4/7/10 月），`hour.every(6)` 得到 0/6/12/18 点——
 * 这和把 step 乘进长度会得到不同的日期，日历没有固定长度。
 */
export interface TimeInterval {
  readonly unit: TimeUnit;
  readonly step: number;
  floor(value: Date | number): Date;
  ceil(value: Date | number): Date;
  offset(value: Date | number, count?: number): Date;
  range(start: Date | number, stop: Date | number): Date[];
  count(start: Date | number, end: Date | number): number;
  every(step: number): TimeInterval;
}

export function timeInterval(unit: TimeUnit, step = 1): TimeInterval {
  const spec = SPECS[unit];
  const matches = (time: number) => {
    const field = spec.field(time);
    const base = field === null ? spec.count(0, time) : field;
    return positiveMod(Math.round(base), step) === 0;
  };

  const floorTime = (time: number) => {
    if (step <= 1) return spec.floor(time);
    let current = spec.floor(time);
    // 往回找最近的匹配边界；日历没有固定长度，所以只能逐个试
    while (!matches(current)) current = spec.floor(current - 1);
    return current;
  };

  const stepOnce = (time: number, direction: 1 | -1) => {
    let current = time;
    do {
      current = spec.offset(current, direction);
    } while (step > 1 && !matches(current));
    return current;
  };

  const offsetTime = (time: number, count: number) => {
    let current = time;
    const times = Math.abs(count);
    for (let i = 0; i < times; i += 1) current = stepOnce(current, count < 0 ? -1 : 1);
    return current;
  };

  // 与 d3 同构：先前移一毫秒再 floor，保证落在边界上的时间不被推到下一个间隔
  const ceilTime = (time: number) => floorTime(stepOnce(floorTime(time - 1), 1));

  return {
    unit,
    step,
    floor: (value) => new Date(floorTime(Number(value))),
    ceil: (value) => new Date(ceilTime(Number(value))),
    offset: (value, count = 1) => new Date(offsetTime(Number(value), count)),
    range(start, stop) {
      const values: Date[] = [];
      const end = Number(stop);
      let current = ceilTime(Number(start));
      let previous = -Infinity;
      while (previous < current && current < end) {
        values.push(new Date(current));
        previous = current;
        current = floorTime(stepOnce(current, 1));
      }
      return values;
    },
    count(start, end) {
      return Math.floor(spec.count(floorTime(Number(start)), floorTime(Number(end))) / step);
    },
    every(next: number) {
      const normalized = Math.floor(next);
      return !Number.isFinite(normalized) || normalized <= 1 ? timeInterval(unit) : timeInterval(unit, normalized);
    },
  };
}
