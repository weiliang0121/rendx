import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, createLineMark, domainKeys, domainRange, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { RectShape } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions, MarkDefinition, SeriesMarkDefinition } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  // 过渡测试会真的走一遍 draw：画路径要 Path2D，happy-dom 没有
  vi.stubGlobal('Path2D', class Path2DStub {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

interface Row {
  m: string;
  v: number;
}

const rows = (keys: readonly string[]): Row[] => keys.map((m, i) => ({ m, v: (i + 1) * 10 }));

function makeChart(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
      y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
    },
    coord: cartesian(PLOT),
    ...options,
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks);
  if (!layer) throw new Error('marks 层没建出来');
  return { app, chart, layer };
}

/** 节点当前的 opacity；过渡收尾后这个属性会被删掉，所以可能是 undefined */
function opacityOf(node: Node | undefined): unknown {
  return node?.attrs.get('opacity');
}

function nodeOf(chart: ReturnType<typeof makeChart>['chart'], key: string): Node {
  const node = chart.nodesOf().get(key);
  if (!node) throw new Error(`没有 key=${key} 的节点`);
  return node;
}

describe('chart-plugin / enter、exit 过渡', () => {
  it('不配 transition：节点直接全不透明，也没有过渡要推进', () => {
    const { app, chart, layer } = makeChart(rows(['a', 'b']));

    expect(opacityOf(nodeOf(chart, 'a'))).toBeUndefined();
    expect(chart.transitioning).toBe(0);
    expect(layer.children).toHaveLength(2);
    // 没有过渡时 advance 只做常规推进：首帧画掉脏层后就不再要求下一帧
    app.advance(16);
    expect(app.advance(32)).toBe(false);
  });

  it('enter：建节点那一帧就是 from，逐帧走到 1，收尾把属性删掉', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { enter: { duration: 100 } } });
    const node = nodeOf(chart, 'a');

    // 若等到第一帧才置 0，中间会先以全不透明闪一下
    expect(opacityOf(node)).toBe(0);
    expect(chart.transitioning).toBe(2);

    app.advance(0);
    expect(opacityOf(node)).toBe(0);

    app.advance(50);
    expect(opacityOf(node)).toBeCloseTo(0.5, 6);

    app.advance(100);
    // 还原成「没有这个属性」，而不是留一个 opacity: 1
    expect(opacityOf(node)).toBeUndefined();
    expect(chart.transitioning).toBe(0);
  });

  it('缓动名走 rendx-ease，不认识的名字退回 linear', () => {
    const eased = makeChart(rows(['a']), { transition: { enter: { duration: 100, easing: 'outQuad' } } });
    eased.app.advance(0);
    eased.app.advance(50);
    // outQuad(0.5) = 0.5 * (2 - 0.5) = 0.75
    expect(opacityOf(nodeOf(eased.chart, 'a'))).toBeCloseTo(0.75, 6);

    const fallback = makeChart(rows(['a']), { transition: { enter: { duration: 100, easing: '不存在的缓动' } } });
    fallback.app.advance(0);
    fallback.app.advance(50);
    expect(opacityOf(nodeOf(fallback.chart, 'a'))).toBeCloseTo(0.5, 6);
  });

  it('exit → remove：先留在层上淡出，淡完才摘掉并销毁', () => {
    const { app, chart, layer } = makeChart(rows(['a', 'b', 'c']), { transition: { exit: { duration: 100 } } });
    const leaving = nodeOf(chart, 'c');

    chart.setData(rows(['a', 'b']));
    chart.render();

    // 已经从节点表里删掉（数据没了），但还在层上淡出
    expect(chart.nodesOf().has('c')).toBe(false);
    expect(layer.children).toContain(leaving);

    app.advance(0);
    expect(opacityOf(leaving)).toBe(1);

    app.advance(50);
    expect(opacityOf(leaving)).toBeCloseTo(0.5, 6);
    expect(layer.children).toContain(leaving);

    app.advance(100);
    expect(layer.children).not.toContain(leaving);
    expect(chart.transitioning).toBe(0);
  });

  it('exit → park：淡完摘下来，但节点留在池里，opacity 还原', () => {
    const { app, chart, layer } = makeChart(rows(['a', 'b', 'c']), { window: {}, transition: { exit: { duration: 100 } } });
    const parked = nodeOf(chart, 'c');

    // 换个只看 a、b 的类别标度：c 出窗但数据还在 → park
    chart.setScales({ x: bandScale({ domain: ['a', 'b'], range: [0, 100] }) });
    chart.render();

    expect(chart.nodesOf().has('c')).toBe(true);
    expect(layer.children).toContain(parked);

    app.advance(0);
    app.advance(100);

    expect(layer.children).not.toContain(parked);
    // 池里还在：下次回到窗口内直接复用这个节点
    expect(chart.nodesOf().get('c')).toBe(parked);
    // 不回池前把 opacity 还原，否则复用时是个透明节点
    expect(opacityOf(parked)).toBeUndefined();
  });

  it('淡出没完就同 key 回来：复活同一个节点，从当前不透明度接着淡入', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), {
      transition: { enter: { duration: 100 }, exit: { duration: 100 } },
    });
    const node = nodeOf(chart, 'b');
    app.advance(0);
    app.advance(100);

    chart.setData(rows(['a']));
    chart.render();
    app.advance(200);
    app.advance(250);
    expect(opacityOf(node)).toBeCloseTo(0.5, 6);

    chart.setData(rows(['a', 'b']));
    chart.render();

    // 节点身份不变：换一个节点，命中与池里的旧引用都会错位
    expect(chart.nodesOf().get('b')).toBe(node);
    // 从 0.5 接着淡，不是先跳回 0 再淡入
    expect(opacityOf(node)).toBeCloseTo(0.5, 6);

    app.advance(300);
    app.advance(400);
    expect(opacityOf(node)).toBeUndefined();
    expect(chart.transitioning).toBe(0);
  });

  it('stagger：同一批按顺序延迟，先起的先动', () => {
    const { app, chart } = makeChart(rows(['a', 'b', 'c']), { transition: { enter: { duration: 100 }, stagger: 20 } });
    const a = nodeOf(chart, 'a');
    const b = nodeOf(chart, 'b');
    const c = nodeOf(chart, 'c');

    app.advance(0);
    app.advance(30);

    expect(opacityOf(a)).toBeCloseTo(0.3, 6);
    expect(opacityOf(b)).toBeCloseTo(0.1, 6);
    expect(opacityOf(c)).toBe(0);

    app.advance(120);
    // (120 - 40) / 100
    expect(opacityOf(c)).toBeCloseTo(0.8, 6);
  });

  it('淡出中的柱不会把新节点挤到线上面', () => {
    // 折线是系列 mark（一个节点装一整组行），类型要用 SeriesMarkDefinition
    const trend: SeriesMarkDefinition<Row> = { ...createLineMark<Row>({ stroke: '#d9480f' }), type: 'trend' };
    const { app, chart, layer } = makeChart(rows(['a', 'b', 'c']), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'trend', id: 'line' },
      ],
      marks: [trend],
      transition: { exit: { duration: 100 } },
    });

    const line = chart.seriesNodesOf('line').get('__all__');
    expect(line).toBeDefined();
    if (!line) return;

    // c 淡出、d 淡入同时发生
    chart.setData(rows(['a', 'b']));
    chart.render();
    chart.setData(rows(['a', 'b', 'd']));
    chart.render();

    const d = nodeOf(chart, 'd');
    const fading = [...layer.children].filter((child) => child !== line);

    // 线仍然是最后一个孩子：淡出节点要是丢了 rank，新柱会被追加到层末尾、压到线上
    expect(layer.children[layer.children.length - 1]).toBe(line);
    expect(layer.children.indexOf(d)).toBeLessThan(layer.children.indexOf(line));
    expect(fading.length).toBeGreaterThan(0);
    expect(chart.transitioning).toBeGreaterThan(0);

    app.advance(0);
    app.advance(100);
    expect(layer.children[layer.children.length - 1]).toBe(line);
  });

  it('dispose 之后不再推进过渡', () => {
    const { app, chart } = makeChart(rows(['a']), { transition: { enter: { duration: 100 } } });
    chart.dispose();

    expect(chart.transitioning).toBe(0);
    expect(() => app.advance(50)).not.toThrow();
    expect(chart.transitioning).toBe(0);
  });
});

describe('chart-plugin / 数据变化（update 过渡）', () => {
  /** 固定域：数据变了标度不动，插值出来的像素值才可断言 */
  function makeFixed(data: readonly Row[], options: ChartPluginOptions<Row> = {}, key: (row: Row, index: number) => string = (row) => row.m) {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data,
      key,
      channels: {
        x: { field: 'm', scale: bandScale({ domain: ['a', 'b'], range: [0, 100], paddingInner: 0 }) },
        y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
      },
      coord: cartesian(PLOT),
      ...options,
    });
    app.use(chart);
    return { app, chart };
  }

  const heightOf = (node: Node): number => (node.shape as RectShape).height;

  it('不配 update：数据一变，几何立刻是目标值', () => {
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }]);
    const node = nodeOf(chart, 'a');
    expect(heightOf(node)).toBe(20);

    chart.setData([{ m: 'a', v: 80 }]);
    chart.render();

    expect(heightOf(node)).toBe(80);
    // 没有在跑的过渡：这一帧之后不再要求下一帧
    app.advance(0);
    expect(app.advance(50)).toBe(false);
  });

  it('配了 update：起步帧还是旧高度，中途是真实中间值，收尾到目标值', () => {
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }], { transition: { update: { duration: 100, easing: 'linear' } } });
    const node = nodeOf(chart, 'a');

    chart.setData([{ m: 'a', v: 80 }]);
    chart.render();
    // 若这一帧就写 80，会先闪一下新高度再回到 20 重新长
    expect(heightOf(node)).toBe(20);

    app.advance(0);
    expect(heightOf(node)).toBe(20);

    app.advance(50);
    expect(heightOf(node)).toBeCloseTo(50, 6);

    app.advance(100);
    expect(heightOf(node)).toBe(80);
    expect(app.advance(150)).toBe(false);
  });

  it('只插值数值通道：同一 key 的类别字段直接是新值', () => {
    const seen: Array<Record<string, unknown>> = [];
    const probe: MarkDefinition<Row> = {
      type: 'probe',
      create: () => Node.create('rect', { fill: '#000' }),
      update(_node, row) {
        seen.push({ ...row.values });
      },
    };
    // key 按下标：数据换行时身份不变，类别字段（字符串）跟着变
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }], { marks: [probe], markType: 'probe', transition: { update: { duration: 100, easing: 'linear' } } }, (_row, index) => String(index));

    chart.setData([{ m: 'b', v: 80 }]);
    chart.render();
    app.advance(0);
    app.advance(50);

    const last = seen[seen.length - 1];
    expect(last.x).toBe('b'); // 字符串没有中间态，直接用目标值
    expect(last.y).toBeCloseTo(50, 6);
  });

  it('出场之后回来：从目标值开始，不从上次的值补间', () => {
    const { app, chart } = makeFixed(
      [
        { m: 'a', v: 20 },
        { m: 'b', v: 30 },
      ],
      {
        transition: { exit: { duration: 100 }, update: { duration: 100, easing: 'linear' } },
      },
    );

    chart.setData([{ m: 'a', v: 20 }]);
    chart.render();
    app.advance(0);
    app.advance(100);

    chart.setData([
      { m: 'a', v: 20 },
      { m: 'b', v: 90 },
    ]);
    chart.render();
    // 上一个节点已经销毁、值是新的：没有旧值可插
    expect(heightOf(nodeOf(chart, 'b'))).toBe(90);
  });

  it('过渡中途再换数据：从当前高度接着走，不跳回去', () => {
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }], { transition: { update: { duration: 100, easing: 'linear' } } });
    const node = nodeOf(chart, 'a');

    chart.setData([{ m: 'a', v: 80 }]);
    chart.render();
    app.advance(0);
    app.advance(50);
    expect(heightOf(node)).toBeCloseTo(50, 6);

    chart.setData([{ m: 'a', v: 100 }]);
    chart.render();
    // 重新出发的那一帧画的是「现在到哪」，不是上一轮的目标 80
    expect(heightOf(node)).toBeCloseTo(50, 6);

    app.advance(100);
    expect(heightOf(node)).toBeCloseTo(50, 6);
    app.advance(150);
    expect(heightOf(node)).toBeCloseTo(75, 6);
    app.advance(200);
    expect(heightOf(node)).toBe(100);
  });
});
