import { describe, expect, it } from 'vitest';

import { formatTime, timeInterval, timeScale, timeTickInterval, timeTicks } from '../src/main';

import fixtures from './fixtures/d3-scales.json';

const iso = (value: Date) => value.toISOString();

function expectClose(actual: number, expected: number) {
  const tolerance = 1e-9 * Math.max(1, Math.abs(actual), Math.abs(expected));
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

describe('time / 标度', () => {
  for (const [index, testCase] of fixtures.time.entries()) {
    it(`第 ${index + 1} 组：${testCase.domain[0]} → ${testCase.domain[1]}（${testCase.count} 个刻度）`, () => {
      const scale = timeScale({
        domain: [new Date(testCase.domain[0]), new Date(testCase.domain[1])],
        range: testCase.range as [number, number],
      });

      const ticks = (scale.ticks?.(testCase.count) ?? []).map((value) => value as Date);
      expect(ticks.map(iso)).toEqual(testCase.ticks);

      testCase.values.forEach((value, i) => expectClose(scale.map(new Date(value)), testCase.map[i]));
      testCase.pixels.forEach((pixel, i) => expect(iso(scale.invert(pixel) as Date)).toBe(testCase.invert[i]));
    });
  }

  it('取整到刻度间隔的自然边界', () => {
    const scale = timeScale({
      domain: [new Date('2024-01-15T07:21:00.000Z'), new Date('2024-11-20T13:45:00.000Z')],
      range: [0, 1],
    });
    const [from, to] = scale.nice?.().domain as [Date, Date];
    // 跨度约 10 个月，间隔选到“月”：端点对齐到月边界
    expect(iso(from)).toBe('2024-01-01T00:00:00.000Z');
    expect(iso(to)).toBe('2024-12-01T00:00:00.000Z');
  });

  it('反序域给出反序刻度', () => {
    const forward = timeTicks(Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 8), 7).map(iso);
    const backward = timeTicks(Date.UTC(2024, 0, 8), Date.UTC(2024, 0, 1), 7).map(iso);
    expect(backward).toEqual([...forward].reverse());
  });
});

describe('time / 间隔', () => {
  const day = timeInterval('day');
  const month = timeInterval('month');
  const hour = timeInterval('hour');

  it('floor 与 ceil 落在自然边界上，且边界值不被推后', () => {
    const afternoon = new Date('2024-03-05T13:47:31.500Z').getTime();
    expect(iso(day.floor(afternoon))).toBe('2024-03-05T00:00:00.000Z');
    expect(iso(day.ceil(afternoon))).toBe('2024-03-06T00:00:00.000Z');

    const midnight = new Date('2024-03-05T00:00:00.000Z').getTime();
    expect(iso(day.floor(midnight))).toBe('2024-03-05T00:00:00.000Z');
    expect(iso(day.ceil(midnight))).toBe('2024-03-05T00:00:00.000Z');
  });

  it('every(3) 的月份只保留季度边界（1/4/7/10 月）', () => {
    const quarterly = month.every(3);
    expect(iso(quarterly.floor(new Date('2024-02-15T00:00:00.000Z')))).toBe('2024-01-01T00:00:00.000Z');
    // range 与 d3 一致，不包含 stop：要包含终点就传 stop + 1
    const ticks = quarterly.range(new Date('2024-01-01T00:00:00.000Z'), new Date('2024-10-01T00:00:00.000Z')).map(iso);
    expect(ticks).toEqual(['2024-01-01T00:00:00.000Z', '2024-04-01T00:00:00.000Z', '2024-07-01T00:00:00.000Z']);
  });

  it('every(6) 的小时只保留 0/6/12/18 点', () => {
    const ticks = hour.every(6).range(new Date('2024-03-05T00:00:00.000Z'), new Date('2024-03-06T00:00:00.000Z')).map(iso);
    expect(ticks).toEqual(['2024-03-05T00:00:00.000Z', '2024-03-05T06:00:00.000Z', '2024-03-05T12:00:00.000Z', '2024-03-05T18:00:00.000Z']);
  });

  it('周从 UTC 周日开始', () => {
    // 2024-03-06 是周三
    expect(iso(timeInterval('week').floor(new Date('2024-03-06T12:00:00.000Z')))).toBe('2024-03-03T00:00:00.000Z');
  });

  it('count 数出两个边界之间的步数', () => {
    expect(month.count(new Date('2024-01-01T00:00:00.000Z'), new Date('2024-07-01T00:00:00.000Z'))).toBe(6);
    expect(day.count(new Date('2024-01-01T00:00:00.000Z'), new Date('2024-01-08T00:00:00.000Z'))).toBe(7);
  });

  it('间隔选择与刻度一致：半天用小时粒度，半年用月粒度', () => {
    const halfDay = timeTickInterval(Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 1, 12), 5);
    expect(halfDay?.unit).toBe('hour');
    const halfYear = timeTickInterval(Date.UTC(2024, 0, 1), Date.UTC(2024, 6, 1), 6);
    expect(halfYear?.unit).toBe('month');
  });
});

describe('time / 格式化', () => {
  for (const testCase of fixtures.timeFormat) {
    it(`UTC 模式 ${testCase.pattern}`, () => {
      expect(formatTime(new Date('2024-03-05T07:08:09.123Z'), testCase.pattern)).toBe(testCase.value);
    });
  }

  it('未知占位符原样保留，不静默变成空串', () => {
    expect(formatTime(new Date('2024-03-05T07:08:09.123Z'), '%Y %Q')).toBe('2024 %Q');
    expect(formatTime(new Date('2024-03-05T07:08:09.123Z'), '100%%')).toBe('100%');
  });

  it('接受时间戳，非法日期原样返回', () => {
    expect(formatTime(Date.UTC(2024, 2, 5), '%d')).toBe('05');
    expect(formatTime(Number.NaN, '%d')).toBe('NaN');
  });
});
