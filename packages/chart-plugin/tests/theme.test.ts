import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, chartFromSpec, compileChartSpec, DEFAULT_MARK_COLOR, defaultSeries, resolveChartTheme } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChartSpec, ChartThemeSpec } from '../src/main';

beforeEach(installMockCanvas);

const base = {
  data: [
    { group: 'A', value: 2 },
    { group: 'B', value: 4 },
  ],
  channels: { x: 'group', y: 'value' },
  plot: { x: 30, y: 20, width: 180, height: 100 },
};
const theme = { base: 'dark', palette: ['#98d7ff', '#feaf90'], fontFamily: 'monospace', foreground: '#fff', muted: '#ccc', grid: '#333', axis: '#888' } as const;

function draw<T>(spec: ChartSpec<T>) {
  const app = new App({ width: 240, height: 180 });
  const chart = chartFromSpec(spec);
  app.use(chart);
  return chart;
}

describe('声明式主题', () => {
  it('解析预设，复用系列色，复制自定义色表', () => {
    expect(resolveChartTheme()).toEqual(resolveChartTheme('light'));
    expect(resolveChartTheme('light')).toMatchObject({ background: '#ffffff', palette: defaultSeries('light') });
    expect(resolveChartTheme('dark')).toMatchObject({ background: '#171717', palette: defaultSeries('dark') });
    const resolved = resolveChartTheme(theme);
    expect(resolved).toEqual({ ...resolveChartTheme('dark'), ...theme });
    expect(resolved.palette).not.toBe(theme.palette);
  });

  it('省略主题保留默认 mark 和原有样式，显式主题不启用额外组件', () => {
    expect(compileChartSpec(base).children?.[0].definition).toBeUndefined();
    expect(draw(base).nodes.get(0)?.attrs.get('fill')).toBe(DEFAULT_MARK_COLOR);
    const options = compileChartSpec({ ...base, theme });
    expect(options.guides).toBeUndefined();
    expect(options.brush).toBeUndefined();
    expect(options.tooltip).toBeUndefined();
    expect(
      draw({ ...base, theme })
        .nodes.get(0)
        ?.attrs.get('fill'),
    ).toBe(theme.palette[0]);
    expect(draw(base).nodes.get(0)?.attrs.get('fill')).toBe(DEFAULT_MARK_COLOR);
  });

  it('组合图按子层循环配色，保留局部覆盖、子层独立通道和原始输入', () => {
    const spec = {
      ...base,
      theme,
      children: [{ type: 'bar' }, { type: 'line', channels: { y: 'value' } }, { type: 'area' }, { type: 'point', options: { fill: 'red', r: 5 } }],
    } as const;
    const before = structuredClone(spec);
    const chart = draw(spec);
    expect(chart.nodesOf('bar').get(0)?.attrs.get('fill')).toBe(theme.palette[0]);
    expect([...chart.seriesNodesOf('line').values()][0].attrs.get('stroke')).toBe(theme.palette[1]);
    expect(chart.scalesOf('line').y.domain).toEqual([2, 4]);
    expect([...chart.seriesNodesOf('area').values()][0].attrs.get('fill')).toBe(theme.palette[0]);
    expect(chart.nodesOf('point').get(0)?.attrs.get('fill')).toBe('red');
    expect(spec).toEqual(before);
  });

  it('折线和面积按系列分色，跨分面和行重排保持键与颜色的对应关系', () => {
    const data = ['西', '东'].flatMap((region) => (region === '西' ? [1, 2] : [2, 1]).flatMap((team) => base.data.map((row) => ({ ...row, region, team }))));
    const chart = draw({
      ...base,
      data,
      theme,
      series: 'teamKey',
      channels: { ...base.channels, teamKey: 'team' },
      children: [{ type: 'line' }, { type: 'area', series: 'groupKey', channels: { groupKey: 'team' } }],
      facet: { field: 'region', columns: 2 },
    });
    const check = () => {
      for (const panel of ['西', '东']) {
        const lines = chart.seriesNodesOf('line', panel);
        const areas = chart.seriesNodesOf('area', panel);
        expect(lines.get(1)?.attrs.get('stroke')).toBe(theme.palette[0]);
        expect(lines.get(2)?.attrs.get('stroke')).toBe(theme.palette[1]);
        expect(areas.get(1)?.attrs.get('fill')).toBe(theme.palette[1]);
        expect(areas.get(2)?.attrs.get('fill')).toBe(theme.palette[0]);
      }
    };
    check();
    chart.setData([...data].reverse()).render();
    check();
  });

  it('超出色表的系列及离开窗口的系列在重新进入时仍取原色', () => {
    const data = ['甲', '乙', '丙'].flatMap((team) => base.data.map((row) => ({ ...row, team, month: team + row.group })));
    const chart = draw({
      ...base,
      data,
      theme,
      mark: 'line',
      window: {},
      channels: { x: { field: 'month', scale: 'band' }, y: 'value', series: 'team' },
    });
    const colors = () => [...chart.seriesNodes.values()].map((node) => node.attrs.get('stroke'));
    const initial = colors();
    expect(initial.slice(0, 2)).toEqual(theme.palette);
    expect(theme.palette).toContain(initial[2]);
    for (const index of [1, 0, 2]) {
      const domain = data.slice(index * 2, index * 2 + 2).map((row) => row.month);
      chart.setScales({ x: bandScale({ domain, range: [0, base.plot.width] }) }).render();
      expect(colors()).toEqual([initial[index]]);
    }
  });

  it('数字和同名字符串分别作为行键和系列键，更新行序后仍然独立', () => {
    const rows = [
      { id: 1, x: 0, value: 3, group: 1 },
      { id: '1', x: 1, value: 1, group: '1' },
      { id: 'b', x: 2, value: 4, group: 1 },
      { id: 'c', x: 3, value: 6, group: '1' },
    ];
    const chart = draw({ ...base, data: rows, theme, key: 'id', channels: { x: 'x', y: 'value', series: 'group' }, children: [{ type: 'point' }, { type: 'line' }] });
    const point = chart.nodesOf('point').get(1);
    const line = chart.seriesNodesOf('line').get(1);
    expect(chart.nodesOf('point').get('1')?.name).not.toBe(point?.name);
    expect(chart.seriesNodesOf('line').get('1')?.attrs.get('stroke')).not.toBe(line?.attrs.get('stroke'));
    chart.setData([...rows].reverse()).render();
    expect(chart.nodesOf('point').get(1)).toBe(point);
    expect(chart.seriesNodesOf('line').get(1)).toBe(line);
  });

  it('显式折线描边、面积填充和未启用主题的系列始终使用单色', () => {
    const spec = { ...base, channels: { ...base.channels, series: 'group' } };
    const chart = draw({
      ...spec,
      theme,
      children: [
        { type: 'line', options: { stroke: 'red' } },
        { type: 'area', options: { fill: 'blue' } },
      ],
    });
    const plain = draw({ ...spec, mark: 'line' });
    for (const team of ['A', 'B']) {
      expect(chart.seriesNodesOf('line').get(team)?.attrs.get('stroke')).toBe('red');
      expect(chart.seriesNodesOf('area').get(team)?.attrs.get('fill')).toBe('blue');
      expect(plain.seriesNodes.get(team)?.attrs.get('stroke')).toBe(DEFAULT_MARK_COLOR);
    }
  });

  it('箱线和小提琴保留轮廓，误差棒使用描边', () => {
    const chart = draw({
      ...base,
      theme,
      data: [
        {
          group: 'A',
          min: 1,
          q1: 2,
          q2: 3,
          q3: 4,
          max: 5,
          points: [
            { value: 1, density: 0 },
            { value: 3, density: 2 },
            { value: 5, density: 0 },
          ],
        },
      ],
      channels: { x: 'group', y: { field: 'q2', scale: { type: 'linear', domain: [0, 6] } }, min: 'min', q1: 'q1', q2: 'q2', q3: 'q3', max: 'max', points: 'points' },
      children: [{ type: 'box' }, { type: 'errorbar', options: { channels: { lo: 'min', hi: 'max' } } }, { type: 'violin', options: { normalize: 'own', stroke: 'blue' } }],
    });
    expect(chart.nodesOf('box').get(0)?.attrs.get('fill')).toBe(theme.palette[0]);
    expect(chart.nodesOf('box').get(0)?.attrs.get('stroke')).toBe(theme.muted);
    expect(chart.nodesOf('errorbar').get(0)?.attrs.get('stroke')).toBe(theme.palette[1]);
    expect(chart.nodesOf('violin').get(0)?.attrs.get('fill')).toBe(theme.palette[0]);
    expect(chart.nodesOf('violin').get(0)?.attrs.get('stroke')).toBe('blue');
  });

  it('扇区按行取色，显式单色与自有 palette 优先', () => {
    const spec = {
      plot: base.plot,
      data: [
        { a: 0, b: 1 },
        { a: 1, b: 3 },
      ],
      channels: { x0: 'a', x: 'b' },
      theme,
    };
    const chart = draw({ ...spec, mark: 'arc' });
    expect([...chart.nodes.values()].map((node) => node.attrs.get('fill'))).toEqual(theme.palette);
    expect(
      draw({ ...spec, mark: { type: 'arc', options: { fill: 'pink' } } })
        .nodes.get(1)
        ?.attrs.get('fill'),
    ).toBe('pink');
    expect(
      draw({ ...spec, mark: { type: 'arc', options: { palette: ['orange'] } } })
        .nodes.get(1)
        ?.attrs.get('fill'),
    ).toBe('orange');
  });

  it('轴、网格、分面和图例复用主题，保留轴刻度和图例项覆盖', () => {
    const chart = draw({
      ...base,
      theme,
      facet: { field: 'group', columns: 2, titleHeight: 16 },
      guides: [{ type: 'axis', tickLine: { color: 'red' }, title: { text: '类别' } }, { type: 'grid' }, { type: 'legend', x: 20, y: 5, items: [{ label: 'A' }, { label: 'B', color: 'orange' }], title: { text: '图例', fill: 'pink' } }],
    });
    const attrs = (id: string) => chart.guideNodes.get(id)?.attrs;
    expect(attrs('A/axis-x:line')?.get('stroke')).toBe(theme.axis);
    expect(attrs('A/axis-x:tick:0')?.get('stroke')).toBe('red');
    expect(attrs('A/axis-x:label:0')?.get('fill')).toBe(theme.muted);
    expect(attrs('A/axis-x:title')?.get('fill')).toBe(theme.foreground);
    expect(attrs('A/grid:line:0')?.get('stroke')).toBe(theme.grid);
    expect(attrs('B/facet:title')?.get('fontFamily')).toBe(theme.fontFamily);
    expect(attrs('B/facet:title')?.get('fill')).toBe(theme.foreground);
    expect(attrs('legend:title')?.get('fill')).toBe('pink');
    expect(attrs('legend:item:0:label')?.get('fontFamily')).toBe(theme.fontFamily);
    expect(attrs('legend:item:0:swatch')?.get('fill')).toBe(theme.palette[0]);
    expect(attrs('legend:item:1:swatch')?.get('fill')).toBe('orange');
  });

  it('悬停提示和刷选框只补缺省样式', () => {
    const chart = draw({ ...base, theme, tooltip: { width: 72, lineHeight: 12, stroke: 'purple', fill: undefined, crosshair: {} }, brush: { fill: 'pink' } });
    chart.hoverAt(45, 40);
    const tip = (kind: string) => chart.tooltipNodes.find((node) => node.shape.command === kind)?.attrs;
    expect(tip('rect')?.get('fill')).toBe(resolveChartTheme(theme).background);
    expect(tip('rect')?.get('stroke')).toBe('purple');
    expect(tip('line')?.get('stroke')).toBe(theme.muted);
    expect(tip('text')?.get('fill')).toBe(theme.foreground);
    expect(tip('text')?.get('fontFamily')).toBe(theme.fontFamily);
    chart.startBrush(45, 40);
    chart.brushTo(70, 40);
    expect(chart.brushNode?.attrs.get('stroke')).toBe(theme.palette[0]);
    expect(chart.brushNode?.attrs.get('fill')).toBe('pink');
    chart.endBrush();
  });

  it.each([
    ['blue', 'theme.base'],
    [{ palette: [] }, 'theme.palette'],
    [{ palette: ['red', ''] }, 'theme.palette[1]'],
    [{ fontFamily: ' ' }, 'theme.fontFamily'],
    [{ axis: 123 }, 'theme.axis'],
    [null, 'theme'],
  ] as const)('拒绝错误主题 %s', (value, path) => {
    expect(() => compileChartSpec({ ...base, theme: value as ChartThemeSpec })).toThrow(path);
  });

  it('启用主题时仍校验原始 mark 与子层声明', () => {
    expect(() => compileChartSpec({ ...base, theme, mark: 'bar', children: [{ type: 'line' }] })).toThrow('mark or children');
    expect(() => compileChartSpec({ ...base, theme, children: [{ type: 'bar', options: null }] } as unknown as ChartSpec)).toThrow('children[0].options');
  });
});
