// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { applyChartTransforms, chartRequestSchema, chartSpecSchema, parseChartRequest, prepareChartDataset, safeParseChartRequest } from '../src/main';

import type { ChartTransform } from '../src/main';

const sales = prepareChartDataset([
  { month: 'Feb', region: 'A', value: 6 },
  { month: 'Jan', region: 'B', value: 3 },
  { month: 'Jan', region: 'A', value: 3 },
  { month: 'Feb', region: 'A', value: 4 },
  { month: 'Jan', region: 'B', value: null },
]);
const aggregate = { type: 'aggregate', groupBy: ['month', 'region'], sum: 'value' } as const;
const stack = { type: 'stack', groupBy: ['month'], field: 'value' } as const;

describe('行筛选、排序与截取', () => {
  it('稳定排序和分页只复用选中行，过滤和排序均不改变输入', () => {
    const transforms = [
      { type: 'filter', field: 'value', op: 'gte', value: 3 },
      { type: 'sort', field: 'value', order: 'desc' },
      { type: 'limit', count: 2, offset: 2 },
    ] satisfies ChartTransform[];
    expect(applyChartTransforms(sales, [])).toBe(sales);
    const result = applyChartTransforms(sales, transforms);
    expect(result).toEqual([sales[1], sales[2]]);
    expect(result[0]).toBe(sales[1]);
    expect(applyChartTransforms(sales, [{ type: 'limit', count: 0 }])).toEqual([]);
    expect(sales.map((row) => row.value)).toEqual([6, 3, 3, 4, null]);
  });

  it('混合标量排序的比较具有传递性，缺值双向置后', () => {
    const data = [null, '2', 10, '10', 2, true, false].map((v) => ({ v }));
    const sort = (order: 'asc' | 'desc') => applyChartTransforms(data, [{ type: 'sort', field: 'v', order }]).map((row) => row.v);
    expect(sort('asc')).toEqual([false, true, 2, 10, '10', '2', null]);
    expect(sort('desc')).toEqual(['2', '10', 10, 2, true, false, null]);
  });

  it('比较按原类型执行，空串是类别值，缺列与 null 一样处理', () => {
    const data = [{ v: 1 }, { v: '1' }, { v: 2 }, { v: '' }, { v: false }, {}, { v: null }];
    const filter = (rule: Extract<ChartTransform, { type: 'filter' }>) => applyChartTransforms(data, [rule]).map((row) => row.v);
    const base = { type: 'filter', field: 'v' } as const;
    expect(filter({ ...base, op: 'eq', value: '1' })).toEqual(['1']);
    expect(filter({ ...base, op: 'ne', value: null })).toEqual([1, '1', 2, '', false]);
    expect(filter({ ...base, op: 'lt', value: 2 })).toEqual([1]);
    expect(filter({ ...base, op: 'lte', value: 2 })).toEqual([1, 2]);
    expect(filter({ ...base, op: 'gt', value: 1 })).toEqual([2]);
    expect(filter({ ...base, op: 'in', value: ['1', '', null] })).toEqual(['1', '', undefined, null]);
    expect(filter({ ...base, op: 'notIn', value: ['1', '', null] })).toEqual([1, 2, false]);
    expect(filter({ ...base, op: 'isNull' })).toEqual([undefined, null]);
    expect(filter({ ...base, op: 'notNull' })).toEqual([1, '1', 2, '', false]);
  });
});

describe('分组聚合和堆叠', () => {
  it('聚合后只保留分组列和度量，堆叠使用当前顺序且不覆盖快照', () => {
    const rows = applyChartTransforms(sales, [aggregate, stack]);
    expect(rows).toEqual([
      { month: 'Feb', region: 'A', value: 10, value0: 0 },
      { month: 'Jan', region: 'B', value: 3, value0: 0 },
      { month: 'Jan', region: 'A', value: 6, value0: 3 },
    ]);
    expect(sales[0]).toEqual({ month: 'Feb', region: 'A', value: 6 });
    expect(applyChartTransforms([], [aggregate, stack])).toEqual([]);
    expect(applyChartTransforms([], [{ type: 'aggregate', count: true }])).toEqual([]);
  });

  it('分组键区分类型与分隔符，保留空类别，缺列与空值合并', () => {
    const data = [{ a: 'X|Y', b: 'Z' }, { a: 'X', b: 'Y|Z' }, { a: 1, b: '' }, { a: '1', b: '' }, { b: false }, { a: null, b: false }];
    expect(applyChartTransforms(data, [{ type: 'aggregate', groupBy: ['a', 'b'], count: true }])).toEqual([
      { a: 'X|Y', b: 'Z', count: 1 },
      { a: 'X', b: 'Y|Z', count: 1 },
      { a: 1, b: '', count: 1 },
      { a: '1', b: '', count: 1 },
      { a: null, b: false, count: 2 },
    ]);
  });

  it('多度量可共享输入列。数值计算跳过空串，计数与去重只跳过 null 和缺列', () => {
    const data = [null, '2', 2, 2, '', -4].map((v) => ({ v }));
    const measures = [{ op: 'sum', field: 'v' }, { op: 'mean', field: 'v', as: 'avg' }, { op: 'min', field: 'v', as: 'lo' }, { op: 'max', field: 'v', as: 'hi' }, { op: 'count' }, { op: 'count', field: 'v', as: 'filled' }, { op: 'distinct', field: 'v', as: 'unique' }] as const;
    expect(applyChartTransforms(data, [{ type: 'aggregate', measures }])).toEqual([{ v: 2, avg: 0.5, lo: -4, hi: 2, count: 6, filled: 5, unique: 4 }]);
    expect(applyChartTransforms([{ v: null }], [{ type: 'aggregate', measures }])).toEqual([{ v: null, avg: null, lo: null, hi: null, count: 1, filled: 0, unique: 0 }]);
    expect(applyChartTransforms(data, [{ type: 'aggregate', distinct: 'v' }])).toEqual([{ v: 4 }]);
    expect(applyChartTransforms(data, [{ type: 'aggregate', count: 'v', as: 'n' }])).toEqual([{ n: 5 }]);
    expect(applyChartTransforms([{ v: 1e20 }, { v: 1 }, { v: -1e20 }], [{ type: 'aggregate', sum: 'v' }])).toEqual([{ v: 1 }]);
  });

  it('多度量扩张按实际组数和输出列数计算，在分配统计状态前拒绝过大结果', () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: i }));
    const measures = Array.from({ length: 2000 }, (_, i) => ({ op: 'count' as const, as: 'n' + i }));
    expect(() => applyChartTransforms(rows, [{ type: 'aggregate', groupBy: ['id'], measures }])).toThrow('transform[0].measures must produce at most 5000000 cells');
  });

  it('稀疏行在单度量聚合时也限制补齐的分组列数', () => {
    const groupBy = Array.from({ length: 2240 }, (_, i) => 'col' + i);
    const rows = groupBy.map((key) => ({ [key]: 1 }));
    expect(() => applyChartTransforms(rows, [{ type: 'aggregate', groupBy, count: true }])).toThrow('transform[0].groupBy must produce at most 5000000 cells');
  });

  it('各组正负两侧独立累计和归一化，忽略缺值，保留零值与原始列', () => {
    const data = [3, -2, null, '1', -6, 0].map((value, i) => ({ month: i === 5 ? 'Feb' : 'Jan', value }));
    const rows = applyChartTransforms(data, [{ ...stack, normalize: true, as: ['base', 'end'] }]);
    expect(rows.map((row) => [row.base, row.end])).toEqual([
      [0, 0.75],
      [0, -0.25],
      [null, null],
      [0.75, 1],
      [-0.25, -1],
      [0, 0],
    ]);
    expect(rows.map((row) => row.value)).toEqual(data.map((row) => row.value));
  });
});

describe('分箱和派生列', () => {
  it('按指定锚点生成左闭右开区间，支持负数、小数和空值', () => {
    const rows = [-4, -3, 1, 6, null].map((v) => ({ v }));
    const binned = applyChartTransforms(rows, [{ type: 'bin', field: 'v', step: 5, anchor: 1 }]);
    expect(binned.map((row) => [row.v0, row.v1])).toEqual([
      [-4, 1],
      [-4, 1],
      [1, 6],
      [6, 11],
      [null, null],
    ]);
    expect(applyChartTransforms([{ v: 0.3 }], [{ type: 'bin', field: 'v', step: 0.1, as: ['a', 'b'] }])).toEqual([{ v: 0.3, a: 0.3, b: 0.4 }]);
    const values = [0.29, 0.59, 0.5899999999999999, -0.31];
    const result = applyChartTransforms(
      values.map((v) => ({ v })),
      [{ type: 'bin', field: 'v', step: 0.3, anchor: 0.29 }],
    );
    expect(result.map((row) => row.v0)).toEqual([0.29, 0.59, 0.29, -0.31]);
    expect(() => applyChartTransforms([{ v: 1e308 }], [{ type: 'bin', field: 'v', step: 1 }])).toThrow('transform[0].step');
  });

  it('算术只接受列引用和有限常量，空值和零除数得到 null', () => {
    const rows = [
      { a: '3', b: 4 },
      { a: 0, b: 0 },
      { a: null, b: 1 },
    ];
    const result = applyChartTransforms(rows, [
      { type: 'derive', left: 'a', op: 'add', right: 1, as: 'next' },
      { type: 'derive', left: 'next', op: 'multiply', right: 'b', as: 'product' },
      { type: 'derive', left: 'product', op: 'subtract', right: 2, as: 'net' },
      { type: 'derive', left: 'net', op: 'divide', right: 'b', as: 'rate' },
    ]);
    expect(result.map((row) => row.rate)).toEqual([3.5, null, null]);
    expect(rows[0]).toEqual({ a: '3', b: 4 });
  });
});

describe('变换的声明和错误路径', () => {
  it('声明仅挂载在 ChartRequest，预处理数据集和内联 JSON 得到相同结果', () => {
    const schema = chartRequestSchema.properties.transform;
    expect(chartSpecSchema.properties).not.toHaveProperty('transform');
    expect(Object.isFrozen(schema.items?.anyOf)).toBe(true);
    const types = schema.items?.anyOf?.map((branch) => branch.properties?.type.enum?.[0]);
    expect(types?.sort()).toEqual(['aggregate', 'bin', 'derive', 'filter', 'fold', 'limit', 'pivot', 'sort', 'stack', 'waterfall', 'window']);
    const transform = [
      { type: 'filter', field: 'region', op: 'in', value: ['A', 'B'] },
      { type: 'derive', left: 'value', op: 'multiply', right: 2, as: 'total' },
      { type: 'bin', field: 'total', step: 5 },
      { type: 'filter', field: 'total0', op: 'notNull' },
      { type: 'aggregate', groupBy: ['total0'], measures: [{ op: 'count' }, { op: 'mean', field: 'total' }] },
      { type: 'sort', field: 'count', order: 'desc' },
      { type: 'limit', count: 1 },
    ] satisfies ChartTransform[];
    const request = { data: { dataset: 'source' }, transform, channels: { x: 'total0', y: 'total' } };
    const { spec } = parseChartRequest(request, { datasets: new Map([['source', sales]]) });
    expect(spec.data).toEqual([{ total0: 5, count: 3, total: 20 / 3 }]);
    expect(spec).not.toHaveProperty('transform');
    expect(parseChartRequest(JSON.stringify({ ...request, data: sales })).spec).toEqual(spec);
  });

  it.each([
    [{ type: 'custom' }, 'type'],
    [{ type: 'filter', field: 'value', op: 'eq' }, 'value'],
    [{ type: 'filter', field: 'value', op: 'in', value: 1 }, 'value'],
    [{ type: 'filter', field: 'value', op: 'gt', value: null }, 'value'],
    [{ type: 'filter', field: 'value', op: 'notNull', value: 3 }, 'value'],
    [{ type: 'sort', field: '  ' }, 'field'],
    [{ type: 'sort', field: 'value', order: 'unknown' }, 'order'],
    [{ type: 'limit', count: -1 }, 'count'],
    [{ type: 'limit', count: 2, offset: 0.5 }, 'offset'],
    [{ ...aggregate, groupBy: ['region', 'region'] }, 'groupBy[1]'],
    [{ ...aggregate, groupBy: ['unknown'] }, 'groupBy[0]'],
    [{ ...aggregate, sum: 'missing' }, 'sum'],
    [{ ...aggregate, as: 'region' }, 'as'],
    [{ ...aggregate, mean: 'value' }, 'mean'],
    [{ ...aggregate, measures: [{ op: 'count' }] }, 'sum'],
    [{ type: 'aggregate', as: 'n', measures: [{ op: 'count' }] }, 'as'],
    [{ type: 'aggregate', count: false }, 'count'],
    [{ type: 'aggregate', measures: [{ op: 'min' }] }, 'measures[0].field'],
    [
      {
        type: 'aggregate',
        measures: [
          { op: 'sum', field: 'value' },
          { op: 'max', field: 'value' },
        ],
      },
      'measures[1].as',
    ],
    [{ ...stack, as: ['value'] }, 'as'],
    [{ ...stack, as: ['lo', 'lo'] }, 'as[1]'],
    [{ ...stack, as: ['month', 'hi'] }, 'as[0]'],
    [{ ...stack, as: ['constructor', 'hi'] }, 'as[0]'],
    [{ type: 'derive', op: 'divide', left: 'value + 1', right: 2, as: 'net' }, 'left'],
    [{ type: 'bin', field: 'value', step: 0 }, 'step'],
    [{ type: 'bin', field: 'value', step: 1, code: 'x' }, 'code'],
  ])('定位不合法的属性 %j', (step, field) => {
    const request = { data: sales, channels: { x: 'month', y: 'value' }, transform: [{ type: 'limit', count: 5 }, step] };
    expect(safeParseChartRequest(request)).toMatchObject({ success: false, error: { path: `transform[1].${field}` } });
  });

  it('拒绝访问器、冲突操作、保留名、非标量和溢出，不在空表上放宽名称规则', () => {
    const get = vi.fn(() => 'value');
    const step = Object.defineProperty({ type: 'sort' }, 'field', { enumerable: true, get });
    expect(safeParseChartRequest({ data: sales, channels: { x: 'month', y: 'value' }, transform: [step] })).toMatchObject({ success: false, error: { path: 'transform[0].field' } });
    expect(get).not.toHaveBeenCalled();
    expect(() => applyChartTransforms([], [{ ...aggregate, as: '__proto__' }])).toThrow('transform[0].as');
    expect(() => applyChartTransforms([{ value: {} }], [{ type: 'sort', field: 'value' }])).toThrow('transform[0].field');
    expect(() => applyChartTransforms([{ value: true }], [{ type: 'aggregate', sum: 'value' }])).toThrow('transform[0].sum');
    expect(() => applyChartTransforms([{ v: 1e308 }, { v: 1e308 }], [{ type: 'aggregate', sum: 'v' }])).toThrow('transform[0].sum');
    expect(() => applyChartTransforms([{ value: 1 }, { value: 0, value0: 7 }], [{ type: 'stack', field: 'value' }])).toThrow('transform[0].as[0]');
    expect(() => applyChartTransforms([{ v: null, group: [] }], [{ type: 'stack', field: 'v', groupBy: ['group'] }])).toThrow('transform[0].groupBy[0]');
    expect(() => applyChartTransforms(sales, [aggregate, { type: 'sort', field: 'removed' }])).toThrow('transform[1].field');
  });
});
