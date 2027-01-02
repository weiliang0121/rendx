// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { calculateSeries, createSeriesDataset, readDatasetSchema } from '../src/main';

import type { BoundSeries, DatasetField, DatasetSchema, SeriesBinding, SeriesDataset } from '../src/main';

const fields = [
  { id: 'month', name: '月份', type: 'time' },
  { id: 'place', name: '城市', type: 'category' },
  { id: 'target', name: '目标', type: 'number', unit: '元' },
  { id: 'actual', name: '实收', type: 'number', unit: '元' },
  { id: 'orders', name: '订单数', type: 'number', unit: '单' },
] as const satisfies readonly DatasetField[];
const ref = { datasetId: 'budget', version: 'v2' };
const schema: DatasetSchema = { ...ref, fields };
const binding: SeriesBinding = { ...ref, label: 'month', series: ['actual', 'target'] };
const rows = [
  { month: ' 03月', place: '杭州', target: 50, actual: 21.5, orders: 3 },
  { month: '01月', place: '南京', target: 0, actual: -3.5, orders: 0 },
];
const expected: BoundSeries = {
  labels: [' 03月', '01月'],
  series: [
    { name: '实收', values: [21.5, -3.5] },
    { name: '目标', values: [50, 0] },
  ],
  unit: '元',
};

describe('readDatasetSchema', () => {
  it('只复制公开元数据，忽略宿主附加属性并逐层冻结', () => {
    const get = vi.fn();
    const input = Object.defineProperty({ ...schema, rows, fields: fields.map((field) => Object.defineProperty({ ...field, sample: 33 }, 'internal', { get })) }, 'query', { get });
    const meta = readDatasetSchema(input);
    expect(meta).toStrictEqual(schema);
    expect(meta).not.toBe(input);
    expect(meta.fields).not.toBe(input.fields);
    for (const part of [meta, meta.fields, ...meta.fields]) expect(Object.isFrozen(part)).toBe(true);
    expect(createSeriesDataset(input, rows).schema).toStrictEqual(meta);
    expect(get).not.toHaveBeenCalled();
  });

  it('拒绝空名称、重复 ID、未知类型、非法单位与不完整的列定义', () => {
    const invalid = [null, [], { ...schema, datasetId: ' ' }, { ...schema, version: 2 }, { ...schema, version: '' }, ...[[], [fields[0]], [fields[2]], [...fields, fields[1]], [...fields, undefined]].map((fields) => ({ ...ref, fields })), ...[{ id: '' }, { name: ' ' }, { type: 'expression' }, { unit: 10 }, { unit: null }, { unit: ' ' }, { type: 'category', unit: '元' }].map((bad) => ({ ...ref, fields: [...fields, { id: 'x', type: 'number', name: 'X', ...bad }] }))];
    for (const input of invalid) expect(() => readDatasetSchema(input)).toThrow(TypeError);
  });
});

describe('createSeriesDataset', () => {
  it('原样保留时间标签和行顺序，按字段 ID 与绑定顺序返回同单位系列', () => {
    const data: SeriesDataset = createSeriesDataset(schema, rows);
    const output = data.bind(binding);
    expect(output).toStrictEqual(expected);
    expect(calculateSeries(output, { operation: 'sum', series: '实收' })).toEqual({ operation: 'sum', value: 18 });
    expect(data.bind({ ...ref, label: 'place', series: ['orders'] })).toEqual({ labels: ['杭州', '南京'], series: [{ name: '订单数', values: [3, 0] }], unit: '单' });
    expect(JSON.parse(JSON.stringify(data))).toEqual({ schema });
  });

  it('创建时复制元数据和列，不冻结宿主输入，结果可独立修改', () => {
    const input = { ...schema, fields: fields.map((field): DatasetField => ({ ...field })) };
    const source = structuredClone(rows);
    const data = createSeriesDataset(input, source);
    const first = data.bind(binding);
    source[0].month = '05月';
    source[1].actual = 123;
    source.reverse();
    input.version = 'v3';
    input.fields[0] = fields[1];
    first.labels.reverse();
    first.series[1].values[0] = 99;
    first.series[0].name = '其他';
    expect(data.schema).toStrictEqual(schema);
    expect(data.bind(binding)).toStrictEqual(expected);
    expect(() => data.bind({ ...binding, version: input.version })).toThrow(RangeError);
  });

  it('数字字段无单位和空单位可以共同绑定，未选字段无需同单位', () => {
    const data = createSeriesDataset({ ...ref, fields: [fields[0], { ...fields[2], unit: '' }, { ...fields[3], unit: undefined }, fields[4]] }, rows);
    expect(data.bind(binding)).toEqual({ ...expected, unit: '' });
    expect(() => data.bind({ ...binding, series: ['orders', 'actual'] })).toThrow(RangeError);
  });

  it('只检查本次绑定的标签和系列名是否重复，不合并同名记录', () => {
    const data = createSeriesDataset(
      { ...ref, fields: [...fields, { ...fields[3], id: 'net' }] },
      rows.map((row) => ({ ...row, place: '杭州', net: 7 })),
    );
    expect(data.bind(binding)).toEqual(expected);
    for (const bad of [{ label: 'place' }, { series: ['actual', 'net'] }, { series: ['target', 'target'] }]) expect(() => data.bind({ ...binding, ...bad })).toThrow(RangeError);
  });

  it('拒绝版本或角色不符、字段缺失和任何附加查询、覆盖或渲染参数', () => {
    const data = createSeriesDataset(schema, rows);
    const invalid = [null, [], {}, { ...ref, series: ['target'] }, ...[{ datasetId: 'foreign' }, { version: 'v1' }, { label: '月份' }, { label: 'actual' }, { series: ['place'] }, { series: ['实收'] }, { series: [] }, { series: 'actual' }, { series: Array(1) }].map((bad) => ({ ...binding, ...bad })), ...['filter', 'groupBy', 'order', 'limit', 'transform', 'values', 'unit', 'mark', 'expression'].map((key) => ({ ...binding, [key]: null }))];
    for (const input of invalid) expect(() => data.bind(input)).toThrow();
  });

  it('创建时拒绝缺失列、非有限值、类型转换和空行，不把行内容带入错误信息', () => {
    const invalid = [{ month: 1 }, { place: ' ' }, { orders: null }, { orders: NaN }, { target: Infinity }, { actual: undefined }, { actual: '不应出现在错误中的业务值' }];
    for (const source of [[], Array(1), ...invalid.map((bad) => [{ ...rows[0], ...bad }])]) {
      expect(() => createSeriesDataset(schema, source)).toThrow(TypeError);
    }
    expect(() => createSeriesDataset(schema, [{ ...rows[0], actual: 'PRIVATE' }])).toThrow(/^Expected a finite number\.$/);
  });

  it('按字面量读取自有属性，忽略未声明的访问器和原型链', () => {
    const get = vi.fn();
    const source = Object.defineProperty(
      Object.fromEntries([
        ['__proto__', '甲'],
        ['a.b', 8],
      ]),
      'unused',
      { get },
    );
    const meta = {
      ...ref,
      fields: [
        { ...fields[0], id: '__proto__' },
        { ...fields[2], id: 'a.b' },
      ],
    };
    const data = createSeriesDataset(meta, [source]);
    expect(data.bind({ ...ref, label: '__proto__', series: ['a.b'] })).toEqual({ labels: ['甲'], series: [{ name: '目标', values: [8] }], unit: '元' });
    expect(() => createSeriesDataset(meta, [Object.create(source)])).toThrow(TypeError);
    expect(get).not.toHaveBeenCalled();
  });

  it('元数据、明细和绑定请求遇到访问器时均拒绝，不调用 getter', () => {
    const get = vi.fn();
    const accessor = (obj: object, key: string) => Object.defineProperty(obj, key, { get, enumerable: true });
    expect(() => readDatasetSchema(accessor({ ...schema }, 'fields'))).toThrow(TypeError);
    expect(() => readDatasetSchema({ ...ref, fields: [fields[0], accessor({ ...fields[2] }, 'unit')] })).toThrow(TypeError);
    expect(() => createSeriesDataset(schema, [accessor({ ...rows[0] }, 'target')])).toThrow(TypeError);
    const data = createSeriesDataset(schema, rows);
    expect(() => data.bind(accessor({ ...binding }, 'label'))).toThrow(TypeError);
    expect(() => data.bind({ ...binding, series: accessor(['target'], '0') })).toThrow(TypeError);
    expect(get).not.toHaveBeenCalled();
  });
});
