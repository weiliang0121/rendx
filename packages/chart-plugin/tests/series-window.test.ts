import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { cartesian, chartFromSpec, chartPlugin, identityScale, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { AreaShape, CurveShape } from '@weiliang0121/rendx-engine';

beforeEach(installMockCanvas);

const plot = { width: 100, height: 100 };
const channels = { x: { field: 'x', scale: { type: 'linear', domain: [0.5, 1.5] } }, y: { field: 'y', scale: { type: 'linear', domain: [0, 4] } } } as const;
const data = [0, 1, 2].flatMap((x) => ['A', 'B'].map((s, i) => ({ x, y: i + 1, s })));

describe('连续窗口的系列补边', () => {
  it('改用自定义键后按首行去重，排序、命中和取值函数保留原下标', () => {
    const rows = [
      { x: 3, id: 0 },
      { x: 2, id: 0 },
      { x: 1, id: '0' },
      { x: 5, id: 9 },
    ];
    const chart = chartPlugin({
      data: rows,
      markType: 'line',
      coord: cartesian({ ...plot, x: 0, y: 0 }),
      window: {},
      channels: {
        x: { field: 'x', scale: linearScale({ domain: [0, 4], range: [0, 100] }) },
        y: { field: (_row, index) => 10 + index, scale: identityScale() },
      },
    });
    const app = new App(plot);
    app.use(chart);
    expect(chart.hitTest(25, 12)?.key).toBe(2);
    chart.setKey((row) => row.id).render();
    expect(chart.rowOf(0)).toBe(rows[0]);
    expect(chart.rowOf('0')).toBe(rows[2]);
    expect(chart.rowOf(2)).toBeUndefined();
    expect(chart.rowOf(9)).toBe(rows[3]);
    const line = [...chart.seriesNodes.values()][0].shape as CurveShape;
    expect(line.segments).toEqual([
      [
        [25, 12],
        [75, 10],
      ],
    ]);
    expect(chart.hitTest(25, 12)).toMatchObject({ key: '0', datum: rows[2] });
    app.dispose();
  });

  it('交错系列按各自的邻点补齐两侧，逐行标记和 windowRange 仍按全图行数计算', () => {
    const chart = chartFromSpec({
      plot,
      data,
      channels: { ...channels, series: 's' },
      window: { pad: 1 },
      children: [{ type: 'line' }, { type: 'area' }, { type: 'point' }],
    });
    const app = new App(plot);
    app.use(chart);
    expect(chart.windowRange).toEqual({ start: 1, end: 5 });
    expect(chart.keysOf('point')).toEqual([1, 2, 3, 4]);
    for (const series of ['A', 'B']) {
      const line = chart.seriesNodesOf('line').get(series)!.shape as CurveShape;
      const area = chart.seriesNodesOf('area').get(series)!.shape as AreaShape;
      expect(line.segments[0].map(([x]) => x)).toEqual([-50, 50, 150]);
      expect(area.upperSegments).toEqual(line.segments);
      expect(area.lowerSegments[0].map(([x]) => x)).toEqual([-50, 50, 150]);
    }
    const first = chart.seriesNodesOf('line').get('A')!;
    chart.setWindow({}).render();
    expect((first.shape as CurveShape).segments[0]).toEqual([[50, 75]]);
    chart
      .setWindow({ pad: 1 })
      .setScales({ x: linearScale({ domain: [1.5, 0.5], range: [0, 100] }) })
      .render();
    expect(chart.seriesNodesOf('line').get('A')).toBe(first);
    expect((first.shape as CurveShape).segments[0].map(([x]) => x)).toEqual([150, 50, -50]);
    app.dispose();
  });

  it('稀疏系列没有窗内点也能跨窗连线，遇到缺值时保留断点，按子层的分组字段补边', () => {
    const rows = [{ x: 4, y: 2, s: '稀疏' }, { x: -2, y: 2, s: '稀疏' }, { x: 3, y: 1, s: '断开' }, { x: -1, y: 1, s: '断开' }, { x: 0.25, y: null, s: '断开' }, { x: null, y: 1, s: '稀疏' }, ...data];
    const chart = chartFromSpec({
      plot,
      data: rows,
      channels,
      window: { pad: 1 },
      children: [{ type: 'line', channels: { group: 's' }, series: 'group' }, { type: 'area' }],
    });
    const app = new App(plot);
    app.use(chart);
    const line = (s: string) => (chart.seriesNodesOf('line').get(s)!.shape as CurveShape).segments;
    expect(chart.keysOf('line')).toContain('稀疏');
    expect(line('稀疏')).toEqual([
      [
        [-250, 50],
        [350, 50],
      ],
    ]);
    expect(line('断开')).toEqual([[[250, 75]]]);
    const area = [...chart.seriesNodesOf('area').values()][0].shape as AreaShape;
    expect(area.upperSegments[0].map(([x]) => x)).toEqual([50, 50, 150]);
    chart.setWindow({ pad: 2 }).render();
    expect(line('断开')).toEqual([[[-150, 75]], [[250, 75]]]);
    chart.setData(data).render();
    expect(chart.keysOf('line')).toEqual(['A', 'B']);
    app.dispose();
  });

  it('各面板独立找邻点，切换分面后重建分组，overscan 按图级横轴扩展', () => {
    const chart = chartFromSpec({ plot, data, channels, mark: 'line', facet: { field: 's', columns: 2 }, window: { pad: 1 } });
    const app = new App(plot);
    app.use(chart);
    const xs = (panel?: string) => ([...chart.seriesNodesOf('line', panel).values()][0].shape as CurveShape).segments[0].map(([x]) => x);
    expect(xs('A')).toEqual([-25, 25, 75]);
    expect(xs('B')).toEqual([25, 75, 125]);
    chart.setFacet(null).setWindow({ overscan: 1, pad: 1 }).render();
    expect(xs()).toEqual([-50, -50, 50, 50, 150, 150]);
    app.dispose();
  });

  it('移动窗口复用系列索引，更换分组字段后按新系列从全图 overscan 边界补点', () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ x: i >> 1, y: i % 2 ? 50 : 20, group: 'all' }));
    const xScale = (from: number) => linearScale({ domain: [from, from + 1], range: [0, 100] });
    let reads = 0;
    const chart = chartPlugin({
      data: rows,
      markType: 'line',
      coord: cartesian({ ...plot, x: 0, y: 0 }),
      window: { overscan: 1, pad: 1 },
      channels: {
        x: { field: 'x', scale: xScale(2) },
        y: { field: 'y', scale: identityScale() },
        other: { field: 'group' },
        series: {
          field: (_row, i) => {
            reads++;
            return i % 2;
          },
        },
      },
    });
    const app = new App(plot);
    app.use(chart);
    reads = 0;
    chart.setScales({ x: xScale(5) }).render();
    const xs = (key: string | number) => (chart.seriesNodes.get(key)!.shape as CurveShape).segments[0].map(([x]) => x);
    expect(xs(0)).toEqual([-100, 0, 100, 200, 300]);
    expect(xs(1)).toEqual([-200, -100, 0, 100, 200]);
    expect(reads).toBeLessThan(rows.length);
    chart.setSeriesChannel('other').render();
    expect(xs('all')).toEqual([-100, -100, 0, 0, 100, 100, 200, 200]);
    app.dispose();
  });

  it('换表后继续拒绝会合并为同一系列的对象，分面取值函数同样拒绝复合值', () => {
    const chart = chartFromSpec<{ x: number; y: number; s: unknown }>({ plot, channels: { ...channels, series: 's' }, data, mark: 'line' });
    const app = new App(plot);
    app.use(chart);
    chart.setData([data[0], { ...data[1], s: { id: 'B' } }]);
    expect(() => chart.render()).toThrow('data[1].s');
    chart.setData(data).setFacet({ field: (row) => [row.s], columns: 2 });
    expect(() => chart.render()).toThrow('data[0]');
    app.dispose();
  });
});
