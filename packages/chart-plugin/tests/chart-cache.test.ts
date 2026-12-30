import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { cartesian, chartPlugin, domainRange, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChannelDomain, ScaleFactory } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

const PLOT = { x: 0, y: 0, width: 200, height: 100 };
const DATA = [
  { group: 'A', t: 2, v: 20 },
  { group: 'B', t: 1, v: 10 },
  { group: 'A', t: 3, v: 30 },
];
const vertical: ScaleFactory = (domain, plot) => linearScale({ domain: domainRange(domain), range: [plot.height, 0] });

describe('图表缓存的失效边界', () => {
  it('只移动连续窗口时复用横轴索引、分面归属与独立域', () => {
    const app = new App({ width: 200, height: 100 });
    const x = vi.fn((row: (typeof DATA)[number]) => row.t);
    const group = vi.fn((row: (typeof DATA)[number]) => row.group);
    const chart = chartPlugin({
      data: DATA,
      coord: cartesian(PLOT),
      markType: 'point',
      channels: { x: { field: x, scale: linearScale({ domain: [1, 3], range: [0, 100] }) }, y: { field: 'v', scale: vertical } },
      window: {},
      facet: { field: group, columns: 2, scales: 'free' },
    });
    app.use(chart);
    const domain = chart.domainsOf('point', 'A').y;
    const node = chart.nodesOf('point', 'A').get(2);

    x.mockClear();
    group.mockClear();
    chart.setScales({ x: linearScale({ domain: [2.5, 3.5], range: [0, 100] }) }).render();
    expect(chart.keysOf('point', 'A')).toEqual([2]);
    expect(chart.keysOf('point', 'B')).toEqual([]);
    expect(chart.nodesOf('point', 'A').get(2)).toBe(node);
    expect(chart.domainsOf('point', 'A').y).toBe(domain);
    expect(group).not.toHaveBeenCalled();
    expect(x).toHaveBeenCalledTimes(1);
    expect(chart.hitTest(50, 50)?.key).toBe(2);

    chart.setChannels({ x: { field: (row) => row.t + 1 }, y: { field: 'v', scale: vertical } }).render();
    expect(chart.keysOf('point', 'A')).toEqual([0]);
    expect(chart.hitTest(50, 50)?.key).toBe(0);
  });

  it('在 render 前查询标度，使用新分面行和目标绘图区，保留仍在层上的节点', () => {
    const app = new App({ width: 200, height: 100 });
    const chart = chartPlugin({
      data: DATA,
      coord: cartesian(PLOT),
      channels: {
        x: { field: 't', scale: (domain, plot) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
        y: { field: 'v', baseline: 0, scale: vertical },
      },
      children: [{ type: 'point', channels: { y: { field: (row, index) => row.v + index } } }],
      facet: { field: 'group', columns: 2, scales: 'free' },
    });
    app.use(chart);
    const before = chart.nodesOf('point', 'A').get(2);
    chart.setData([DATA[1], DATA[0]]).setCoord(cartesian({ ...PLOT, width: 120, height: 60 }));
    const scales = chart.scalesOf('point', 'A');
    expect(scales.x.range).toEqual([0, 60]);
    expect(scales.y.range).toEqual([60, 0]);
    expect(scales.y.domain).toEqual([0, 21]);
    expect(chart.nodesOf('point', 'A').get(2)).toBe(before);
    chart.render();
    expect(chart.scalesOf('point', 'A')).toBe(scales);
    expect(chart.keysOf('point', 'A')).toEqual([1]);
  });

  it('显式域和数据域互相切换时不会串用缓存', () => {
    const y = { field: 'v', scale: vertical };
    const chart = chartPlugin({ data: DATA, coord: cartesian(PLOT), channels: { y } });
    const automatic = chart.domains.y;
    const domain: ChannelDomain = { type: 'continuous', min: 0, max: 100, count: 0 };
    chart.setChannels({ y: { ...y, domain } });
    expect(chart.domains.y).toBe(domain);
    expect(chart.scales.y.domain).toEqual([0, 100]);
    chart.setChannels({ y });
    expect(chart.domains.y).toBe(automatic);
    expect(chart.scales.y.domain).toEqual([10, 30]);
  });

  it('子层覆盖通道也遵循 shared 和 free，切回共享域时仍按每格尺寸重建标度', () => {
    const app = new App({ width: 200, height: 100 });
    const facet = { field: 'group', columns: 2 };
    const chart = chartPlugin({
      data: DATA,
      coord: cartesian(PLOT),
      facet,
      channels: {
        x: { field: 't', scale: (domain, plot) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
        y: { field: 'v', scale: vertical },
      },
      children: [{ type: 'point' }, { type: 'line', channels: { y: { field: (row, index) => row.v * 10 + index } } }],
    });
    app.use(chart);
    const shared = chart.domainsOf('line', 'A').y;
    expect(domainRange(shared)).toEqual([101, 302]);
    expect(chart.domainsOf('line', 'B').y).toBe(shared);
    expect(chart.scalesOf('line', 'B').x).toBe(chart.scalesOf('point', 'B').x);
    expect(chart.scalesOf('point', 'A').y.domain).toEqual([10, 30]);

    chart.setFacet({ ...facet, scales: 'free' }).render();
    expect(chart.scalesOf('line', 'A').y.domain).toEqual([200, 302]);
    expect(chart.scalesOf('line', 'B').y.domain).toEqual([101, 101]);
    expect(chart.scalesOf('point', 'A').y.domain).toEqual([20, 30]);

    chart.setFacet({ ...facet, scales: 'shared', titleHeight: 10 }).render();
    expect(chart.domainsOf('line', 'A').y).toBe(shared);
    expect(chart.domainsOf('line', 'B').y).toBe(shared);
    expect(chart.scalesOf('line', 'A').y.range).toEqual([90, 0]);
    expect(chart.scalesOf('line', 'A').y).not.toBe(chart.scalesOf('line', 'B').y);
  });
});
