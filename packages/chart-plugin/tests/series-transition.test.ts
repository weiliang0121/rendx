import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartFromSpec, chartPlugin, domainKeys, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { AreaShape, CurveShape, Node } from '@weiliang0121/rendx-engine';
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

interface Row {
  m: string;
  v: number;
  s?: string;
}

/**
 * 固定标度：数据一变域不动，插值出来的像素值才能逐值断言。
 *
 * 类别轴按 a / b / c 三档给死（100px，paddingInner 0）：中心分别在 16.667 / 50 / 83.333。
 * y 是线性的 [0,100] → [100,0]，所以值 v 的像素是 `100 - v`。
 */
function makeFixed(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => `${row.s ?? ''}/${row.m}`,
    channels: {
      x: { field: 'm', scale: bandScale({ domain: ['a', 'b', 'c'], range: [0, 100], paddingInner: 0 }) },
      y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
    },
    coord: cartesian(PLOT),
    markType: 'line',
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

/** 域跟着数据走：换数据就换布局，用来验证系列 mark 也吃 reflow */
function makeAuto(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100], paddingInner: 0 }) },
      // y 固定：只有 x 会重排，像素才好算
      y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
    },
    coord: cartesian(PLOT),
    markType: 'line',
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

/** 唯一的那个系列节点 */
function lineOf(chart: ReturnType<typeof makeFixed>['chart']): Node {
  const node = [...chart.seriesNodes.values()][0];
  if (!node) throw new Error('没有系列节点');
  return node;
}

/** 第一条（也是唯一一条）路径上的点，画布像素 */
function pointsOf(node: Node): number[][] {
  const segments = (node.shape as CurveShape).segments;
  if (segments.length === 0) return [];
  return segments[0].map(([x, y]) => [x, y]);
}

const ysOf = (node: Node): number[] => pointsOf(node).map(([, y]) => y);
const xsOf = (node: Node): number[] => pointsOf(node).map(([x]) => x);

describe('chart-plugin / 系列 mark 的数据过渡', () => {
  it.each(['point', 'band'] as const)('%s 标度上的数字类别直接切换，折线和面积只插值连续轴', (type) => {
    const data = (x: number, y: number) => [
      { x, y },
      { x: 5, y: 40 },
    ];
    const chart = chartFromSpec({
      data: data(1, 20),
      plot: PLOT,
      channels: { x: { field: 'x', scale: { type, domain: [1, 3, 5] } }, y: { field: 'y', scale: 'identity' } },
      children: [{ type: 'line' }, { type: 'area' }],
      transition: { update: { duration: 100, easing: 'linear' } },
    });
    const app = new App(PLOT);
    app.use(chart);
    const line = chart.seriesNodesOf('line').get('__all__')!;
    const area = chart.seriesNodesOf('area').get('__all__')!;
    chart.setData(data(3, 80)).render();
    for (const t of [0, 50, 100]) {
      app.advance(t);
      const point = [50, 20 + 0.6 * t];
      expect(pointsOf(line)[0]).toEqual(point);
      expect((area.shape as AreaShape).upperSegments[0][0]).toEqual(point);
    }
    app.dispose();
  });

  it('按帧采样时，起点和终点都省略的行仍可成为中间帧的极值', () => {
    const rows = (values: number[]) => values.map((y, i) => ({ x: i / 10, y }));
    const chart = chartFromSpec({
      data: rows([10, 100, 80, 30, 10]),
      plot: PLOT,
      channels: { x: { field: 'x', scale: 'identity' }, y: { field: 'y', scale: 'identity' } },
      mark: { type: 'line', options: { sampling: 'minmax' } },
      transition: { update: { duration: 100, easing: 'linear' } },
    });
    const app = new App(PLOT);
    app.use(chart);
    const node = [...chart.seriesNodes.values()][0];
    chart.setData(rows([10, 30, 80, 100, 10])).render();
    app.advance(0);
    expect(xsOf(node)).toEqual([0, 0.1, 0.4]);
    app.advance(50);
    expect(xsOf(node)).toEqual([0, 0.2, 0.4]);
    app.advance(100);
    expect(xsOf(node)).toEqual([0, 0.3, 0.4]);
    app.dispose();
  });

  it('折线：起步帧还是旧折线，中途是真实中间值，收尾到目标值', () => {
    const { app, chart } = makeFixed(
      [
        { m: 'a', v: 20 },
        { m: 'b', v: 40 },
      ],
      { transition: { update: { duration: 100, easing: 'linear' } } },
    );
    const node = lineOf(chart);
    expect(ysOf(node)).toEqual([80, 60]);

    chart.setData([
      { m: 'a', v: 80 },
      { m: 'b', v: 60 },
    ]);
    chart.render();
    // 若这一帧就写目标值，会先跳到新形状再插回去
    expect(ysOf(node)).toEqual([80, 60]);

    app.advance(0);
    expect(ysOf(node)).toEqual([80, 60]);

    app.advance(50);
    expect(ysOf(node)[0]).toBeCloseTo(50, 6);
    expect(ysOf(node)[1]).toBeCloseTo(50, 6);

    app.advance(100);
    expect(ysOf(node)[0]).toBeCloseTo(20, 6);
    expect(ysOf(node)[1]).toBeCloseTo(40, 6);
    expect(app.advance(150)).toBe(false);
  });

  it('新来的点直接画目标值，不借邻居的值；走了的点当场离开路径', () => {
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }], { transition: { update: { duration: 100, easing: 'linear' } } });
    const node = lineOf(chart);
    expect(ysOf(node)).toEqual([80]);

    // a 的值没变，只多一个 c：没有可插的值，也没有标度变化 → 一帧都不跑
    chart.setData([
      { m: 'a', v: 20 },
      { m: 'c', v: 70 },
    ]);
    chart.render();
    expect(ysOf(node)).toHaveLength(2);
    expect(ysOf(node)[0]).toBeCloseTo(80, 6);
    expect(ysOf(node)[1]).toBeCloseTo(30, 6);
    app.advance(0);
    expect(app.advance(50)).toBe(false);

    // 少一个点同理：路径当场变短，不做「长度插值」
    chart.setData([{ m: 'a', v: 20 }]);
    chart.render();
    expect(ysOf(node)).toEqual([80]);
  });

  it('有值在动时新点一起入场：动的点插值，新点从目标值起', () => {
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }], { transition: { update: { duration: 100, easing: 'linear' } } });
    const node = lineOf(chart);

    chart.setData([
      { m: 'a', v: 60 },
      { m: 'c', v: 70 },
    ]);
    chart.render();
    // a 还在旧高度上，c 已经是目标值（它没有过去）
    expect(ysOf(node)[0]).toBeCloseTo(80, 6);
    expect(ysOf(node)[1]).toBeCloseTo(30, 6);

    app.advance(0);
    app.advance(50);
    expect(ysOf(node)[0]).toBeCloseTo(60, 6);
    expect(ysOf(node)[1]).toBeCloseTo(30, 6);

    app.advance(100);
    expect(ysOf(node)[0]).toBeCloseTo(40, 6);
    expect(ysOf(node)[1]).toBeCloseTo(30, 6);
  });

  it('标度变了但值没变：折线跟着重排逐帧移动（系列也吃 reflow）', () => {
    const { app, chart } = makeAuto(
      [
        { m: 'a', v: 20 },
        { m: 'b', v: 40 },
      ],
      { transition: { update: { duration: 100, easing: 'linear' } } },
    );
    const node = lineOf(chart);
    // 两档：中心 25 / 75
    expect(xsOf(node)[0]).toBeCloseTo(25, 6);
    expect(xsOf(node)[1]).toBeCloseTo(75, 6);

    // 多一档：中心 16.667 / 50 / 83.333，值一个都没变
    chart.setData([
      { m: 'a', v: 20 },
      { m: 'b', v: 40 },
      { m: 'c', v: 60 },
    ]);
    chart.render();
    // 起步帧仍是旧布局：新点在新标度里没有位置，这一帧画不出来
    expect(xsOf(node)).toHaveLength(2);

    app.advance(0);
    app.advance(50);
    const mid = xsOf(node);
    expect(mid).toHaveLength(3);
    expect(mid[0]).toBeCloseTo((25 + 50 / 3) / 2, 6);
    expect(mid[1]).toBeCloseTo((75 + 50) / 2, 6);
    // c 只在新区间里有位置：两侧一边是 NaN，直接用有效的那一侧
    expect(mid[2]).toBeCloseTo(250 / 3, 6);

    app.advance(100);
    const end = xsOf(node);
    expect(end[0]).toBeCloseTo(50 / 3, 6);
    expect(end[1]).toBeCloseTo(50, 6);
    expect(end[2]).toBeCloseTo(250 / 3, 6);
  });

  it('过渡中途再换数据：从当前画到的位置接着走，不跳回去', () => {
    const { app, chart } = makeFixed([{ m: 'a', v: 20 }], { transition: { update: { duration: 100, easing: 'linear' } } });
    const node = lineOf(chart);

    chart.setData([{ m: 'a', v: 80 }]);
    chart.render();
    app.advance(0);
    app.advance(50);
    expect(ysOf(node)[0]).toBeCloseTo(50, 6);

    chart.setData([{ m: 'a', v: 100 }]);
    chart.render();
    // 重新出发的那一帧画的是「现在到哪」，不是上一轮的目标
    expect(ysOf(node)[0]).toBeCloseTo(50, 6);

    app.advance(100);
    expect(ysOf(node)[0]).toBeCloseTo(50, 6);
    app.advance(150);
    expect(ysOf(node)[0]).toBeCloseTo(25, 6);
    app.advance(200);
    expect(ysOf(node)[0]).toBeCloseTo(0, 6);
  });

  it('整条线走了再回来：从目标值开始，不从上次的值补间', () => {
    const { app, chart } = makeFixed(
      [
        { m: 'a', v: 20, s: 'one' },
        { m: 'a', v: 90, s: 'two' },
      ],
      {
        channels: {
          x: { field: 'm', scale: bandScale({ domain: ['a', 'b', 'c'], range: [0, 100], paddingInner: 0 }) },
          y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
          s: { field: 's' },
        },
        series: 's',
        transition: { update: { duration: 100, easing: 'linear' } },
      },
    );
    expect(chart.seriesNodes.size).toBe(2);

    // 去掉 one 这条线：没有 exit 过渡，节点立刻销毁，逐点值一起丢掉
    chart.setData([{ m: 'a', v: 90, s: 'two' }]);
    chart.render();
    expect(chart.seriesNodes.size).toBe(1);

    chart.setData([
      { m: 'a', v: 90, s: 'two' },
      { m: 'a', v: 30, s: 'one' },
    ]);
    chart.render();
    const back = chart.seriesNodes.get('one');
    if (!back) throw new Error('one 没回来');
    expect(ysOf(back)[0]).toBeCloseTo(70, 6);
    app.advance(0);
    expect(app.advance(50)).toBe(false);
  });

  it('面积 mark 同一条路径：起步帧是旧形状', () => {
    const { app, chart } = makeFixed(
      [
        { m: 'a', v: 20 },
        { m: 'b', v: 40 },
      ],
      { markType: 'area', transition: { update: { duration: 100, easing: 'linear' } } },
    );
    const node = lineOf(chart);
    const upper = (): number[] => (node.shape as AreaShape).upperSegments[0].map(([, y]) => y);
    expect(upper()).toEqual([80, 60]);

    chart.setData([
      { m: 'a', v: 40 },
      { m: 'b', v: 40 },
    ]);
    chart.render();
    expect(upper()).toEqual([80, 60]);

    app.advance(0);
    app.advance(50);
    expect(upper()[0]).toBeCloseTo(70, 6);
    app.advance(100);
    expect(upper()[0]).toBeCloseTo(60, 6);
  });
});
