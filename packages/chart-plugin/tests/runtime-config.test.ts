import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { CurveShape, Node, RectShape } from '@weiliang0121/rendx-engine';

import type { ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  // 折线真的会走一遍 draw：画路径要 Path2D，happy-dom 没有
  vi.stubGlobal('Path2D', class Path2DStub {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

const band = () => bandScale({ domain: ['a', 'b'], range: [0, 100], paddingInner: 0 });
const linear = () => linearScale({ domain: [0, 100], range: [100, 0] });

interface Row {
  m: string;
  v: number;
  w?: number;
  s?: string;
  g?: string;
}

const mount = (options: ChartPluginOptions<Row>) => {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({ coord: cartesian(PLOT), ...options });
  app.use(chart);
  chart.render();
  return { app, chart };
};

const heights = (chart: { nodes: ReadonlyMap<string | number, Node> }) => [...chart.nodes.values()].map((node) => (node.shape as RectShape).height);

/**
 * 运行时改配置：`setEncoding` / `setKey` / `setSeriesChannel` / `setWindow`。
 *
 * 与构造参数、`setData` 相比，这四个是「事先没决定、跑起来才改」的入口：
 * 不重建 App、不重新 mount，只改一处再 `render()`。它们各自只做两件事——写字段、
 * 撞版本号，所以最容易漏的是后半件，表现就是配置改了但画面没动。
 */
describe('chart / 运行时改配置', () => {
  it('setEncoding 换字段后柱子按新字段重算（节点仍复用）', () => {
    // 字段由 encoding 提供、标度由 scales 提供 —— setEncoding 才换得动
    const { app, chart } = mount({
      data: [
        { m: 'a', v: 10, w: 60 },
        { m: 'b', v: 20, w: 90 },
      ],
      key: (row) => row.m,
      scales: { x: () => band(), y: () => linear() },
      encoding: { x: 'm', y: 'v' },
      markType: 'bar',
    });

    expect(heights(chart)).toEqual([10, 20]);
    const first = [...chart.nodes.values()][0];

    chart.setEncoding({ x: 'm', y: 'w' });
    chart.render();

    expect(heights(chart)).toEqual([60, 90]);
    // 逐行节点按 key 复用，不重建
    expect([...chart.nodes.values()][0]).toBe(first);

    app.dispose();
  });

  it('setKey 换键函数后，节点表按新键重建', () => {
    const { app, chart } = mount({
      data: [
        { m: 'a', v: 10 },
        { m: 'b', v: 20 },
      ],
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: band() },
        y: { field: 'v', baseline: 0, scale: linear() },
      },
      markType: 'bar',
    });

    expect([...chart.keys]).toEqual(['a', 'b']);

    chart.setKey((row) => `k${row.v}`);
    chart.render();

    expect([...chart.keys]).toEqual(['k10', 'k20']);
    expect(chart.nodes.size).toBe(2);

    app.dispose();
  });

  it('setSeriesChannel 换分组通道后，系列名跟着换', () => {
    // key 必须逐行唯一，否则同 key 的后一行会被丢掉，分组也跟着少一组
    const rows: Row[] = [
      { m: 'a', v: 10, s: 'one', g: 'x' },
      { m: 'b', v: 20, s: 'two', g: 'x' },
      { m: 'a', v: 30, s: 'two', g: 'y' },
    ];
    const { app, chart } = mount({
      data: rows,
      key: (row) => `${row.m}/${row.s}/${row.g}`,
      channels: {
        x: { field: 'm', scale: band() },
        y: { field: 'v', baseline: 0, scale: linear() },
        s: { field: 's' },
        g: { field: 'g' },
      },
      series: 's',
      markType: 'line',
    });

    expect([...chart.seriesNodes.keys()]).toEqual(['one', 'two']);

    chart.setSeriesChannel('g');
    chart.render();

    expect([...chart.seriesNodes.keys()]).toEqual(['x', 'y']);
    // x 组有 a、b 两个点，y 组只有 a 一个点
    const segmentsOf = (node: Node) => ((node.shape as CurveShape).segments[0] ?? []).length;
    expect(segmentsOf(chart.seriesNodes.get('x')!)).toBe(2);
    expect(segmentsOf(chart.seriesNodes.get('y')!)).toBe(1);

    app.dispose();
  });

  it('setWindow 开关窗口：windowRange 从 null 变成区间，再关回去', () => {
    const { app, chart } = mount({
      data: [
        { m: 'a', v: 10 },
        { m: 'b', v: 20 },
      ],
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: band() },
        y: { field: 'v', baseline: 0, scale: linear() },
      },
      markType: 'bar',
    });

    expect(chart.windowRange).toBeNull();

    chart.setWindow({ overscan: 1, pad: 1 });
    chart.render();
    expect(chart.windowRange).not.toBeNull();

    chart.setWindow(null);
    chart.render();
    expect(chart.windowRange).toBeNull();
    expect(chart.nodes.size).toBe(2);

    app.dispose();
  });
});
