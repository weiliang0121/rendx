import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, guideTicks, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Node, RectShape } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  // guide 会真的走一遍 draw：画线要 Path2D，happy-dom 没有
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

/** 值恒等于「第几个 × 10」：换长度时同一个 key 的值不变，几何变化全部来自标度 */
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
    guides: [
      { type: 'grid', axis: 'y', tick: { interval: 20 } },
      // 轴带厚度是给定的常量：不给就是默认 28
      { type: 'axis', axis: 'y', size: 30, tick: { interval: 20 } },
    ],
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

/** 这几个辅助函数只读 guideNodes：按结构取参数，ChartPlugin<Pair> 也能传进来 */
type GuideSource = { readonly guideNodes: ReadonlyMap<string, Node> };

function nodeOf(chart: GuideSource, id: string): Node {
  const node = chart.guideNodes.get(id);
  if (!node) throw new Error(`没有 guide 节点 ${id}`);
  return node;
}

/** 刻度标签的像素 y：轴在左边，标签的 y 就是刻度的 y */
const labelY = (chart: GuideSource, id: string): number => (nodeOf(chart, id).shape as unknown as { y: number }).y;

/** 网格线是横向的：一条线的 y 就是刻度位置 */
const gridY = (chart: GuideSource, id: string): number => (nodeOf(chart, id).shape as unknown as { y1: number }).y1;

const opacityOf = (node: Node | undefined): unknown => node?.attrs.get('opacity');

describe('chart-plugin / 重排时 guides 跟着插值', () => {
  it('刻度与柱高用同一套混合标度：起步帧不动、中途一半、收尾落到新位置', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100, easing: 'linear' } } });
    const bar = chart.nodesOf().get('a') as Node;
    // 域 [0,20]，`20` 这条刻度在 plot 顶端；柱子 10 高一半
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(0, 6);
    expect((bar.shape as RectShape).height).toBeCloseTo(50, 6);

    chart.setData(rows(['a', 'b', 'c', 'd'])).render();

    // 起步帧：轴不许抢在柱子前面跳到新位置，否则第一帧就是一张错图
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(0, 6);
    expect(gridY(chart, 'grid:line:1')).toBeCloseTo(0, 6);
    expect((bar.shape as RectShape).height).toBeCloseTo(50, 6);

    app.advance(0);
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(0, 6);

    // 域 [0,20] → [0,40]：`20` 从 0 走到 50，一半就是 25
    app.advance(50);
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(25, 5);
    expect(gridY(chart, 'grid:line:1')).toBeCloseTo(25, 5);
    // 柱子同步：10 在旧域里 50 高、新域里 25 高，半程 37.5
    expect((bar.shape as RectShape).height).toBeCloseTo(37.5, 5);

    app.advance(100);
    expect(chart.reflowing).toBe(false);
    // 收尾精确落在「新数据直接渲染」的结果上
    const fresh = makeChart(rows(['a', 'b', 'c', 'd']));
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(labelY(fresh.chart, 'axis-y:label:1'), 6);
    expect((bar.shape as RectShape).height).toBeCloseTo((nodeOfRect(fresh.chart, 'a').shape as RectShape).height, 6);
  });

  it('guide 节点按 id 复用：每帧重算不会重建刻度标签', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100, easing: 'linear' } } });
    const label = nodeOf(chart, 'axis-y:label:0');
    const grid = nodeOf(chart, 'grid:line:0');

    chart.setData(rows(['a', 'b', 'c', 'd'])).render();
    app.advance(0);
    app.advance(50);
    app.advance(80);

    expect(chart.guideNodes.get('axis-y:label:0')).toBe(label);
    expect(chart.guideNodes.get('grid:line:0')).toBe(grid);
  });

  it('默认就是 follow：不写 reflow 也插值', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100, easing: 'linear' } } });
    chart.setData(rows(['a', 'b', 'c', 'd'])).render();
    app.advance(0);
    app.advance(50);
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(25, 5);
    expect(chart.reflowing).toBe(true);
  });

  it('freeze：guide 当场落到新位置，不留帧', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100, easing: 'linear' }, reflow: 'freeze' } });
    chart.setData(rows(['a', 'b', 'c', 'd'])).render();

    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(50, 6);
    expect(chart.reflowing).toBe(false);
    app.advance(0);
    expect(app.advance(16)).toBe(false);
  });

  it('新域多出来的刻度：滑进轴长才出现，越界不挤掉别人的 id', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100, easing: 'linear' } } });
    chart.setData(rows(['a', 'b', 'c', 'd'])).render();

    // 值 40 只在新域里有意义：起步时它被外推到轴外（负坐标），画出来就是悬在图上方的数字
    expect(chart.guideNodes.has('axis-y:label:2')).toBe(false);
    // 越界也不改名：值 20 仍然是 label:1
    expect(labelY(chart, 'axis-y:label:1')).toBeCloseTo(0, 6);

    app.advance(0);
    app.advance(50);
    // 中途 40 在 -50（旧 -100 与新 0 的中点），仍在轴外
    expect(chart.guideNodes.has('axis-y:label:2')).toBe(false);

    app.advance(100);
    // 滑到轴端那一帧才出现，位置正好是顶端
    expect(chart.guideNodes.has('axis-y:label:2')).toBe(true);
    expect(labelY(chart, 'axis-y:label:2')).toBeCloseTo(0, 6);
  });

  it('guideTicks：轴长之外的刻度丢掉，下标仍按完整刻度表算', () => {
    const scale = linearScale({ domain: [0, 100], range: [100, 0] });
    // 150 落在域外 → 位置 -50，画不出来
    const ticks = guideTicks(scale, 100, { values: [0, 50, 100, 150] });
    expect(ticks.map((tick) => tick.value)).toEqual([0, 50, 100]);
    expect(ticks.map((tick) => tick.index)).toEqual([0, 1, 2]);
  });

  it('子层自己的轴（child）跟子层标度走：起步等于旧图、收尾等于新图', () => {
    interface Pair {
      m: string;
      v: number;
      r: number;
    }
    const pairs = (n: number): Pair[] => Array.from({ length: n }, (_, i) => ({ m: String.fromCharCode(97 + i), v: (i + 1) * 10, r: (i + 1) * 100 }));

    function makeDual(data: readonly Pair[]) {
      const app = new App({ width: 240, height: 200 });
      const chart = chartPlugin<Pair>({
        data,
        key: (row) => row.m,
        channels: {
          x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
          y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
        },
        children: [
          { type: 'bar', id: 'bar' },
          {
            type: 'line',
            id: 'rate',
            // 右轴自己的域：跟着 r 走，长度一变就重排
            channels: { y: { field: 'r', scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) } },
          },
        ],
        // 右侧留白归调用方：这里 plot 已经扣掉了轴带
        coord: cartesian(PLOT),
        // 刻度值写死：换数据时同一个下标仍然是同一个值，插值才有可比的中点
        guides: [{ type: 'axis', id: 'right', axis: 'y', side: 'right', child: 'rate', size: 30, tick: { values: [100] } }],
        transition: { update: { duration: 100, easing: 'linear' } },
      });
      app.use(chart);
      return { app, chart };
    }

    const before = makeDual(pairs(2));
    const after = makeDual(pairs(4));
    const anim = makeDual(pairs(2));

    anim.chart.setData(pairs(4)).render();

    // 起步帧与「老数据直接渲染」逐值相等
    expect(labelY(anim.chart, 'right:label:0')).toBeCloseTo(labelY(before.chart, 'right:label:0'), 6);
    // 中途既不是旧值也不是新值：真的在插
    const midBefore = labelY(before.chart, 'right:label:0');
    const midAfter = labelY(after.chart, 'right:label:0');
    anim.app.advance(0);
    anim.app.advance(50);
    const mid = labelY(anim.chart, 'right:label:0');
    expect(mid).toBeCloseTo((midBefore + midAfter) / 2, 5);
    // 收尾与「新数据直接渲染」逐值相等
    anim.app.advance(100);
    expect(labelY(anim.chart, 'right:label:0')).toBeCloseTo(midAfter, 6);
  });
});

describe('chart-plugin / guide 的进入与退出', () => {
  it('配了 enter：guide 与 mark 一起淡入，淡完把 opacity 摘掉', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { enter: { duration: 100, easing: 'linear' } } });
    const label = nodeOf(chart, 'axis-y:label:0');

    expect(opacityOf(label)).toBe(0);
    app.advance(0);
    app.advance(50);
    expect(opacityOf(label)).toBeCloseTo(0.5, 6);
    app.advance(100);
    // 收尾还原：内置 guide 本来就不写这个属性
    expect(opacityOf(label)).toBeUndefined();
  });

  it('配了 exit：多出来的刻度淡完才摘，中途仍在图上', () => {
    const { app, chart } = makeChart(rows(['a', 'b', 'c', 'd']), { transition: { exit: { duration: 100, easing: 'linear' } } });
    const extra = nodeOf(chart, 'axis-y:label:2');
    expect(opacityOf(extra)).toBeUndefined();

    // 域 [0,40] → [0,20]：值 40 那条刻度没有了
    chart.setData(rows(['a', 'b'])).render();

    expect(chart.guideNodes.get('axis-y:label:2')).toBe(extra);
    expect(opacityOf(extra)).toBeCloseTo(1, 6);
    app.advance(0);
    app.advance(50);
    expect(opacityOf(extra)).toBeCloseTo(0.5, 6);
    // 淡的过程中还能被同一个 id 抢回来（另见下一条）
    app.advance(100);
    expect(chart.guideNodes.has('axis-y:label:2')).toBe(false);
  });

  it('淡出没画完，同一个 id 又回来了：复用原节点，从当前不透明度接着淡入', () => {
    const { app, chart } = makeChart(rows(['a', 'b', 'c', 'd']), { transition: { enter: { duration: 100, easing: 'linear' }, exit: { duration: 100, easing: 'linear' } } });
    const extra = nodeOf(chart, 'axis-y:label:2');

    // 先把进入的淡入走完，否则退场是从 0 开始淡，看不出复活的区别
    app.advance(0);
    app.advance(100);
    expect(opacityOf(extra)).toBeUndefined();

    chart.setData(rows(['a', 'b'])).render();
    app.advance(200);
    app.advance(250);
    expect(opacityOf(extra)).toBeCloseTo(0.5, 6);

    // 同一个 id 又回来了：节点身份不变，从 0.5 接着淡回去，而不是先闪成 0
    chart.setData(rows(['a', 'b', 'c', 'd'])).render();
    expect(chart.guideNodes.get('axis-y:label:2')).toBe(extra);
    expect(opacityOf(extra)).toBeCloseTo(0.5, 6);

    app.advance(300);
    app.advance(350);
    expect(opacityOf(extra)).toBeCloseTo(0.75, 6);
    app.advance(400);
    expect(opacityOf(extra)).toBeUndefined();
    expect(chart.guideNodes.get('axis-y:label:2')).toBe(extra);
  });

  it('不配 transition：guide 立刻增删，不留过渡', () => {
    const { app, chart } = makeChart(rows(['a', 'b', 'c', 'd']));
    expect(chart.guideNodes.has('axis-y:label:2')).toBe(true);

    chart.setData(rows(['a', 'b'])).render();
    expect(chart.guideNodes.has('axis-y:label:2')).toBe(false);
    app.advance(0);
    expect(app.advance(16)).toBe(false);
  });
});

/** 从标记层里按 key 取节点：上面几处要用「另一张图」的柱子做对照 */
function nodeOfRect(chart: ReturnType<typeof makeChart>['chart'], key: string): Node {
  const node = chart.nodesOf().get(key);
  if (!node) throw new Error(`没有 key=${key} 的节点`);
  return node;
}
