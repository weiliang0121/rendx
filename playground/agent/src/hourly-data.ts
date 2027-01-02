import { boxStats } from '@weiliang0121/rendx-chart-plugin';

import { TEMPERATURE_DAYS } from './hourly-calendar.ts';

import type { BoxSummary } from '@weiliang0121/rendx-chart-plugin';

export { HOURLY_VERSION, TEMPERATURE_DAYS } from './hourly-calendar.ts';

export interface TemperatureReading {
  date: string;
  time: string;
  value: number;
}

export interface HourBox extends BoxSummary {
  hour: number;
  iqr: number;
  lowerFence: number;
  upperFence: number;
  rows: readonly TemperatureReading[];
  unusual: readonly TemperatureReading[];
}

// 在连续波动中插入少量偏高、偏低的读数。是否离群由每次所选日期内的分布决定。
const EXCURSIONS = new Map([
  ['2026-06-02 04:15', 2.81],
  ['2026-06-04 18:45', 5.46],
  ['2026-06-06 11:20', 4.87],
  ['2026-06-08 18:15', 5.18],
  ['2026-06-11 18:55', 3.37],
  ['2026-06-13 21:30', 3.11],
]);

function peak(distance: number, width: number) {
  return Math.exp(-((distance / width) ** 2));
}

function createReadings() {
  let seed = 55;
  return TEMPERATURE_DAYS.flatMap((date, day) => {
    // 午后的温度高峰和上午波动最宽的时段每天略有偏移。
    const warmest = 14.5 + 0.5 * Math.sin(day * 1.8);
    const widest = 9.5 + 0.5 * Math.sin(day * 1.6);
    return Array.from({ length: 24 * 12 }, (_, i) => {
      const hour = i / 12;
      const time = String(Math.floor(hour)).padStart(2, '0') + ':' + String((i % 12) * 5).padStart(2, '0');
      const base = 395 + 29 * Math.cos(((hour - 16) * Math.PI) / 12) + 42 * peak(hour - warmest, 1.35);
      const spread = 14 + 37 * peak(hour - widest, 1.05);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = (seed % 11) - 5;
      const sample = base + 8 * Math.sin(day * 1.3) + spread * Math.sin((day * 288 + i) * 0.58) + noise;
      return { date, time, value: EXCURSIONS.get(date + ' ' + time) ?? Math.round(sample) / 100 };
    });
  });
}

export const TEMPERATURE_READINGS: readonly TemperatureReading[] = createReadings();

/**
 * 跨日期按当地钟点分组。日期为 YYYY-MM-DD，时刻为 HH:mm，温度以 ℃ 计，最多两位小数。
 * 接受不等间隔的样本，保留每一行，格式不合法时拒绝整批输入。空小时省略，单条样本的箱和须重合。
 */
export function hourlyBoxes(readings: readonly TemperatureReading[]): HourBox[] {
  const groups = Array.from({ length: 24 }, (): TemperatureReading[] => []);
  for (const row of readings) {
    const { date, time, value } = row;
    const day = Date.parse(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) throw new RangeError('日期须为有效的 YYYY-MM-DD。');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RangeError('时刻须为 00:00 至 23:59。');
    const units = Math.round(value * 100);
    if (!Number.isSafeInteger(units) || units / 100 !== value) throw new RangeError('温度须为最多两位小数的有限读数。');
    groups[Number(time.slice(0, 2))].push(row);
  }

  const boxes: HourBox[] = [];
  for (const [hour, rows] of groups.entries()) {
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    // 以 0.01 ℃ 为单位做 R-7 插值，四分位和 1.5 倍栅栏在二进制下可精确表示。
    const values = rows.map((row) => Math.round(row.value * 100));
    const stats = boxStats(values);
    if (!stats) continue;
    const iqr = stats.q3 - stats.q1;
    const lower = stats.q1 - 1.5 * iqr;
    const upper = stats.q3 + 1.5 * iqr;
    boxes.push({
      hour,
      count: stats.count,
      min: stats.min / 100,
      q1: stats.q1 / 100,
      q2: stats.q2 / 100,
      q3: stats.q3 / 100,
      max: stats.max / 100,
      mean: stats.mean / 100,
      iqr: iqr / 100,
      lowerFence: lower / 100,
      upperFence: upper / 100,
      outliers: stats.outliers.map((value) => value / 100),
      rows,
      unusual: rows.filter((_, i) => values[i] < lower || values[i] > upper),
    });
  }
  return boxes;
}
