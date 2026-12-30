// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { applyChartTransforms, parseChartRequest, prepareChartDataset, safeParseChartRequest } from '../src/main';

const waterfall = { type: 'waterfall', field: 'amount' } as const;
const withTotal = { ...waterfall, total: 'isTotal' } as const;

describe('瀑布图累计区间', () => {
  it('按上一步的行序计算增减，跨零、零值和缺值不打断累计', () => {
    const data = [8, '-10', null, '', 0, 5].map((amount, step) => ({ step, amount })).reverse();
    const request = { data, transform: [{ type: 'sort', field: 'step' }, waterfall], channels: { x: 'step', y: 'amount' } };
    const rows = parseChartRequest(JSON.stringify(request)).spec.data;
    expect(rows.map((row) => [row.amount0, row.amount])).toEqual([
      [0, 8],
      [8, -2],
      [null, null],
      [null, null],
      [-2, -2],
      [-2, 3],
    ]);
    expect(applyChartTransforms([], [withTotal])).toEqual([]);
  });

  it('交错分组分别累计，合计行可以省略金额，已有金额不计入余额', () => {
    const data = prepareChartDataset([{ group: 'A', isTotal: true }, { group: 'B', amount: -3 }, { group: 'A', amount: 5, isTotal: false }, { group: 'B', isTotal: true }, { group: 'A', amount: 100, isTotal: true }, { group: 'A' }, { group: 'B', amount: 2, isTotal: null }, { group: 'A', amount: -6 }, { group: 'A', isTotal: true }]);
    const rows = applyChartTransforms(data, [{ ...withTotal, groupBy: ['group'], as: ['start', 'end'] }]);
    expect(rows.map((row) => [row.start, row.end])).toEqual([
      [0, 0],
      [0, -3],
      [0, 5],
      [0, -3],
      [0, 5],
      [null, null],
      [-3, -1],
      [5, -1],
      [0, -1],
    ]);
    expect(rows).toMatchObject(data);
    expect(data[0]).not.toHaveProperty('start');
  });

  it('多种量级的大数相消后仍保留小额变化，合计不丢失补偿量', () => {
    const data = [{ amount: 1e40 }, { amount: 1e20 }, { amount: 2 }, { isTotal: true }, { amount: -1e40 }, { amount: -1e20 }, { isTotal: true }];
    const rows = applyChartTransforms(data, [withTotal]);
    expect(rows.slice(-2)).toEqual([
      { amount0: 1e20, amount: 2 },
      { isTotal: true, amount0: 0, amount: 2 },
    ]);
  });

  it.each([
    [{ ...waterfall, field: 'missing' }, 'field'],
    [{ ...waterfall, total: 'missing' }, 'total'],
    [{ ...waterfall, total: 'amount' }, 'total'],
    [{ ...waterfall, total: 'step' }, 'total'],
    [{ ...waterfall, total: true }, 'total'],
    [{ ...waterfall, groupBy: ['step', 'step'] }, 'groupBy[1]'],
    [{ ...waterfall, as: ['step', 'end'] }, 'as[0]'],
    [{ ...waterfall, as: ['start', 'start'] }, 'as[1]'],
    [{ ...withTotal, as: ['start', 'isTotal'] }, 'as[1]'],
    [{ ...waterfall, as: ['start'] }, 'as'],
    [{ ...waterfall, normalize: true }, 'normalize'],
  ])('定位非法字段和属性 %j', (step, property) => {
    const request = { data: [{ step: '1', amount: 3, isTotal: false }], transform: [{ type: 'limit', count: 1 }, step], channels: { x: 'step', y: 'amount' } };
    expect(safeParseChartRequest(request)).toMatchObject({ success: false, error: { path: `transform[1].${property}` } });
  });

  it('拒绝非数值、累计溢出和非布尔合计标记', () => {
    expect(() => applyChartTransforms([{ amount: 'NaN' }], [waterfall])).toThrow('transform[0].field');
    expect(() => applyChartTransforms([{ amount: 1e308 }, { amount: 1e308 }], [waterfall])).toThrow('transform[0].field');
    expect(() => applyChartTransforms([{ amount: 1 }, { isTotal: 1 }], [withTotal])).toThrow('transform[0].total');
  });
});
