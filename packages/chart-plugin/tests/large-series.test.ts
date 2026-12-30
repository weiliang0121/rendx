import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { cartesian, chartFromSpec, parseChartSpec, safeParseChartSpec } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { AreaShape, CurveShape } from '@weiliang0121/rendx-engine';

beforeEach(installMockCanvas);

const plot = { width: 100, height: 100 };
const channels = { x: { field: 'x', scale: 'identity' }, y: { field: 'y', scale: 'identity' } } as const;
const options = { sampling: 'minmax' } as const;

describe('系列按像素列采样', () => {
  it('只压缩启用采样的子层，保留各连续段的首尾、极值和同 x 点的顺序', () => {
    const ys = [45, 30, 80, 20, 60, 50, null, 20, 80, 50, 30, 20, 60];
    const data = ys.map((y, i) => ({ x: i === 3 ? 0.1 : i / 20, y }));
    const chart = chartFromSpec(
      parseChartSpec({
        plot,
        channels,
        data,
        children: [
          { type: 'line', options },
          { type: 'line', id: 'full' },
          { type: 'line', id: 'smooth', options: { ...options, curve: 'basis' } },
          { type: 'line', id: 'closed', options: { ...options, closed: true } },
        ],
      }),
    );
    const app = new App(plot);
    app.use(chart);
    const shape = (id: string) => [...chart.seriesNodesOf(id).values()][0].shape as CurveShape;
    expect(shape('line').segments).toEqual([
      [
        [0, 45],
        [0.1, 80],
        [0.1, 20],
        [0.25, 50],
      ],
      [
        [0.35, 20],
        [0.4, 80],
        [0.6, 60],
      ],
    ]);
    for (const id of ['full', 'smooth', 'closed']) expect(shape(id).segments.map((s) => s.length)).toEqual([6, 6]);
    expect(chart.hitTest(0.2, 50)).toMatchObject({ key: 4, datum: data[4] });
    app.dispose();
  });

  it('面积同步保留上下界各自的极值，缺值后在同一列重新开始', () => {
    const base = [50, 60, 65, 60, 45, 50, 52, 51];
    const data = [20, 30, 22, 21, 25, 10, 18, 16, null, 30].map((y, i) => ({ x: i / 10, y, y0: base[i] ?? 50 }));
    const chart = chartFromSpec(parseChartSpec({ plot, channels: { ...channels, y0: 'y0' }, data, mark: { type: 'area', options } }));
    const app = new App(plot);
    app.use(chart);
    const area = [...chart.seriesNodes.values()][0].shape as AreaShape;
    const indices = [0, 1, 2, 4, 5, 7];
    expect(area.upperSegments).toEqual([indices.map((i) => [data[i].x, data[i].y]), [[0.9, 30]]]);
    expect(area.lowerSegments).toEqual([indices.map((i) => [data[i].x, data[i].y0]), [[0.9, 50]]]);
    app.dispose();
  });

  it('先聚合域和截取窗口，再按系列抽稀。放大时复用原节点并恢复全部可见点', () => {
    const data = Array.from({ length: 30 }, (_, i) => 29 - i).flatMap((x) => ['a', 'b'].map((series) => ({ x, y: series === 'a' ? x : -x, series })));
    const chart = chartFromSpec({
      data,
      plot: { ...plot, width: 1 },
      window: {},
      channels: { x: { field: 'x', scale: { type: 'linear', domain: [5, 20] } }, y: 'y', series: 'series' },
      mark: { type: 'line', options },
    });
    const app = new App(plot);
    app.use(chart);
    expect(chart.scales.y.domain).toEqual([-29, 29]);
    expect(chart.windowRange).toEqual({ start: 10, end: 42 });
    expect([...chart.seriesNodes.keys()]).toEqual(['a', 'b']);
    const nodes = new Map(chart.seriesNodes);
    for (const [key, node] of nodes) {
      expect((node.shape as CurveShape).segments[0]).toEqual([5, 19, 20].map((x) => [chart.scales.x.map(x), chart.scales.y.map(key === 'a' ? x : -x)]));
    }
    chart.setCoord(cartesian({ ...plot, x: 0, y: 0 })).render();
    for (const [key, node] of nodes) {
      expect(chart.seriesNodes.get(key)).toBe(node);
      expect((node.shape as CurveShape).segments[0]).toHaveLength(16);
    }
    app.dispose();
  });

  it('极坐标仍使用全量点列', () => {
    const data = Array.from({ length: 20 }, () => ({ x: 0, y: 20 }));
    const chart = chartFromSpec({
      data,
      channels,
      plot,
      coord: 'polar',
      children: [
        { type: 'line', options },
        { type: 'area', options },
      ],
    });
    const app = new App(plot);
    app.use(chart);
    expect(([...chart.seriesNodesOf('line').values()][0].shape as CurveShape).segments[0]).toHaveLength(data.length);
    expect(([...chart.seriesNodesOf('area').values()][0].shape as AreaShape).upperSegments[0]).toHaveLength(data.length);
    app.dispose();
  });

  it('结构化输入检查采样方式和适用的图形', () => {
    for (const type of ['line', 'area', 'point']) {
      const mark = { type, options: { sampling: type === 'point' ? 'minmax' : 'unknown' } };
      expect(safeParseChartSpec({ data: [], channels, plot, mark })).toMatchObject({ success: false, error: { path: 'mark.options.sampling' } });
    }
  });
});
