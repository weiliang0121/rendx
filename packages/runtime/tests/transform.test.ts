// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { calculateSeries, transformSeries } from '../src/main';

import type { SeriesData, SeriesTransform, TransformedSeries } from '../src/main';

const data = {
  labels: ['a', 'b', 'c', 'd'],
  series: [
    { name: 'x', values: [4, 2, 3, 2] },
    { name: 'y', values: [0.1, 0.2, -3, 4] },
  ],
} as const;

function single(labels: string[], values: number[]): SeriesData {
  return { labels, series: [{ name: 'x', values }] };
}

const groups = [
  { name: 'second', labels: ['c', 'd'] },
  { name: 'first', labels: ['b', 'a'] },
] as const;

describe('transformSeries', () => {
  it('返回可供计算的独立副本，按指定顺序选系列并保留原标签顺序', () => {
    const before = structuredClone(data);
    const copy: TransformedSeries = transformSeries(data, {});
    expect(copy).toEqual({ ...data, skipped: [] });
    copy.labels.reverse();
    copy.series[0].values.pop();
    copy.series.reverse();
    const result = transformSeries(data, { series: ['y', 'x'], labels: ['d', 'b'] });
    expect(result).toEqual({
      labels: ['b', 'd'],
      series: [
        { name: 'y', values: [0.2, 4] },
        { name: 'x', values: [2, 2] },
      ],
      skipped: [],
    });
    expect(calculateSeries(result, { operation: 'sum', series: 'x' })).toEqual({ operation: 'sum', value: 4 });
    expect(data).toStrictEqual(before);
  });

  it.each([
    ['gt', ['a']],
    ['gte', ['a', 'c']],
    ['lt', ['b', 'd']],
    ['lte', ['b', 'c', 'd']],
    ['eq', ['c']],
    ['neq', ['a', 'b', 'd']],
  ] as const)('使用 %s 筛选整行', (op, labels) => {
    const result = transformSeries(data, { filter: { series: 'x', op, value: 3 } });
    expect(result.labels).toEqual(labels);
    expect(result.series[1].values).toEqual(labels.map((label) => data.series[1].values[data.labels.indexOf(label)]));
  });

  it.each([
    ['sum', [5, 6], [1, 0.3]],
    ['mean', [2.5, 3], [0.5, 0.15]],
    ['min', [2, 2], [-3, 0.1]],
    ['max', [3, 4], [4, 0.2]],
  ] as const)('按组顺序计算 %s', (aggregate, x, y) => {
    expect(transformSeries(data, { groups, aggregate })).toEqual({
      labels: ['second', 'first'],
      series: [
        { name: 'x', values: x },
        { name: 'y', values: y },
      ],
      skipped: [],
    });
  });

  it('升降序保持并列顺序，排序后再截取', () => {
    expect(transformSeries(data, { sort: { series: 'x', order: 'asc' }, limit: 2 }).labels).toEqual(['b', 'd']);
    expect(transformSeries(data, { sort: { series: 'x', order: 'desc' }, limit: 8 }).labels).toEqual(['a', 'c', 'b', 'd']);
  });

  it.each(['sum', 'mean'] as const)('%s 结果转成 number 后相同时，按原分数排序并截取', (aggregate) => {
    const input = single(['a', 'b', 'c'], [1e15, aggregate === 'mean' ? 2e15 : 1e15, 0.01]);
    const plan = {
      groups: [
        { name: 'A', labels: ['a'] },
        { name: 'B', labels: ['b', 'c'] },
      ],
      aggregate,
      sort: { series: 'x', order: 'desc' },
    } as const;
    expect(transformSeries(input, plan)).toEqual({ ...single(['B', 'A'], [1e15, 1e15]), skipped: [] });
    expect(transformSeries(input, { ...plan, limit: 1 }).labels).toEqual(['B']);
  });

  it('按指定系列的精确同比排序，保留真正并列的月份', () => {
    const input = {
      labels: ['2024-01', '2024-02', '2024-03', '2025-01', '2025-02', '2025-03'],
      series: [
        { name: 'x', values: [1, 1, 1, 3, 2, 1] },
        { name: 'y', values: [500000000, 499999999, 1000000000, 1000000001, 999999999, 2000000002] },
      ],
    };
    // 三项转成 number 后均为 100.0000002，二月比一月和三月多 100/499999999 - 100/500000000。
    const plan = { change: 'year', sort: { series: 'y', order: 'desc' } } as const;
    const result = transformSeries(input, plan);
    expect(result.labels).toEqual(['2025-02', '2025-01', '2025-03']);
    expect(result.series[0].values).toEqual([100, 200, 0]);
    expect(transformSeries(input, { ...plan, sort: { series: 'y', order: 'asc' }, limit: 2 }).labels).toEqual(['2025-01', '2025-03']);
  });

  it('先选标签和筛选，再聚合、计算变化率、排序和截取', () => {
    const input = single(['a', 'b', 'c', 'd', 'e', 'f'], [10, 20, 0, 60, 90, 1]);
    const plan: SeriesTransform = {
      limit: 1,
      sort: { series: 'x', order: 'desc' },
      change: 'previous',
      groups: [
        { name: '2024', labels: ['e'] },
        { name: '2023', labels: ['d'] },
        { name: '2022', labels: ['b', 'a'] },
      ],
      aggregate: 'sum',
      filter: { series: 'x', op: 'gt', value: 0 },
      labels: ['a', 'b', 'c', 'd', 'e'],
    };
    const before = structuredClone({ input, plan });
    expect(transformSeries(input, plan)).toEqual({ ...single(['2023'], [100]), skipped: ['2022'] });
    expect({ input, plan }).toStrictEqual(before);
  });

  it('分组均值同比先通分，精确并列时按时间顺序截取', () => {
    const input = single(['a', 'b', 'c', 'd', 'e'], [3, 4, 5, 5, 6]);
    const plan: SeriesTransform = {
      groups: [
        { name: '2024', labels: ['a'] },
        { name: '2025', labels: ['b'] },
        { name: '2026', labels: ['c', 'd', 'e'] },
      ],
      aggregate: 'mean',
      change: 'year',
      sort: { series: 'x', order: 'asc' },
    };
    expect(transformSeries(input, plan)).toEqual({ ...single(['2025', '2026'], [100 / 3, 100 / 3]), skipped: ['2024'] });
    expect(transformSeries(input, { ...plan, limit: 1 }).labels).toEqual(['2025']);
  });

  it('分组求和保留低位差值，按未舍入的环比排序', () => {
    const input = single(['a', 'b', 'c', 'd'], [1e15, 1e15, 0.01, 1e15]);
    const result = transformSeries(input, {
      groups: [
        { name: '2024', labels: ['a'] },
        { name: '2025', labels: ['b', 'c'] },
        { name: '2026', labels: ['d'] },
      ],
      aggregate: 'sum',
      change: 'previous',
      sort: { series: 'x', order: 'asc' },
    });
    expect(result).toEqual({ ...single(['2026', '2025'], [-1e-15, 1e-15]), skipped: ['2024'] });
  });

  it('环比跨年按月查基期，缺月不跨越，按时间返回结果及缺基期标签', () => {
    const input = {
      labels: ['2024-04', '2024-03', '2024-01', '2023-12'],
      series: [
        { name: 'x', values: [-1, 2, 0.3, 0.2] },
        { name: 'y', values: [0, 2, 1, 4] },
      ],
    };
    expect(transformSeries(input, { change: 'previous' })).toEqual({
      labels: ['2024-01', '2024-04'],
      series: [
        { name: 'x', values: [50, -150] },
        { name: 'y', values: [-75, -100] },
      ],
      skipped: ['2023-12', '2024-03'],
    });
  });

  it('季度环比跨年，同比只查去年同期，年度按上一年比较', () => {
    const quarters = single(['2024-Q1', '2023-Q1', '2023-Q4'], [6, 3, 8]);
    expect(transformSeries(quarters, { change: 'previous' })).toEqual({ ...single(['2024-Q1'], [-25]), skipped: ['2023-Q1', '2023-Q4'] });
    expect(transformSeries(quarters, { change: 'year' })).toEqual({ ...single(['2024-Q1'], [100]), skipped: ['2023-Q1', '2023-Q4'] });
    expect(transformSeries(single(['2024-01', '2024-12', '2025-01'], [6, 4, 7]), { change: 'year' })).toEqual({ ...single(['2025-01'], [100 / 6]), skipped: ['2024-01', '2024-12'] });
    expect(transformSeries(single(['2024', '2022', '2023'], [1, 4, 2]), { change: 'year' })).toEqual({ ...single(['2023', '2024'], [-50, -50]), skipped: ['2022'] });
  });

  it('聚合和变化率拒绝溢出，均值支持大数与极小值', () => {
    const max = Number.MAX_VALUE;
    const tiny = Number.MIN_VALUE;
    const large = single(['a', 'b'], [max, max]);
    const group = [{ name: 'all', labels: large.labels }];
    expect(() => transformSeries(large, { groups: group, aggregate: 'sum' })).toThrow(/overflow/);
    expect(transformSeries(large, { groups: group, aggregate: 'mean' }).series[0].values).toEqual([max]);
    expect(transformSeries(single(['a', 'b', 'c'], [tiny, tiny, 0]), { groups: [{ name: 'all', labels: ['a', 'b', 'c'] }], aggregate: 'mean' }).series[0].values).toEqual([tiny]);
    expect(() => transformSeries(single(['2023', '2024'], [tiny, max]), { change: 'year' })).toThrow(/overflow/);
  });

  it('拒绝无效日期、混用周期、缺少全部基期、零基数和负基数', () => {
    for (const label of ['2024-1', '2024-00', '2024-13', '2024-Q0', '2024-Q5', '2024-01-01', '2024-Q1', '2024', '2024-02 ']) {
      expect(() => transformSeries(single(['2024-01', '2024-02', label], [1, 2, 3]), { change: 'previous' })).toThrow();
    }
    for (const base of [0, -1]) expect(() => transformSeries(single(['2023', '2024'], [base, 1]), { change: 'year' })).toThrow(/positive base/);
    expect(() => transformSeries(single(['2023', '2025'], [1, 2]), { change: 'year' })).toThrow(/Empty/);
  });

  it('拒绝遗漏、重叠、空组和分组参数冲突', () => {
    const invalid = [[], [groups[0]], [groups[0], { ...groups[1], labels: ['a', 'b', 'd'] }], [...groups, { name: 'extra', labels: [] }], [...groups, { name: 'extra', labels: ['unknown'] }], [groups[0], { ...groups[1], name: ' ' }], [groups[0], { ...groups[1], name: 'second' }], [groups[0], { ...groups[1], extra: true }], [null], new Array(1)];
    for (const value of invalid) expect(() => transformSeries(data, { groups: value as SeriesTransform['groups'], aggregate: 'sum' })).toThrow();
    expect(() => transformSeries(data, { groups, aggregate: 'sum', labels: ['a', 'c', 'd'] })).toThrow(/group label/);
    expect(() => transformSeries(data, { groups })).toThrow();
    expect(() => transformSeries(data, { aggregate: 'mean' })).toThrow();
  });

  it('拒绝无效输入、空结果、未知字段、错误引用和无效选项', () => {
    for (const input of [null, {}, { ...data, series: [] }, single(['a', 'a'], [1, 2]), single(['a'], [1, 2]), { ...data, series: [...data.series, { name: 'z', values: [1, 2, 3, NaN] }] }]) {
      expect(() => transformSeries(input as SeriesData, { series: ['x'] })).toThrow();
    }
    const filter = { series: 'y', op: 'gt', value: 0 };
    const sort = { series: 'y', order: 'asc' };
    const invalid = [null, [], new Date(), { typo: 1 }, { series: [] }, { series: ['x', 'x'] }, { series: ['z'] }, { series: 'x' }, { labels: [] }, { labels: ['a', 'a'] }, { labels: ['z'] }, { labels: null }, { filter: null }, { filter: { ...filter, value: 10 } }, { filter: { ...filter, value: Infinity } }, { filter: { ...filter, op: '>' } }, { filter: { ...filter, extra: 1 } }, { series: ['x'], filter }, { groups, aggregate: 'count' }, { change: 'month' }, { sort: {} }, { sort: { ...sort, order: 'descending' } }, { sort: { ...sort, extra: true } }, { series: ['x'], sort }, ...[0, -1, 0.5, NaN, Infinity, '1', null].map((limit) => ({ limit }))];
    for (const plan of invalid) expect(() => transformSeries(data, plan as SeriesTransform)).toThrow();
  });
});
