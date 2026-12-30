// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { applyChartTransforms, chartRequestSchema, parseChartRequest, prepareChartDataset, safeParseChartRequest } from '../src/main';

const fold = { type: 'fold', fields: ['online', 'store'], as: ['source', 'amount'] } as const;
const pivot = { type: 'pivot', groupBy: ['month'], field: 'source', value: 'amount' } as const;
const data = prepareChartDataset([
  { month: 'Mar', store: 3, online: 0 },
  { month: 'Feb', store: '1' },
]);

describe('宽表和长表', () => {
  it('Schema 约束字段名、输出列数和必填分组，动态列名由请求解析器检查', () => {
    const branches = chartRequestSchema.properties.transform.items?.anyOf;
    const name = { $ref: '#/$defs/name' };
    expect(branches?.find((rule) => rule.properties?.type.enum?.includes('fold'))).toMatchObject({
      properties: { fields: { items: name, minItems: 1 }, as: { items: name, minItems: 2, maxItems: 2 } },
      additionalProperties: false,
    });
    expect(branches?.find((rule) => rule.properties?.type.enum?.includes('pivot'))).toMatchObject({
      properties: { groupBy: { items: name }, field: name, value: name },
      required: expect.arrayContaining(['field', 'value', 'groupBy']),
      additionalProperties: false,
    });
    const request = { data: [{ month: 1, source: 'constructor', amount: 5 }], transform: [pivot], channels: { x: 'month', y: 'sales' } };
    expect(safeParseChartRequest(request)).toMatchObject({ success: false, error: { path: 'transform[0].field' } });
  });

  it('按原行与声明字段顺序展开，透视后保留原值并显式补空', () => {
    expect(applyChartTransforms(data, [fold])).toEqual([
      { month: 'Mar', source: 'online', amount: 0 },
      { month: 'Mar', source: 'store', amount: 3 },
      { month: 'Feb', source: 'online', amount: null },
      { month: 'Feb', source: 'store', amount: '1' },
    ]);
    const request = { data: { dataset: 'sales' }, transform: [fold, pivot], channels: { x: 'month', y: 'store' } };
    const { spec } = parseChartRequest(JSON.stringify(request), { datasets: new Map([['sales', data]]) });
    expect(spec.data).toEqual([data[0], { month: 'Feb', store: '1', online: null }]);
    expect(data[1]).not.toHaveProperty('online');
    expect(applyChartTransforms([], [fold, pivot])).toEqual([]);
  });

  it('按首次出现的组输出，缺格与显式空值都填 null，不合并字符串和数值组', () => {
    const long = [
      { month: '1', source: 'retail', amount: false },
      { month: 1, source: 'web', amount: 5 },
      { month: '1', source: 'phone', amount: null },
    ];
    expect(applyChartTransforms(long, [pivot])).toEqual([
      { month: '1', retail: false, web: null, phone: null },
      { month: 1, retail: null, web: 5, phone: null },
    ]);
    expect(applyChartTransforms(long, [{ ...pivot, groupBy: [] }])).toEqual([{ retail: false, phone: null, web: 5 }]);
  });

  it.each([
    [{ ...fold, fields: [] }, 'fields'],
    [{ ...fold, fields: ['online', 'online'] }, 'fields[1]'],
    [{ ...fold, fields: ['online', 'unknown'] }, 'fields[1]'],
    [{ ...fold, as: ['key'] }, 'as'],
    [{ ...fold, as: ['key', 'key'] }, 'as[1]'],
    [{ ...fold, as: ['month', 'value'] }, 'as[0]'],
    [{ ...fold, as: ['key', '__proto__'] }, 'as[1]'],
    [{ ...fold, extra: true }, 'extra'],
  ])('在具体属性上报告错误 %j', (transform, field) => {
    const request = { data, transform: [transform], channels: { x: 'month', y: 'amount' } };
    expect(safeParseChartRequest(request)).toMatchObject({ success: false, error: { path: `transform[0].${field}` } });
  });

  it.each([null, ' ', 1, 'month', 'constructor', '__proto__'])('拒绝非法列名或覆盖分组列 %j', (source) => {
    expect(() => applyChartTransforms([{ month: 1, source, amount: 0 }], [pivot])).toThrow('transform[0].field');
  });

  it('同组同列只能有一个输入值，即使第一个值为空', () => {
    const cell = { month: 'Feb', source: 'shop', amount: null };
    expect(() => applyChartTransforms([cell, cell], [pivot])).toThrow('transform[0].field');
  });

  it('在展开行、复制保留列或为稀疏矩阵补空前限制输出规模', () => {
    const fields = Array.from({ length: 2500 }, (_, i) => `field${i}`);
    const row = Object.fromEntries(fields.map((name) => [name, 1]));
    expect(() => applyChartTransforms(Array(401).fill(row), [{ ...fold, fields }])).toThrow('transform[0].fields must produce at most 1000000 rows');
    const wide = Object.fromEntries(fields.map((name) => ['other' + name, 0]));
    expect(() => applyChartTransforms([{ ...row, ...wide }], [{ ...fold, fields }])).toThrow('transform[0].fields must produce at most 5000000 cells');
    const sparse = fields.map((source, month) => ({ month, source, amount: 0 }));
    expect(() => applyChartTransforms(sparse, [pivot])).toThrow('transform[0].field must produce at most 5000000 cells');
  });
});
