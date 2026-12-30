import { beforeEach, describe, expect, it } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale, CHART_LAYERS } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions, MarkContext, MarkDefinition, MarkRow } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

interface Row {
  m: string;
  v: number;
  /** 量级与 v 差一个数量级，用来验证双轴各自聚合自己的域 */
  rate: number;
}

const rows = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ m: `k${i}`, v: i, rate: i * 10 }));

/** 类别 x + 数值 y；子层通过 `children` 叠加 */
function composeChart<TRow extends Row>(data: readonly TRow[], options: ChartPluginOptions<TRow> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<TRow>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
      y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [domainRange(domain)[0], domainRange(domain)[1]], range: [100, 0] }) },
    },
    coord: cartesian(PLOT),
    ...options,
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

/** 只记录拿到的 y 值，不做几何：用来确认每个子层读到的是自己的字段 */
function recorder(type: string, seen: Map<string, unknown>): MarkDefinition<Row> {
  return {
    type,
    create: () => Node.create('rect'),
    update: (_node: Node, row: MarkRow<Row>) => {
      seen.set(`${type}:${String(row.key)}`, row.values.y);
    },
  };
}

describe('chart-plugin / mark 组合', () => {
  it('两个子层同时存在，重复 render 不会互相清掉', () => {
    const { chart, layer } = composeChart(rows(12), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    expect(chart.children).toEqual(['bar', 'point']);
    expect(chart.nodesOf('bar').size).toBe(12);
    expect(chart.nodesOf('point').size).toBe(12);
    expect(layer.getQueue()).toHaveLength(24);

    const barNode = chart.nodesOf('bar').get('k0');
    const pointNode = chart.nodesOf('point').get('k0');

    chart.render();

    // 旧实现里 renderRows 开头会 clearSeries、renderSeries 开头会 clearRows，
    // 叠两个 mark 时后画的那个会把前一个的节点清空——这条断言就是钉住那件事
    expect(chart.nodesOf('bar').get('k0')).toBe(barNode);
    expect(chart.nodesOf('point').get('k0')).toBe(pointNode);
    expect(layer.getQueue()).toHaveLength(24);
  });

  it('逐行子层与系列子层共存，一轮不错一轮', () => {
    const { chart, layer } = composeChart(rows(12), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'line', id: 'line' },
      ],
    });

    expect(chart.nodesOf('bar').size).toBe(12);
    // 没有 series 通道时整张图一个系列，所以线只有一个节点
    expect(chart.seriesNodesOf('line').size).toBe(1);
    expect(layer.getQueue()).toHaveLength(13);

    chart.render();
    chart.render();

    expect(chart.nodesOf('bar').size).toBe(12);
    expect(chart.seriesNodesOf('line').size).toBe(1);
    expect(layer.getQueue()).toHaveLength(13);
  });

  it('节点名带子层前缀，同 key 不互相覆盖', () => {
    const { chart } = composeChart(rows(3), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    const bar = chart.nodesOf('bar').get('k1') as Node;
    const point = chart.nodesOf('point').get('k1') as Node;
    expect(bar).not.toBe(point);
    expect(bar.name).toBe('mark-bar-k1');
    expect(point.name).toBe('mark-point-k1');
  });

  it('子层各自的 join 独立：数据变少时两边各 exit 各的', () => {
    const { chart } = composeChart(rows(12), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    chart.setData(rows(10)).render();

    expect(chart.nodesOf('bar').size).toBe(10);
    expect(chart.nodesOf('point').size).toBe(10);
    expect(chart.lastJoinOf('bar').remove).toEqual(['k10', 'k11']);
    expect(chart.lastJoinOf('point').remove).toEqual(['k10', 'k11']);
  });

  it('子层可以各自绑字段：同一个通道名读到不同的值', () => {
    const seen = new Map<string, unknown>();
    const { chart } = composeChart(rows(3), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'rate', id: 'rate', encoding: { y: 'rate' } },
      ],
      marks: [recorder('bar', seen), recorder('rate', seen)],
    });

    expect(chart.nodesOf('bar').size).toBe(3);
    expect(chart.nodesOf('rate').size).toBe(3);
    expect(seen.get('bar:k1')).toBe(1);
    expect(seen.get('rate:k1')).toBe(10);
  });

  it('双轴：两个子层各自聚合自己的域，图级域不受影响', () => {
    const { chart } = composeChart(rows(12), {
      children: [
        {
          type: 'bar',
          id: 'bar',
          channels: { y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [domainRange(domain)[0], domainRange(domain)[1]], range: [100, 0] }) } },
        },
        {
          type: 'point',
          id: 'rate',
          channels: { y: { field: 'rate', baseline: 0, scale: (domain) => linearScale({ domain: [domainRange(domain)[0], domainRange(domain)[1]], range: [100, 0] }) } },
        },
      ],
    });

    expect(domainRange(chart.domainsOf('bar').y)).toEqual([0, 11]);
    expect(domainRange(chart.domainsOf('rate').y)).toEqual([0, 110]);
    // 图级仍是 y → v：子层覆盖不外溢
    expect(domainRange(chart.domains.y)).toEqual([0, 11]);
    expect(chart.scalesOf('bar').y).not.toBe(chart.scalesOf('rate').y);
    // 没写覆盖的通道仍然共用同一个标度对象
    expect(chart.scalesOf('bar').x).toBe(chart.scalesOf('rate').x);
  });

  it('removeMark 只摘掉自己，其余子层的节点引用不变', () => {
    const { chart, layer } = composeChart(rows(12), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    const keep = chart.nodesOf('point').get('k0');
    chart.removeMark('bar');

    expect(chart.children).toEqual(['point']);
    expect(chart.nodesOf('bar').size).toBe(0);
    expect(chart.nodesOf('point').get('k0')).toBe(keep);
    expect(layer.getQueue()).toHaveLength(12);
  });

  it('addMark 在 render 之前只登记不画；重名自动加序号', () => {
    const { chart, layer } = composeChart(rows(4), { children: [{ type: 'bar' }] });

    expect(chart.children).toEqual(['bar']);
    expect(chart.addMark({ type: 'point' })).toBe('point');
    expect(chart.addMark({ type: 'point' })).toBe('point#2');
    expect(layer.getQueue()).toHaveLength(4);

    chart.render();

    expect(chart.children).toEqual(['bar', 'point', 'point#2']);
    expect(chart.nodesOf('point').size).toBe(4);
    expect(chart.nodesOf('point#2').size).toBe(4);
    expect(layer.getQueue()).toHaveLength(12);
  });

  it('后声明的子层压在上面（绘制顺序 = 声明顺序）', () => {
    const { chart, layer } = composeChart(rows(3), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    const queue = layer.getQueue();
    expect(queue.indexOf(chart.nodesOf('bar').get('k1') as Node)).toBeLessThan(queue.indexOf(chart.nodesOf('point').get('k1') as Node));
  });

  it('只交换尾部两行时保留前缀、外部节点和节点身份', () => {
    const data = rows(4);
    const { app, chart, layer } = composeChart(data, { children: [{ type: 'bar' }] });
    const [a, b, c, d] = layer.getQueue();
    const other = Node.create('rect');
    layer.add(other, 3);
    layer.getQueue();
    chart.setData([data[0], data[1], data[3], data[2]]).render();
    expect(layer.getQueue().map((n) => n.uid)).toEqual([a, b, d, other, c].map((n) => n.uid));
    app.dispose();
  });

  it('重排时按当前行和系列顺序复用节点，保留淡出节点和外部节点的位置', () => {
    const data = rows(3);
    const { app, chart, layer } = composeChart(data, {
      children: [{ type: 'bar' }, { type: 'line', encoding: { series: 'm' } }],
      transition: { exit: { duration: 100 } },
    });
    const [a, b, c, lineA, lineB, lineC] = layer.getQueue();
    const other = Node.create('rect');
    layer.add(other, 1);
    const order = () => layer.getQueue().map((node) => node.uid);

    chart.setData([data[2], data[0]]).render();
    expect(order()).toEqual([c, other, b, a, lineC, lineB, lineA].map((node) => node.uid));

    // 淡出尚未结束就回到图中，恢复节点也要排到这一帧指定的位置。
    chart.setData([data[1], data[2], data[0]]).render();
    expect(order()).toEqual([b, other, c, a, lineB, lineC, lineA].map((node) => node.uid));
    app.dispose();
  });

  it('数据增删后仍然按声明顺序分组：晚进的柱不会盖到点上面', () => {
    const { chart, layer } = composeChart(rows(3), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    // 新增一行：这根柱是新节点，之前会被追加到末尾，压到所有 point 之上
    chart.setData(rows(4));
    chart.render();

    const queue = layer.getQueue();
    const barNew = chart.nodesOf('bar').get('k3') as Node;
    expect(queue.indexOf(barNew)).toBeLessThan(queue.indexOf(chart.nodesOf('point').get('k0') as Node));
    // 两个子层各自连续：先全部 bar，再全部 point
    expect(queue.map((node) => (node.name.startsWith('mark-bar-') ? 0 : 1))).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
  });

  it('删到只剩一行再长回来，顺序仍然不串', () => {
    const { chart, layer } = composeChart(rows(3), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    chart.setData(rows(1));
    chart.render();
    chart.setData(rows(3));
    chart.render();

    const ranks = layer.getQueue().map((node) => (node.name.startsWith('mark-bar-') ? 0 : 1));
    expect(ranks).toEqual([...ranks].sort());
  });

  it('插入位置按子层算：夹在中间的子层晚进也留在中间', () => {
    const { chart, layer } = composeChart(rows(2), {
      children: [
        { type: 'bar', id: 'bottom' },
        { type: 'point', id: 'middle' },
        { type: 'bar', id: 'top' },
      ],
    });

    chart.setData(rows(3));
    chart.render();

    const ranks = layer.getQueue().map((node) => (node.name.startsWith('mark-bottom-') ? 0 : node.name.startsWith('mark-middle-') ? 1 : 2));
    expect(ranks).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
  });

  it('不带 id 的 getter 仍取第一个子层：单 mark 的旧代码不用改', () => {
    const { chart } = composeChart(rows(5), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'point' },
      ],
    });

    expect(chart.nodes.size).toBe(5);
    expect(chart.nodes).toBe(chart.nodesOf('bar'));
    expect(chart.keys).toEqual(chart.keysOf('bar'));
    expect(chart.lastJoin).toBe(chart.lastJoinOf('bar'));
    // 系列节点只在系列子层上有，不带 id 时取第一个（bar 没有）
    expect(chart.seriesNodes.size).toBe(0);
  });

  it('子层各自的标度被搬进 mark 的上下文', () => {
    // 不写成 `let captured: MarkContext | null = null`：赋值发生在 mark 回调里，
    // 控制流分析看不到它执行过，会在断言处把变量窄成 `null`，取属性就变成 `never`
    const box: { ctx?: MarkContext } = {};
    const spy: MarkDefinition<Row> = {
      type: 'spy',
      create: () => Node.create('rect'),
      update: (_node: Node, _row: MarkRow<Row>, ctx: MarkContext) => {
        box.ctx = ctx;
      },
    };
    const { chart } = composeChart(rows(2), {
      children: [{ type: 'spy', id: 'spy', encoding: { y: 'rate' } }],
      marks: [spy],
    });

    expect(chart.nodesOf('spy').size).toBe(2);
    // encoding 只声明的字段覆盖：标度仍是图级那个工厂，但域跟着 rate 重算
    expect(box.ctx?.encoding.y).toBe('rate');
    expect(box.ctx?.baselines.y).toBe(0);
    expect((box.ctx?.scales.y.domain as number[]).slice()).toEqual([0, 10]);
  });
});
