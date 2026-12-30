import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { chartFromSpec, compileChartSpec, defaultSeries, parseChartSpec, resolveChartTheme, safeParseChartSpec } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChartSpec } from '../src/main';

beforeEach(installMockCanvas);
const data = [
  { day: '一', market: '国内', id: 1, value: 3 },
  { day: '一', market: '海外', id: 2, value: 6 },
  { day: '二', market: '国内', id: 3, value: 5 },
  { day: '二', market: '海外', id: 4, value: 2 },
];
const theme = { palette: ['#167761', '#485999'], colorDomain: ['海外', '国内'] };
const base = { data, channels: { x: 'day', y: 'value', color: 'market' }, key: 'id', plot: { width: 300, height: 240 } } satisfies ChartSpec;

function draw<T>(spec: ChartSpec<T>) {
  const app = new App({ width: 300, height: 240, renderer: 'svg' });
  const chart = chartFromSpec(spec);
  app.use(chart);
  return { app, chart, dispose: () => app.dispose() };
}

describe('分类配色', () => {
  it.each(['bar', 'point'] as const)('%s 图按类别填色，行键复用时颜色随类别更新', (mark) => {
    const { chart, dispose } = draw({ ...base, mark, theme });
    try {
      const first = chart.nodes.get(1)!;
      expect(first.attrs.get('fill')).toBe(theme.palette[1]);
      expect(chart.nodes.get(2)?.attrs.get('fill')).toBe(theme.palette[0]);
      chart.setData([{ ...data[0], market: '海外' }]).render();
      expect(chart.nodes.get(1)).toBe(first);
      expect(first.attrs.get('fill')).toBe(theme.palette[0]);
    } finally {
      dispose();
    }
  });

  it('数字类别直接使用目标值，动画中途不经过无关的类别', () => {
    const input = { day: '一', value: 3, market: 1, id: 1 };
    const { app, chart, dispose } = draw({ ...base, data: [input], theme: { palette: ['red', 'green', 'blue'], colorDomain: [1, 2, 3] }, transition: { update: { duration: 100, easing: 'linear' } } });
    try {
      expect(chart.nodes.get(1)?.attrs.get('fill')).toBe('red');
      chart.setData([{ ...input, market: 3, value: 7 }]).render();
      for (const t of [0, 50, 100]) {
        app.advance(t);
        expect(chart.nodes.get(1)?.attrs.get('fill')).toBe('blue');
      }
    } finally {
      dispose();
    }
  });

  it('部分色域按图例顺序补全，数据顺序不影响图例与标记对应', () => {
    const spec = { ...base, theme: { ...theme, colorDomain: ['海外'] }, guides: [{ type: 'legend', x: 0, y: 0, items: [{ label: '国内' }, { label: '海外' }] }] } satisfies ChartSpec;
    const { chart, dispose } = draw(spec);
    try {
      expect(compileChartSpec(spec).guides?.[0]).toMatchObject({ items: [{ color: chart.nodes.get(1)?.attrs.get('fill') }, { color: chart.nodes.get(2)?.attrs.get('fill') }] });
      expect(chart.nodes.get(1)?.attrs.get('fill')).toBe(theme.palette[1]);
    } finally {
      dispose();
    }
  });

  it('配置域在缺类、子层与不同图中保持一致，同名图例随类别填色', () => {
    const spec = { ...base, data: data.filter((row) => row.market === '国内'), theme, children: [{ type: 'line' }, { type: 'area' }], guides: [{ type: 'legend', x: 0, y: 0, items: [{ label: '国内' }, { label: '海外', color: 'red' }] }] } satisfies ChartSpec;
    const { chart, dispose } = draw(spec);
    try {
      expect(chart.seriesNodesOf('line').get('国内')?.attrs.get('stroke')).toBe(theme.palette[1]);
      expect(chart.seriesNodesOf('area').get('国内')?.attrs.get('fill')).toBe(theme.palette[1]);
      expect(compileChartSpec(spec).guides?.[0]).toMatchObject({ items: [{ color: theme.palette[1] }, { color: 'red' }] });
    } finally {
      dispose();
    }
  });

  it('不用主题也可以分系列，显式填色保留，显式分组不被 color 替换', () => {
    const { chart, dispose } = draw({ ...base, mark: 'line' });
    const point = draw({ ...base, theme, mark: { type: 'point', options: { fill: 'red' } } });
    const grouped = draw({ ...base, channels: { ...base.channels, series: 'day' }, mark: 'line', theme });
    try {
      expect(chart.seriesNodes.size).toBe(2);
      expect(chart.seriesNodes.get('国内')?.attrs.get('stroke')).toBe(defaultSeries('light')[0]);
      expect(chart.seriesNodes.get('海外')?.attrs.get('stroke')).toBe(defaultSeries('light')[1]);
      expect(point.chart.nodes.get(2)?.attrs.get('fill')).toBe('red');
      expect([...grouped.chart.seriesNodes.keys()]).toEqual(['一', '二']);
    } finally {
      dispose();
      point.dispose();
      grouped.dispose();
    }
  });

  it('色域值不隐式转换，类型和重复值有错误路径，主题解析不共享原数组', () => {
    const colors = resolveChartTheme(theme);
    expect(colors.colorDomain).not.toBe(theme.colorDomain);
    expect(parseChartSpec({ ...base, theme: { colorDomain: [1, '1'] } }).theme).toMatchObject({ colorDomain: [1, '1'] });
    for (const colorDomain of [
      [0, 0],
      [1, {}],
      [1, NaN],
    ]) {
      expect(safeParseChartSpec({ ...base, theme: { colorDomain } })).toMatchObject({ success: false, error: { path: 'theme.colorDomain[1]' } });
    }
    expect(safeParseChartSpec({ ...base, data: [data[0], { ...data[1], market: [] }] })).toMatchObject({ success: false, error: { path: 'data[1].market' } });
  });
});
