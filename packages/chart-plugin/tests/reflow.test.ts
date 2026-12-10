import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, domainKeys, domainRange, linearScale } from '../src/main';
import { lerpScale, lerpScales } from '../src/scale/lerp';
import { installMockCanvas } from './helpers/canvas';

import type { Node, RectShape } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  // 重排测试会真的走一遍 draw：画路径要 Path2D，happy-dom 没有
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

/** 值恒等于「第几个 × 10」：换长度时同一个 key 的通道值不变，几何变化全部来自标度 */
const rows = (keys: readonly string[]): Row[] => keys.map((m, i) => ({ m, v: (i + 1) * 10 }));

function makeChart(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      // 两个标度都是工厂：域跟着数据走，长度一变 x 带宽与 y 上界一起变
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

function nodeOf(chart: ReturnType<typeof makeChart>['chart'], key: string): Node {
  const node = chart.nodesOf().get(key);
  if (!node) throw new Error(`没有 key=${key} 的节点`);
  return node;
}

const rectOf = (node: Node): RectShape => node.shape as RectShape;

describe('chart-plugin / 重排（标度变了）', () => {
  it('freeze：域一变几何当场跳，没有待推进的帧', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100 }, reflow: 'freeze' } });
    const node = nodeOf(chart, 'a');
    expect(rectOf(node).width).toBeCloseTo(50, 6);

    chart.setData(rows(['a', 'b', 'c', 'd'])).render();

    // 域一变就重排：宽度、高度、位置一帧到位，不问值变没变
    expect(rectOf(node).width).toBeCloseTo(25, 6);
    expect(rectOf(node).height).toBeCloseTo(25, 6);
    // 首帧只把脏层画掉，第二步才说明「没有过渡要继续」
    app.advance(0);
    expect(app.advance(16)).toBe(false);
  });

  it('follow：起步帧是上一帧画面，中途插值，收尾与新数据直接渲染的几何一致', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { update: { duration: 100, easing: 'linear' }, reflow: 'follow' } });
    const node = nodeOf(chart, 'a');
    const before = { ...rectOf(node) };
    expect(before.width).toBeCloseTo(50, 6);

    chart.setData(rows(['a', 'b', 'c', 'd'])).render();

    // 起步帧用旧标度画：否则第一帧先跳到新布局，再插回旧位置，看起来像闪了一下
    expect(rectOf(node).width).toBeCloseTo(before.width, 6);
    expect(rectOf(node).height).toBeCloseTo(before.height, 6);
    expect(rectOf(node).x).toBeCloseTo(before.x, 6);

    // 值没变（还是 10）也照样插：这条走的是映射，不是 `fields`
    app.advance(0);
    expect(rectOf(node).width).toBeCloseTo(before.width, 6);
    app.advance(50);
    expect(rectOf(node).width).toBeCloseTo(37.5, 5);
    expect(rectOf(node).height).toBeCloseTo(37.5, 5);

    app.advance(100);
    // 收尾必须精确落在「新数据直接渲染」的结果上，不能差一点点
    const fresh = makeChart(rows(['a', 'b', 'c', 'd']));
    const target = rectOf(nodeOf(fresh.chart, 'a'));
    expect(rectOf(node).width).toBeCloseTo(target.width, 6);
    expect(rectOf(node).height).toBeCloseTo(target.height, 6);
    expect(rectOf(node).x).toBeCloseTo(target.x, 6);
  });

  it('follow 但 update 没配时长：退回瞬移，不建过渡', () => {
    const { app, chart } = makeChart(rows(['a', 'b']), { transition: { reflow: 'follow' } });
    const node = nodeOf(chart, 'a');

    chart.setData(rows(['a', 'b', 'c', 'd'])).render();

    expect(rectOf(node).width).toBeCloseTo(25, 6);
    app.advance(0);
    expect(app.advance(16)).toBe(false);
  });

  it('exitOnReflow 默认 fade：离场的柱子留在层上淡出', () => {
    const { app, chart, layer } = makeChart(rows(['a', 'b', 'c', 'd']), { transition: { exit: { duration: 100 } } });
    const leaving = nodeOf(chart, 'd');

    chart.setData(rows(['a', 'b'])).render();

    expect(layer.children.includes(leaving)).toBe(true);
    expect(chart.transitioning).toBe(2);
    expect(rectOf(leaving).width).toBeCloseTo(25, 6);

    // 淡完才摘
    app.advance(0);
    app.advance(100);
    expect(layer.children.includes(leaving)).toBe(false);
  });

  it('exitOnReflow: remove：重排那一帧直接摘掉，不留幽灵柱', () => {
    const { app, chart, layer } = makeChart(rows(['a', 'b', 'c', 'd']), { transition: { exit: { duration: 100 }, exitOnReflow: 'remove' } });
    const leaving = nodeOf(chart, 'd');

    chart.setData(rows(['a', 'b'])).render();

    expect(layer.children.includes(leaving)).toBe(false);
    expect(chart.transitioning).toBe(0);
    app.advance(0);
    expect(app.advance(16)).toBe(false);
  });

  it('标度没变（传实例）时 exitOnReflow 不生效：域没重排就照常淡出', () => {
    const { app, chart, layer } = makeChart(rows(['a', 'b', 'c']), {
      channels: {
        x: { field: 'm', scale: bandScale({ domain: ['a', 'b', 'c'], range: [0, 100] }) },
        y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
      },
      transition: { exit: { duration: 100 }, exitOnReflow: 'remove' },
    });
    const leaving = nodeOf(chart, 'c');

    chart.setData(rows(['a', 'b'])).render();

    // 域定死了，几何没有重排：`remove` 只管重排那一帧，这里仍按 exit 淡出
    expect(layer.children.includes(leaving)).toBe(true);
    expect(chart.transitioning).toBe(1);
    app.advance(0);
    app.advance(100);
    expect(layer.children.includes(leaving)).toBe(false);
  });
});

describe('chart-plugin / lerpScale', () => {
  const wide = bandScale({ domain: ['a', 'b'], range: [0, 100], paddingInner: 0 });
  const dense = bandScale({ domain: ['a', 'b', 'c', 'd'], range: [0, 100], paddingInner: 0 });

  it('类别标度：位置与带宽都按 t 插值，域报新的', () => {
    const mid = lerpScale(wide, dense, 0.5);

    expect(mid.map('a')).toBeCloseTo((wide.map('a') + dense.map('a')) / 2, 6);
    expect(mid.bandwidth?.()).toBeCloseTo(((wide.bandwidth?.() ?? 0) + (dense.bandwidth?.() ?? 0)) / 2, 6);
    expect(mid.domain).toEqual(dense.domain);
    // 端点直接返回原标度：不必再造一份等价的
    expect(lerpScale(wide, dense, 0)).toBe(wide);
    expect(lerpScale(wide, dense, 1)).toBe(dense);
  });

  it('一边查不到这个 key 时用另一边顶上，不产生 NaN', () => {
    const mid = lerpScale(wide, dense, 0.5);
    expect(Number.isFinite(mid.map('zzz'))).toBe(false);

    const shrunk = bandScale({ domain: ['b'], range: [0, 100] });
    const half = lerpScale(wide, shrunk, 0.5);
    // 'a' 只在旧域里：位置保持旧值，不会因为新域没有它就消失
    expect(half.map('a')).toBeCloseTo(wide.map('a'), 6);
  });

  it('连续标度插的是像素位置，且不会凭空长出 bandwidth', () => {
    const from = linearScale({ domain: [0, 10], range: [100, 0] });
    const to = linearScale({ domain: [0, 20], range: [100, 0] });
    const mid = lerpScale(from, to, 0.5);

    expect(mid.map(10)).toBeCloseTo((from.map(10) + to.map(10)) / 2, 6);
    expect(mid.bandwidth).toBeUndefined();
    expect(mid.kind).toBe('continuous');
    // 反解交给新标度：插值只是为了画，语义上已经切过去了
    expect(mid.invert(50)).toBe(to.invert(50));
  });

  it('lerpScales 按通道名取并集', () => {
    const mixed = lerpScales({ x: wide }, { x: dense, y: linearScale({ domain: [0, 1], range: [0, 100] }) }, 0.5);
    expect(Object.keys(mixed).sort()).toEqual(['x', 'y']);
    expect(mixed.y.domain).toEqual([0, 1]);
  });
});
