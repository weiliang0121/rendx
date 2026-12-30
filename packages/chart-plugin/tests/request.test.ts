// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { chartRequestSchema, chartSpecSchema, parseChartRequest, parseChartSpec, prepareChartDataset, renderChartSVG, safeParseChartRequest, safeParseChartSpec } from '../src/main';

import type { ChartRequest, ChartRequestOptions } from '../src/main';

const rows = [
  { month: '一月', sales: 1200, rate: 0.16, extra: { ids: [1, 2] } },
  { month: '二月', sales: 1800, rate: 0.24, extra: { ids: [3] } },
];
const request = { data: { dataset: 'monthly' }, key: 'month', channels: { x: 'month', y: 'sales' } } satisfies ChartRequest;
const datasets = new Map([['monthly', rows]]);
const size = { width: 480, height: 260 };

function expectPath(input: unknown, path: string, options: ChartRequestOptions = { datasets }) {
  expect(safeParseChartRequest(input, options)).toMatchObject({ success: false, error: { path, message: expect.stringContaining(path) } });
}

describe('宿主绘图请求', () => {
  it('工具约束可序列化，原 ChartSpec 仍要求显式 plot 和内联数据', () => {
    const schema = JSON.parse(JSON.stringify(chartRequestSchema));
    expect(schema.required).toEqual(['data', 'channels']);
    expect(schema.properties.data.anyOf[1].properties.dataset.$ref).toBe('#/$defs/name');
    expect(schema.$defs.name.type).toBe('string');
    expect(Object.isFrozen(chartRequestSchema.properties.data.anyOf[1])).toBe(true);
    expect(chartSpecSchema.required).toContain('plot');
    expect(safeParseChartSpec({ ...request, plot: size })).toMatchObject({ success: false, error: { path: 'data' } });
    expect(safeParseChartSpec({ ...request, data: rows })).toMatchObject({ success: false, error: { path: 'plot' } });
  });

  it('内联数据与引用使用相同的解析规则，默认画布与 App 一致', () => {
    const inline = { ...request, data: rows };
    const result = parseChartRequest(inline);
    expect(result.size).toEqual({ width: 800, height: 600 });
    expect(result.spec.plot).toEqual({ x: 0, y: 0, ...result.size });
    expect(result.spec.data).not.toBe(rows);
    expect(result.spec.data[0].extra).not.toBe(rows[0].extra);
    expect(safeParseChartRequest(JSON.stringify({ ...request, plot: 'auto' }), { datasets })).toEqual({ success: true, data: result });
    expect(parseChartSpec(result.spec)).toEqual(result.spec);
    expect(parseChartRequest({ ...inline, data: [] }).spec.data).toEqual([]);
  });

  it('显式绘图区复用静态导出的缺省轴带，有宿主尺寸时保留给定坐标', () => {
    const spec = {
      ...request,
      data: rows,
      clip: false,
      plot: { width: 300, height: 160 },
      guides: [
        { type: 'axis', axis: 'y' },
        { type: 'axis', axis: 'x' },
      ],
    } satisfies ChartRequest;
    const result = parseChartRequest({ ...spec, data: request.data }, { datasets });
    expect(result.spec.plot).toMatchObject({ x: 48, y: 10, ...spec.plot });
    expect(renderChartSVG(result.spec, result.size)).toBe(renderChartSVG(spec));
    const explicit = { ...spec, plot: { ...spec.plot, x: 0, y: 30 } };
    const withSize = parseChartRequest(explicit, { size });
    expect(withSize).toEqual({ spec: explicit, size });
    expect(withSize.size).not.toBe(size);
    expect(renderChartSVG(withSize.spec, withSize.size)).toContain('viewBox="0 0 480 260"');
  });

  it('普通数据集按请求取快照，替换或删除映射只影响下一次解析', () => {
    const local = structuredClone(rows);
    const registry = new Map([['monthly', local]]);
    const read = () => parseChartRequest(request, { datasets: registry }).spec.data;
    const first = read();
    local[0].extra.ids.push(9);
    expect(first).toEqual(rows);
    expect(read()).toEqual(local);
    registry.set('monthly', []);
    expect(read()).toEqual([]);
    registry.delete('monthly');
    expectPath(request, 'data.dataset', { datasets: registry });
  });

  it('预处理后多张图复用同一个不可变副本，仍逐图检查字段和行键', () => {
    const source = structuredClone(rows);
    const snapshot = prepareChartDataset(source);
    const options = { datasets: new Map([['monthly', snapshot]]) };
    source[0].sales = 0;
    expect(snapshot).toEqual(rows);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot[0])).toBe(true);
    expect(Object.isFrozen((snapshot[0].extra as { ids: number[] }).ids)).toBe(true);
    const first = parseChartRequest(request, options);
    const second = parseChartRequest({ ...request, channels: { ...request.channels, y: 'rate' } }, options);
    expect(first.spec.data).toBe(snapshot);
    expect(second.spec.data).toBe(snapshot);
    expect(second.spec.channels).not.toBe(first.spec.channels);
    expectPath({ ...request, channels: { x: 'month', y: 'typo' } }, 'channels.y', options);
    expectPath(request, 'data[1].month', { datasets: new Map([['monthly', prepareChartDataset([rows[0], rows[0]])]]) });
  });

  it('拒绝隐藏行为和非 JSON 行，不调用访问器，也不信任外部冻结的数组', () => {
    const getter = vi.fn(() => 5);
    const invalid = Object.freeze([Object.freeze(Object.defineProperty({ month: '三月' }, 'sales', { enumerable: true, get: getter }))]);
    expect(() => prepareChartDataset(invalid)).toThrow('data[0].sales');
    expectPath(request, 'data[0].sales', { datasets: new Map([['monthly', invalid]]) });
    expectPath({ ...request, data: Object.defineProperty({}, 'dataset', { enumerable: true, get: getter }) }, 'data.dataset');
    expect(getter).not.toHaveBeenCalled();
    expectPath(request, 'data[0]', { datasets: new Map([['monthly', [null] as unknown as object[]]]) });
    expectPath(request, 'data[0].sales', { datasets: new Map([['monthly', [{ sales: NaN }]]]) });
  });

  it('按完整数据集校验提示的面板引用，允许空分面和窗口外的面板', () => {
    const tooltip = { width: 100, lineHeight: 16, hit: { panel: '二月' } };
    const facet = { field: 'month', columns: 2 };
    const input = { ...request, tooltip };
    expectPath(input, 'tooltip.hit.panel');
    expectPath({ ...input, facet: { ...facet, field: 'sales' } }, 'tooltip.hit.panel');
    expect(safeParseChartSpec({ ...input, data: rows, plot: size, facet: { ...facet, field: 'sales' } })).toMatchObject({ success: false, error: { path: 'tooltip.hit.panel' } });
    expect(parseChartRequest({ ...input, facet, data: [] }).spec.tooltip).toEqual(tooltip);
    const filtered = { ...input, facet, channels: { x: { field: 'month', scale: { type: 'band', domain: ['一月'] } }, y: 'sales' }, window: {} };
    expect(parseChartRequest(filtered, { datasets }).spec.tooltip).toEqual(tooltip);
    const emptyId = { ...tooltip, hit: { panel: '' } };
    expect(parseChartSpec({ ...input, facet, plot: size, data: [{ ...rows[0], month: '' }], tooltip: emptyId }).tooltip).toEqual(emptyId);
  });

  it('拒绝错误的引用、数据来源与布局，报告具体输入路径', () => {
    expectPath('{', '$');
    expectPath(request, 'data.dataset', {});
    for (const dataset of ['missing', '  ', 'constructor', 42]) expectPath({ ...request, data: { dataset } }, 'data.dataset');
    expectPath({ ...request, data: {} }, 'data.dataset');
    expectPath({ ...request, data: { dataset: 'monthly', url: 'unused' } }, 'data.url');
    expectPath({ ...request, datasets: {} }, 'datasets');
    expectPath({ ...request, plot: 'responsive' }, 'plot');
    expectPath({ ...request, plot: { width: 20 } }, 'plot.height');
    expectPath({ ...request, plot: size, mark: 'bar', children: [{ type: 'line' }] }, 'children');
    expectPath({ ...request, channels: { x: 'month', y: { field: 'missing' } } }, 'channels.y.field');
    expectPath(request, 'size.width', { datasets, size: { ...size, width: Infinity } });
    expectPath({ ...request, plot: size }, 'size.height', { datasets, size: { ...size, height: 0 } });
  });
});
