import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale, CHART_LAYERS } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, RectShape } from '@weiliang0121/rendx-engine';
import type { ChannelDomain, MarkDefinition } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

/** 只数 create 次数、不做几何的 mark：用来观察 join 到底建了多少节点 */
function probe<T>(counter: { create: number }): MarkDefinition<T> {
  return {
    type: 'probe',
    create() {
      counter.create += 1;
      return Node.create('rect', { fill: '#000' });
    },
    update() {},
  };
}

type Row = { t: number; v: number };

function rows(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({ t: i, v: i }));
}

describe('chart-plugin / P2 two-pass 求值', () => {
  it('保留字段时，基线与域类型的变化也要重新聚合', () => {
    const app = new App({ width: 200, height: 200 });
    const scale = (domain: ChannelDomain) => (domain.type === 'ordinal' ? bandScale({ domain: domain.keys, range: [100, 0] }) : linearScale({ domain: domainRange(domain), range: [100, 0] }));
    const x = { field: 't', scale: bandScale({ domain: [1, 2], range: [0, 100] }) };
    const chart = chartPlugin({
      data: [
        { t: 1, v: 10 },
        { t: 2, v: 20 },
      ],
      coord: cartesian(PLOT),
      channels: { x, y: { field: 'v', baseline: 0, scale } },
    });
    app.use(chart);
    expect(chart.scales.y.domain).toEqual([0, 20]);
    chart.setChannels({ x, y: { field: 'v', baseline: -10, scale } }).render();
    expect(chart.scales.y.domain).toEqual([-10, 20]);
    expect((chart.nodes.get(0)!.shape as RectShape).height).toBeCloseTo(200 / 3);
    chart.setChannels({ x, y: { field: 'v', baseline: -10, type: 'ordinal', scale } }).render();
    expect(chart.domains.y).toEqual({ type: 'ordinal', keys: [10, 20] });
  });

  it('先由数据聚合域，再造标度、再算几何', () => {
    const data = [
      { m: 'a', v: 20 },
      { m: 'b', v: 80 },
    ];
    const seen: ChannelDomain[] = [];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin({
      data,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
        y: {
          field: 'v',
          scale: (domain) => {
            seen.push(domain);
            // 柱底锚在 0：域的上界由数据决定，下界固定
            return linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] });
          },
        },
      },
      coord: cartesian(PLOT),
    });
    app.use(chart);

    expect(seen).toEqual([{ type: 'continuous', min: 20, max: 80, count: 2 }]);
    expect(chart.domains.y).toEqual({ type: 'continuous', min: 20, max: 80, count: 2 });
    expect(chart.scales.y.map(20)).toBe(75);
    expect(chart.scales.y.map(80)).toBe(0);

    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    expect((layer.getQueue()[0].shape as RectShape).height).toBe(25);
  });

  it('平移不重新聚合域：域对象被复用，换数据才失效', () => {
    const chart = chartPlugin<Row>({
      data: rows(10),
      key: (row) => row.t,
      channels: {
        x: { field: 't', scale: linearScale({ domain: [0, 9], range: [0, 100] }) },
        y: { field: 'v', scale: (domain) => linearScale({ domain: domainRange(domain), range: [100, 0] }) },
      },
      coord: cartesian(PLOT),
      window: {},
    });
    const app = new App({ width: 200, height: 200 });
    app.use(chart);

    const before = chart.domains.y;
    // 只换 x 的 domain（缩放），y 的域与数据都没变
    chart
      .setChannels({
        x: { field: 't', scale: linearScale({ domain: [2, 5], range: [0, 100] }) },
        y: { field: 'v', scale: (domain) => linearScale({ domain: domainRange(domain), range: [100, 0] }) },
      })
      .render();
    expect(chart.domains.y).toBe(before);

    // 换数据才失效；值没变所以结果相等
    chart.setData(rows(10)).render();
    expect(chart.domains.y).not.toBe(before);
    expect(chart.domains.y).toEqual(before);
  });
});

describe('chart-plugin / P2 窗口', () => {
  it('类别窗口按 x 取行，保留默认索引，同一类别的多行一起进出窗口', () => {
    const app = new App({ width: 200, height: 200 });
    const data = [
      { m: 'B', v: 1 },
      { m: 'A', v: 2 },
      { m: 'B', v: 3 },
    ];
    const band = (...domain: string[]) => bandScale({ domain, range: [0, 100] });
    const field = vi.fn((row: (typeof data)[number]) => row.m);
    const chart = chartPlugin({
      data,
      channels: { x: { field, scale: band('A', 'B') }, y: { field: 'v', scale: linearScale({ domain: [0, 4], range: [100, 0] }) } },
      coord: cartesian(PLOT),
      window: {},
    });
    app.use(chart);
    expect(chart.keys).toEqual([1, 0, 2]);
    expect(chart.windowRange).toEqual({ start: 0, end: 3 });
    const node = chart.nodes.get(2);
    field.mockClear();
    chart.setScales({ x: band('A') }).render();
    expect(chart.keys).toEqual([1]);
    expect(field).toHaveBeenCalledTimes(1);
    chart.setScales({ x: band('B') }).render();
    expect(chart.keys).toEqual([0, 2]);
    expect(chart.nodes.get(2)).toBe(node);
    chart.setData([...data, { m: 'B', v: 4 }]).render();
    expect(chart.keys).toEqual([0, 2, 3]);
    chart.setKey((row) => row.v).render();
    expect(chart.keys).toEqual([1, 3, 4]);
    chart.setChannels({ x: { field: (row) => (row.m === 'A' ? 'B' : 'A') }, y: { field: 'v' } }).render();
    expect(chart.keys).toEqual([2]);
  });

  it('窗口由 x 的 domain 推出，只给窗口内的行建节点', () => {
    const counter = { create: 0 };
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data: rows(100),
      key: (row) => row.t,
      channels: {
        x: { field: 't', scale: linearScale({ domain: [10, 20], range: [0, 100] }) },
        y: { field: 'v' },
      },
      coord: cartesian(PLOT),
      marks: [probe<Row>(counter)],
      markType: 'probe',
      window: {},
    });
    app.use(chart);

    expect(chart.windowRange).toEqual({ start: 10, end: 21 });
    expect(chart.keys).toEqual(Array.from({ length: 11 }, (_, i) => i + 10));
    expect(counter.create).toBe(11);
  });

  it('平移时旧节点进池，平移回来直接复用，不重新创建', () => {
    const counter = { create: 0 };
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data: rows(100),
      key: (row) => row.t,
      channels: {
        x: { field: 't', scale: linearScale({ domain: [10, 20], range: [0, 100] }) },
        y: { field: 'v' },
      },
      coord: cartesian(PLOT),
      marks: [probe<Row>(counter)],
      markType: 'probe',
      window: {},
    });
    app.use(chart);
    expect(counter.create).toBe(11);

    const pan = (domain: readonly [number, number]) =>
      chart
        .setChannels({
          x: { field: 't', scale: linearScale({ domain, range: [0, 100] }) },
          y: { field: 'v' },
        })
        .render();

    pan([30, 40]);
    expect(chart.lastJoin.park).toEqual(Array.from({ length: 11 }, (_, i) => i + 10));
    expect(chart.lastJoin.enter).toEqual(Array.from({ length: 11 }, (_, i) => i + 30));
    expect(counter.create).toBe(22);
    // 池里 11 个 + 窗口里 11 个
    expect(chart.nodes.size).toBe(22);

    pan([10, 20]);
    expect(chart.lastJoin.reenter).toEqual(Array.from({ length: 11 }, (_, i) => i + 10));
    expect(chart.lastJoin.enter).toEqual([]);
    expect(counter.create).toBe(22);
  });

  it('池容量为 0 时出窗即销毁', () => {
    const counter = { create: 0 };
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data: rows(100),
      key: (row) => row.t,
      channels: {
        x: { field: 't', scale: linearScale({ domain: [10, 20], range: [0, 100] }) },
        y: { field: 'v' },
      },
      coord: cartesian(PLOT),
      marks: [probe<Row>(counter)],
      markType: 'probe',
      window: {},
      performance: { maxParked: 0 },
    });
    app.use(chart);

    chart
      .setChannels({
        x: { field: 't', scale: linearScale({ domain: [30, 40], range: [0, 100] }) },
        y: { field: 'v' },
      })
      .render();

    expect(chart.lastJoin.remove.length).toBe(11);
    expect(chart.nodes.size).toBe(11);
  });

  it('类别标度的窗口就是它的 domain：缩放换的是保留哪几类', () => {
    const counter = { create: 0 };
    const data = [
      { m: '一', v: 1 },
      { m: '二', v: 2 },
      { m: '三', v: 3 },
    ];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ m: string; v: number }>({
      data,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: bandScale({ domain: ['二', '三'], range: [0, 100] }) },
        y: { field: 'v' },
      },
      coord: cartesian(PLOT),
      marks: [probe(counter)],
      markType: 'probe',
      window: {},
    });
    app.use(chart);

    expect(chart.keys).toEqual(['二', '三']);
    expect(counter.create).toBe(2);
  });
});

describe('chart-plugin / P2 身份与数据', () => {
  it('同值新对象不会被判成新行', () => {
    const counter = { create: 0 };
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data: rows(3),
      key: (row) => row.t,
      channels: { x: { field: 't' }, y: { field: 'v' } },
      coord: cartesian(PLOT),
      marks: [probe<Row>(counter)],
      markType: 'probe',
    });
    app.use(chart);
    expect(counter.create).toBe(3);

    chart.setData(rows(3)).render();
    expect(chart.lastJoin.enter).toEqual([]);
    expect(chart.lastJoin.update).toEqual([0, 1, 2]);
    expect(counter.create).toBe(3);
  });

  it('重复 key 只画首次出现的那一行', () => {
    const counter = { create: 0 };
    const data = [
      { m: 'a', v: 1 },
      { m: 'a', v: 2 },
      { m: 'b', v: 3 },
    ];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ m: string; v: number }>({
      data,
      key: (row) => row.m,
      channels: { x: { field: 'm' }, y: { field: 'v' } },
      coord: cartesian(PLOT),
      marks: [probe(counter)],
      markType: 'probe',
    });
    app.use(chart);

    expect(chart.keys).toEqual(['a', 'b']);
    expect(counter.create).toBe(2);
    // rowOf 与 join 的策略一致：拿到首次出现的那一行
    expect(chart.rowOf('a')).toEqual({ m: 'a', v: 1 });
  });

  it('冻结数据不抛错，且前后完全一致（不往用户数据上写任何东西）', () => {
    const data = Object.freeze([Object.freeze({ t: 0, v: 1 }), Object.freeze({ t: 1, v: 2 })]);
    const snapshot = JSON.parse(JSON.stringify(data));
    const counter = { create: 0 };
    const app = new App({ width: 200, height: 200 });

    expect(() => {
      const chart = chartPlugin<Row>({
        data: data as readonly Row[],
        key: (row) => row.t,
        channels: { x: { field: 't' }, y: { field: 'v' } },
        coord: cartesian(PLOT),
        marks: [probe<Row>(counter)],
        markType: 'probe',
      });
      app.use(chart);
    }).not.toThrow();

    expect(JSON.parse(JSON.stringify(data))).toEqual(snapshot);
  });

  it('通道值按字段或函数解析，mark 只消费 values', () => {
    const seen: unknown[] = [];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data: rows(2),
      key: (row) => row.t,
      channels: {
        x: { field: 't' },
        y: { field: (row) => row.v * 10 },
        t: { field: 't' },
      },
      coord: cartesian(PLOT),
      marks: [
        {
          type: 'probe',
          create: () => Node.create('rect'),
          update: (_node, row) => {
            seen.push(row.values.y, row.values.t);
          },
        },
      ],
      markType: 'probe',
    });
    app.use(chart);

    expect(seen).toEqual([0, 0, 10, 1]);
  });
});
