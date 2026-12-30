// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { chartRequestSchema, parseChartRequest, parseChartSpec, prepareChartDataset, prepareChartRequest, renderChartSVG, safeParseChartRequest, safeParseChartSpec } from '../src/main';

import type { ChartRequest } from '../src/main';

const rows = [
  { month: '一月', region: '东', sales: 3 },
  { month: '一月', region: '西', sales: 8 },
  { month: '一月', region: '东', sales: 1 },
  { month: '二月', region: '西', sales: -5 },
];
const stack = { type: 'stack', field: 'sales', groupBy: ['month'] } as const;
const request = {
  data: { dataset: 'orders' },
  transform: [{ type: 'aggregate', groupBy: ['month', 'region'], sum: 'sales' }, stack],
  channels: { x: 'month', y: 'sales', color: 'region' },
  theme: { colorDomain: ['东', '西'], palette: ['#216453', '#7389a3'] },
} satisfies ChartRequest;
const size = { width: 320, height: 240 };
const datasets = new Map([['orders', prepareChartDataset(rows)]]);

describe('绘图请求的数据准备和重新排版', () => {
  it('数据集、JSON 和内联行按同一顺序求值，静态声明不保留变换', () => {
    const result = parseChartRequest(JSON.stringify(request), { datasets, size });
    expect(result).toEqual(parseChartRequest({ ...request, data: rows }, { size }));
    const { spec } = result;
    expect(spec.data).toEqual([
      { month: '一月', region: '东', sales: 4, sales0: 0 },
      { month: '一月', region: '西', sales: 12, sales0: 4 },
      { month: '二月', region: '西', sales: -5, sales0: 0 },
    ]);
    expect(spec.channels.y0).toBe('sales0');
    expect(spec).not.toHaveProperty('transform');
    expect(parseChartSpec(JSON.stringify(spec))).toEqual(spec);
    expect(safeParseChartSpec({ ...spec, transform: [] })).toMatchObject({ success: false, error: { path: 'transform' } });
    expect(renderChartSVG(spec, size)).toContain('#216453');
    expect(renderChartSVG(spec, size)).toContain('#7389a3');
    expect(datasets.get('orders')).toEqual(rows);
    expect(Object.isFrozen(chartRequestSchema.properties.transform.items)).toBe(true);
  });

  it('自定义列、横向堆叠、显式基线与组合图不会串用通道', () => {
    const custom = { data: rows, transform: [{ ...stack, as: ['start', 'end'] }], channels: { x: 'end', y: 'month' }, mark: { type: 'bar', options: { valueAxis: 'x' } } };
    expect(parseChartRequest(custom).spec.channels.x0).toBe('start');
    expect(parseChartRequest({ ...custom, channels: { ...custom.channels, x0: 'sales' } }).spec.channels.x0).toBe('sales');
    const area = { ...request, mark: 'area' };
    expect(parseChartRequest(area, { datasets }).spec.channels.y0).toBe('sales0');
    expect(parseChartRequest({ ...request, children: [{ type: 'bar' }] }, { datasets }).spec.channels.y0).toBeUndefined();
    expect(parseChartRequest({ ...request, mark: 'line' }, { datasets }).spec.channels.y0).toBeUndefined();
  });

  it.each(['log', { type: 'log' }])('自动堆叠不能从对数轴的零点起画（%j）', (scale) => {
    const channels = { ...request.channels, y: { field: 'sales', scale, baseline: 1 } };
    expect(safeParseChartRequest({ ...request, channels, data: rows.slice(0, 2) })).toMatchObject({ success: false, error: { path: 'channels.y.scale' } });
  });

  it('丢失的列、空值和重复行键在对应步骤或最终输出中定位', () => {
    expect(safeParseChartRequest({ ...request, transform: [...request.transform, { type: 'sort', field: 'unknown' }] }, { datasets })).toMatchObject({ success: false, error: { path: 'transform[2].field' } });
    expect(safeParseChartRequest({ ...request, key: 'month' }, { datasets })).toMatchObject({ success: false, error: { path: 'data[1].month' } });
    expect(safeParseChartRequest({ ...request, transform: [{ type: 'aggregate', groupBy: ['month'], sum: 'sales' }] }, { datasets })).toMatchObject({ success: false, error: { path: 'channels.color' } });
    expect(parseChartRequest({ ...request, data: [] }).spec.data).toEqual([]);
    expect(
      safeParseChartRequest(
        {
          ...request,
          transform: [
            {
              type: 'filter',
              field: 'sales',
              op: 'gte',
              get value() {
                throw new Error('never execute');
              },
            },
          ],
        },
        { datasets },
      ),
    ).toMatchObject({ success: false, error: { path: 'transform[0].value' } });
  });

  it('窄宽切换只重新布局，输入快照和变换结果可复用，诊断不进入静态配置', () => {
    const data = Array.from({ length: 8 }, (_, i) => ({ name: `华东区域销售组${i}`, sales: i + 1 }));
    const input = { data, transform: [{ type: 'derive', op: 'multiply', left: 'sales', right: 2, as: 'total' }], channels: { x: 'name', y: 'total' }, guides: [{ type: 'axis' }] };
    const prepared = prepareChartRequest(input);
    data[0].sales = -50;
    input.channels.y = 'sales';
    const narrow = prepared.layout(size);
    const wide = prepared.layout({ width: 1280, height: 360 });
    expect(narrow.spec.channels.y).toBe('total');
    expect(wide.spec.data[0].total).toBe(2);
    expect(narrow.spec.data).toBe(wide.spec.data);
    expect(Object.isFrozen(wide.spec.data[0])).toBe(true);
    expect(narrow.diagnostics).toContainEqual(expect.objectContaining({ code: 'axis-labels-rotated', path: 'guides[0].label.rotate' }));
    expect(wide.diagnostics).toBeUndefined();
    expect(narrow.spec).not.toHaveProperty('diagnostics');
    expect(prepared.layout(size)).toEqual(narrow);
    expect(() => prepared.layout({ ...size, width: 0 })).toThrow('size.width');
  });

  it('请求快照保留数据集版本，固定尺寸不触发自动留白', () => {
    const mapped = new Map(datasets);
    const input = { ...request, plot: { x: 20, y: 10, width: 280, height: 180 } };
    const prepared = prepareChartRequest(input, { datasets: mapped });
    mapped.clear();
    expect(prepared.layout(size)).toEqual(parseChartRequest(input, { datasets, size }));
    expect(prepared.layout().spec.plot).toEqual(input.plot);
    expect(prepared.layout().diagnostics).toBeUndefined();
  });
});
