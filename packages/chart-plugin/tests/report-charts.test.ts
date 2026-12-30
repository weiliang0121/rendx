// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { chartRequestSchema, defaultSeries, parseChartRequest, parseChartSpec, prepareChartRequest, renderChartSVG, safeParseChartRequest } from '../src/main';

const data = [
  { day: '一', sales: 0, region: '北' },
  { day: '二', sales: 12, region: '南' },
];
const grouped = { type: 'bar', options: { grouped: true } };
const bar = { x: 'day', y: 'sales', color: 'region' };
const matrix = { x: 'day', y: 'region', value: 'sales' };

describe('报表图形的声明式入口', () => {
  it('JSON Schema 与实际使用的规则一起冻结，分组色域支持子层覆盖', () => {
    expect(Object.isFrozen(chartRequestSchema.$defs.heatmapOptions)).toBe(true);
    expect(chartRequestSchema.$defs.barOptions.properties?.grouped.type).toBe('boolean');
    const channels = { color: { field: 'region', scale: { type: 'band', domain: ['南', '北'], paddingInner: 0 } } };
    const request = { data, channels: { x: 'day', y: 'sales' }, children: [{ ...grouped, channels }], theme: { palette: ['#ff3300', '#116677'], colorDomain: ['南', '北'] } };
    const prepared = prepareChartRequest(JSON.stringify(request));
    for (const width of [320, 720]) {
      const { spec } = prepared.layout({ width, height: 200 });
      expect(parseChartSpec(JSON.stringify(spec))).toEqual(spec);
      expect(renderChartSVG(spec)).toContain('fill="#ff3300"');
    }
  });

  it('热力图默认将高对比色留给高值，显式色表按低到高使用，图形色表优先', () => {
    const request = { data, channels: matrix, mark: 'heatmap' };
    const palette = ['#aa3300', '#55ff00'];
    const fills = (options: object) => {
      const svg = renderChartSVG(parseChartRequest({ ...request, ...options }).spec);
      return [...svg.matchAll(/<rect [^>]*clip-path=[^>]*fill="([^"]+)"/g)].map((match) => match[1]);
    };
    for (const base of ['light', 'dark'] as const) {
      const series = defaultSeries(base);
      expect(fills({ theme: base })).toEqual([series[series.length - 1], series[0]]);
    }
    expect(fills({ theme: { palette } })).toEqual(palette);
    expect(fills({ theme: { palette }, mark: { type: 'heatmap', options: { palette: ['red', 'blue'] } } })).toEqual(['red', 'blue']);
  });

  it.each([
    [grouped, { x: 'day', y: 'sales' }, 'channels.color'],
    [grouped, { ...bar, color: { field: 'region', scale: 'point' } }, 'channels.color.scale'],
    [grouped, { ...bar, color: { field: 'region', scale: { type: 'band', range: [0, 10] } } }, 'channels.color.scale.range'],
    ['heatmap', { x: 'day', y: 'region' }, 'channels.value'],
    ['heatmap', { ...matrix, x: { field: 'day', scale: 'linear' } }, 'channels.x.scale'],
    ['heatmap', { ...matrix, y: { field: 'region', scale: 'point' } }, 'channels.y.scale'],
    ['heatmap', { ...matrix, value: { field: 'sales', scale: 'time' } }, 'channels.value.scale'],
    ['heatmap', { ...matrix, value: { field: 'sales', scale: { type: 'linear', range: [1, 0] } } }, 'channels.value.scale.range'],
    ['heatmap', { ...matrix, value: 'region' }, 'data[0].region'],
    [{ type: 'heatmap', options: { gap: -1 } }, matrix, 'mark.options.gap'],
    [{ type: 'heatmap', options: { palette: [] } }, matrix, 'mark.options.palette'],
  ] as const)('校验 %j 的通道 %j，定位到 %s', (mark, channels, path) => {
    expect(safeParseChartRequest({ data, mark, channels })).toMatchObject({ success: false, error: { path } });
  });

  it('热力图只使用直角坐标，子层错误保留路径', () => {
    expect(safeParseChartRequest({ data, mark: 'heatmap', channels: matrix, coord: 'polar' })).toMatchObject({ success: false, error: { path: 'mark.type' } });
    expect(safeParseChartRequest({ data, channels: { x: 'day', y: 'region' }, children: [{ type: 'heatmap' }] })).toMatchObject({ success: false, error: { path: 'children[0].channels.value' } });
  });

  it('横向瀑布图只在末步累计时补起点，自定义基线和组合图保留原声明', () => {
    const channels = { x: 'end', y: 'day' };
    const mark = { type: 'bar', options: { valueAxis: 'x' } };
    const transform = [{ type: 'waterfall', field: 'sales', as: ['start', 'end'] }];
    const request = { data, channels, mark, transform };
    expect(parseChartRequest(request).spec.channels.x0).toBe('start');
    expect(parseChartRequest({ ...request, channels: { ...channels, x0: 'sales' } }).spec.channels.x0).toBe('sales');
    expect(parseChartRequest({ ...request, transform: [...transform, { type: 'limit', count: 1 }] }).spec.channels.x0).toBeUndefined();
    expect(parseChartRequest({ data, channels, children: [mark], transform }).spec.channels.x0).toBeUndefined();
  });
});
