// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { calculateSeries } from '../src/main';

import type { SeriesData, SeriesQuery } from '../src/main';

const data = {
  labels: ['a', 'b', 'c', 'd'],
  series: [
    { name: 'x', values: [0, 0.3, 0.1, 0.3] },
    { name: 'y', values: [0.01, 0.2, 0.2, 0.31] },
  ],
} as const;
const sum = { operation: 'sum', series: 'x' } as const;

function pair(x: number, y: number): SeriesData {
  return { labels: ['a', 'b'], series: [{ name: 'x', values: [x, y] }] };
}

describe('calculateSeries', () => {
  it('按十进制求和，差值按 to 减 from 保留正负号', () => {
    expect(calculateSeries(pair(0.1, 0.2), sum)).toEqual({ operation: 'sum', value: 0.3 });
    expect(calculateSeries(pair(0.3, 0.2), { operation: 'difference', series: 'x', from: 'a', to: 'b' })).toEqual({ operation: 'difference', value: -0.1 });
    expect(calculateSeries(pair(-2e-7, 3e-7), sum)).toEqual({ operation: 'sum', value: 1e-7 });
    expect(calculateSeries(pair(Number.MIN_VALUE, 0), sum)).toEqual({ operation: 'sum', value: Number.MIN_VALUE });
  });

  it('同标签取绝对差，按原顺序保留全部并列最大项', () => {
    const query = { operation: 'maxGap', series: 'x', other: 'y' } as const;
    expect(calculateSeries(data, query)).toEqual({ operation: 'maxGap', labels: ['b', 'c'], value: 0.1 });
    expect(calculateSeries(data, { ...query, other: 'x' })).toEqual({ operation: 'maxGap', labels: data.labels, value: 0 });
    const unequal = {
      labels: ['a', 'b'],
      series: [
        { name: 'x', values: [0.1, 0.10000000000000002] },
        { name: 'y', values: [0, 0] },
      ],
    };
    expect(calculateSeries(unequal, query)).toEqual({ operation: 'maxGap', labels: ['b'], value: 0.10000000000000002 });
  });

  it('升降序均保留并列项顺序，后续名次跳号，输入保持不变', () => {
    const before = structuredClone(data);
    expect(calculateSeries(data, { operation: 'rank', series: 'x', order: 'desc' })).toEqual({
      operation: 'rank',
      rows: [
        { label: 'b', value: 0.3, rank: 1 },
        { label: 'd', value: 0.3, rank: 1 },
        { label: 'c', value: 0.1, rank: 3 },
        { label: 'a', value: 0, rank: 4 },
      ],
    });
    expect(calculateSeries(data, { operation: 'rank', series: 'y', order: 'asc' })).toEqual({
      operation: 'rank',
      rows: [
        { label: 'a', value: 0.01, rank: 1 },
        { label: 'b', value: 0.2, rank: 2 },
        { label: 'c', value: 0.2, rank: 2 },
        { label: 'd', value: 0.31, rank: 4 },
      ],
    });
    expect(data).toStrictEqual(before);
  });

  it('占比分母只含指定系列，返回百分数，拒绝负值和全零', () => {
    const query = { operation: 'share', series: 'x', label: 'a' } as const;
    expect(calculateSeries(data, query)).toEqual({ operation: 'share', value: 0 });
    expect(calculateSeries(data, { ...query, label: 'b' })).toEqual({ operation: 'share', value: 300 / 7 });
    expect(calculateSeries(pair(0.29, 0.71), query)).toEqual({ operation: 'share', value: 29 });
    expect(calculateSeries(pair(1, 0), query)).toEqual({ operation: 'share', value: 100 });
    expect(() => calculateSeries(pair(2, -1), query)).toThrow(RangeError);
    expect(() => calculateSeries(pair(0, 0), query)).toThrow(RangeError);
  });

  it('拒绝结果溢出', () => {
    const max = Number.MAX_VALUE;
    expect(() => calculateSeries(pair(max, max), sum)).toThrow(RangeError);
    expect(() => calculateSeries(pair(max, -max), { operation: 'difference', series: 'x', from: 'a', to: 'b' })).toThrow(RangeError);
    expect(() =>
      calculateSeries(
        {
          labels: ['a'],
          series: [
            { name: 'x', values: [max] },
            { name: 'y', values: [-max] },
          ],
        },
        { operation: 'maxGap', series: 'x', other: 'y' },
      ),
    ).toThrow(RangeError);
  });

  it('拒绝缺失或重复的标签及系列名，校验每个系列的长度与数值', () => {
    const { labels, series } = pair(1, 2);
    for (const input of [null, {}, { labels, series: [] }, { labels: [], series: [{ name: 'x', values: [] }] }, { labels: ['a', 'a'], series }, { labels: ['a', ' '], series }, { labels, series: [...series, series[0]] }, { labels, series: [...series, { name: '', values: [1, 2] }] }, { labels, series: [...series, null] }, ...[undefined, [1], [1, 2, 3], new Array(2), [0, Infinity], [NaN, 0], [1, '2']].map((values) => ({ labels, series: [...series, { name: 'y', values }] }))]) {
      expect(() => calculateSeries(input as SeriesData, sum)).toThrow();
    }
  });

  it('拒绝未知操作、排序方向及无法解析的系列和标签', () => {
    for (const query of [{ operation: 'sum' }, { operation: 'average', series: 'x' }, { operation: 'sum', series: 'z' }, { operation: 'maxGap', series: 'x', other: 'z' }, { operation: 'rank', series: 'x', order: 'unknown' }, { operation: 'difference', series: 'x', from: 'a' }, { operation: 'share', series: 'x', label: 'z' }]) {
      expect(() => calculateSeries(data, query as SeriesQuery)).toThrow(RangeError);
    }
  });
});
