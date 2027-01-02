// @vitest-environment node
import { expect, it } from 'vitest';

import { HOURLY_VERSION, TEMPERATURE_DAYS, TEMPERATURE_READINGS, hourlyBoxes } from '../../agent/src/hourly-data';

function sample(values: number[]) {
  return values.map((value, i) => ({ date: '2024-02-29', time: '07:' + String(i).padStart(2, '0'), value }));
}

it('第 1 版模拟表在连续两周内每五分钟恰好一行，跨日分组保留全部原始读数', () => {
  expect(HOURLY_VERSION).toBe('1');
  expect(TEMPERATURE_DAYS).toHaveLength(14);
  expect(TEMPERATURE_READINGS).toHaveLength(4032);
  const start = Date.UTC(2026, 5, 1);
  expect(TEMPERATURE_READINGS.every(({ date, time, value }, i) => date === TEMPERATURE_DAYS[Math.floor(i / 288)] && Date.parse(date + 'T' + time + 'Z') === start + i * 300000 && Math.round(value * 100) / 100 === value)).toBe(true);

  const boxes = hourlyBoxes(TEMPERATURE_READINGS);
  expect(boxes).toHaveLength(24);
  for (const [hour, box] of boxes.entries()) {
    expect(box).toMatchObject({ hour, count: 168 });
    expect(box.rows.every((row, i) => row === TEMPERATURE_READINGS[Math.floor(i / 12) * 288 + hour * 12 + (i % 12)])).toBe(true);
    expect(box.unusual).toEqual(box.rows.filter((row) => row.value < box.lowerFence || row.value > box.upperFence));
    expect(box.outliers).toEqual(box.unusual.map((row) => row.value).sort((a, b) => a - b));
  }
  expect(boxes[9]).toMatchObject({ q1: 3.61, q3: 4.23, iqr: 0.62 });
  expect(boxes[14].q2).toBe(4.58);
  expect(boxes.flatMap((box) => box.unusual)).toHaveLength(6);
  expect(boxes[18]).toMatchObject({ min: 3.95, q1: 4.09, q3: 4.29, max: 4.42, lowerFence: 3.79, upperFence: 4.59 });
  expect(boxes[18].unusual).toEqual([
    { date: '2026-06-04', time: '18:45', value: 5.46 },
    { date: '2026-06-08', time: '18:15', value: 5.18 },
    { date: '2026-06-11', time: '18:55', value: 3.37 },
  ]);
});

it('每次用实际传入的日期重算栅栏，不沿用全表离群清单', () => {
  const first = hourlyBoxes(TEMPERATURE_READINGS.slice(0, 288));
  const second = hourlyBoxes(TEMPERATURE_READINGS.slice(288, 576));
  expect(first.flatMap((box) => box.unusual)).toEqual([]);
  expect(second.flatMap((box) => box.unusual)).toEqual([{ date: '2026-06-02', time: '04:15', value: 2.81 }]);
  expect(second[4]).toMatchObject({ count: 12, lowerFence: 3.3975, upperFence: 4.0375 });
  expect(second[15].q2).toBe(4.7);
});

it('空组省略，单点须和箱重合，四个样本保留 R-7 插值', () => {
  expect(hourlyBoxes([])).toEqual([]);
  const rows = sample([1, 2, 3, 4]);
  const single = { date: '2024-03-01', time: '23:59', value: -0.05 };
  const input = [single, ...rows.slice().reverse()];
  const boxes = hourlyBoxes(input);
  expect(boxes).toHaveLength(2);
  expect(boxes[0]).toMatchObject({ hour: 7, count: 4, min: 1, q1: 1.75, q2: 2.5, q3: 3.25, max: 4, mean: 2.5, rows });
  expect(boxes[1]).toMatchObject({ hour: 23, count: 1, min: -0.05, q2: -0.05, max: -0.05, iqr: 0, unusual: [] });
  expect(input[1]).toBe(rows[3]);
});

it('栅栏端点仍在须内，避免小数运算把 3.71 与 3.79 都误报为离群', () => {
  const [box] = hourlyBoxes(sample([3.71, 3.74, 3.75, 3.76, 3.79]));
  expect(box).toMatchObject({ min: 3.71, max: 3.79, lowerFence: 3.71, upperFence: 3.79, iqr: 0.02, outliers: [], unusual: [] });
});

it('零四分位距下保留同值的每条离群记录，按日期和时间追溯', () => {
  const rows = sample([8, 4, 4, 4, 4, 4, 4, 4, 8, 4, 4, -1]);
  rows[0].date = '2024-03-01';
  const [box] = hourlyBoxes(rows.slice().reverse());
  expect(box).toMatchObject({ iqr: 0, min: 4, max: 4, outliers: [-1, 8, 8] });
  expect(box.unusual).toEqual([rows[8], rows[11], rows[0]]);
  expect(box.unusual[2]).toBe(rows[0]);
});

it.each([{ date: '2025-02-29' }, { date: '2026-6-1' }, { time: '24:00' }, { time: '19:60' }, { time: '8:00' }, { value: Infinity }, { value: NaN }, { value: 3.141 }])('非法观测 %o 不参与分组，整批报错', (invalid) => {
  const rows = sample([4, 4]);
  expect(() => hourlyBoxes([rows[0], { ...rows[1], ...invalid }])).toThrow(RangeError);
});
