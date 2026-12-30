// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { applyChartTransforms, chartRequestSchema, parseChartRequest, prepareChartDataset, safeParseChartRequest } from '../src/main';

const base = { type: 'window', field: 'sales', as: 'result' } as const;
const average = { ...base, op: 'movingAverage', window: 2 } as const;
const rate = { ...base, op: 'changeRate' } as const;
const total = { ...base, op: 'cumulativeSum' } as const;

describe('按组计算行窗口', () => {
  it('Schema 声明三个操作与正整数参数，解析时先排序再计算窗口', () => {
    const schema = chartRequestSchema.properties.transform.items?.anyOf?.find((rule) => rule.properties?.type.enum?.includes('window'));
    const count = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
    expect(schema).toMatchObject({
      properties: { op: { enum: expect.arrayContaining(['movingAverage', 'cumulativeSum', 'changeRate']) }, window: count, lag: count },
      required: expect.arrayContaining(['field', 'op', 'as']),
      additionalProperties: false,
    });
    const data = [
      { month: 3, sales: 7 },
      { month: 1, sales: 2 },
      { month: 2, sales: 4 },
    ];
    const request = { data, transform: [{ type: 'sort', field: 'month' }, average], channels: { x: 'month', y: 'result' } };
    expect(parseChartRequest(request).spec.data.map((row) => row.result)).toEqual([2, 3, 5.5]);
  });

  it('交错分组各自累计和移动平均，缺值占位，结果仍按输入顺序排列', () => {
    const data = prepareChartDataset([{ group: 'A', sales: '' }, { group: 'B', sales: 4 }, { group: 'A', sales: '3' }, { group: 'B', sales: 0 }, { group: 'A', sales: 9 }, { group: 'A' }, { group: 'A', sales: null }]);
    const groupBy = ['group'];
    const result = applyChartTransforms(data, [
      { ...total, groupBy },
      { ...average, groupBy, as: 'avg' },
    ]);
    expect(result.map((row) => [row.group, row.result, row.avg])).toEqual([
      ['A', null, null],
      ['B', 4, 4],
      ['A', 3, 3],
      ['B', 4, 2],
      ['A', 12, 6],
      ['A', 12, 9],
      ['A', 12, null],
    ]);
    expect(data[0]).not.toHaveProperty('result');
    expect(applyChartTransforms([], [average])).toEqual([]);
  });

  it('环比按组内前一行计算，零基数、任一端缺失或前序不足时为空', () => {
    const data = [4, 6, 0, 9, null, 5, -2, -3].map((sales) => ({ sales }));
    expect(applyChartTransforms(data, [rate]).map((row) => row.result)).toEqual([null, 0.5, -1, null, null, null, -1.4, 0.5]);
  });

  it('同比按组内固定行数回看，不推断日期或跨越缺值', () => {
    const data = Array.from({ length: 26 }, (_, i) => ({ group: i % 2, sales: i + 1 }));
    const rows = applyChartTransforms(data, [{ ...rate, groupBy: ['group'], lag: 12 }]);
    expect(rows.slice(0, 24).every((row) => row.result === null)).toBe(true);
    expect(rows.slice(24).map((row) => row.result)).toEqual([24, 12]);
    const sparse = [4, null, 8, 12].map((sales) => ({ sales }));
    expect(applyChartTransforms(sparse, [{ ...rate, lag: 2 }]).map((row) => row.result)).toEqual([null, null, 1, null]);
  });

  it('极大窗口只保留已有记录，移除大数后仍保留小数值', () => {
    const data = [1e20, 1, 3].map((sales) => ({ sales }));
    expect(applyChartTransforms(data, [average])[2].result).toBe(2);
    expect(applyChartTransforms(data, [{ ...rate, lag: Number.MAX_SAFE_INTEGER }])[2].result).toBeNull();
    expect(applyChartTransforms(data, [{ ...average, window: Number.MAX_SAFE_INTEGER }])[2].result).toBe(1e20 / 3);
  });

  it('不同量级的数依次离窗时不丢失剩余值，交错分组和空值不影响结果', () => {
    const sales = [1e40, 1e20, 3, 4, 5, 6];
    const rows = sales.flatMap((value, i) => [
      { group: 'A', sales: value },
      { group: 'B', sales: i === 0 ? null : -sales[i - 1] },
    ]);
    const result = applyChartTransforms(rows, [{ ...average, groupBy: ['group'] }]);
    expect(result.slice(6).map((row) => row.result)).toEqual([3.5, -5e19, 4.5, -3.5, 5.5, -4.5]);
  });

  it('相同负值的变化率为 0，异号大数的差溢出时仍能得到有限比率', () => {
    const data = [-1e308, -1e308, 1e308].map((sales) => ({ sales }));
    expect(applyChartTransforms(data, [rate]).map((row) => row.result)).toEqual([null, 0, -2]);
  });

  it.each([
    [{ ...base, op: 'movingAverage' }, 'window'],
    [{ ...average, window: 0 }, 'window'],
    [{ ...average, lag: 2 }, 'lag'],
    [{ ...rate, lag: 0.5 }, 'lag'],
    [{ ...total, window: 1 }, 'window'],
    [{ ...total, field: 'other' }, 'field'],
    [{ ...total, as: 'sales' }, 'as'],
    [{ ...total, groupBy: ['other'] }, 'groupBy[0]'],
    [{ ...total, op: 'unknown' }, 'op'],
  ])('按步骤和属性报告非法窗口 %j', (transform, field) => {
    const request = { data: [{ sales: 1 }], transform: [{ type: 'sort', field: 'sales' }, transform], channels: { x: 'sales', y: 'result' } };
    expect(safeParseChartRequest(request)).toMatchObject({ success: false, error: { path: `transform[1].${field}` } });
  });

  it('拒绝非数值与溢出结果', () => {
    expect(() => applyChartTransforms([{ sales: false }], [average])).toThrow('transform[0].field');
    expect(() => applyChartTransforms([{ sales: 1e308 }, { sales: 1e308 }], [total])).toThrow('transform[0].op');
  });
});
