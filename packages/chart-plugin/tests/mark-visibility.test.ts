import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, createArcMark, createPointMark, domainKeys, domainRange, linearScale, polar } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { AreaShape, CircleShape, CurveShape, Layer, Node, PathShape, RectShape } from '@weiliang0121/rendx-engine';
import type { ArcMarkOptions, ChartPluginOptions, Coord, Scale } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  // 扇形 mark 交出的是一条 path：happy-dom 没有 Path2D，形状对象构造时要用它
  vi.stubGlobal('Path2D', class Path2DStub {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

// ── 柱 ──

interface BarRow {
  m: string;
  v: number | null;
}

/** 类别 x + 数值 y 的最小柱状图：y 的域从数据聚合、基线 0（与 mark.test.ts 同一套口径） */
function barChart(data: readonly BarRow[], options: ChartPluginOptions<BarRow> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<BarRow>({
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
  return { app, chart, layer: app.getLayer(CHART_LAYERS.marks) as Layer };
}

/**
 * 「标度都算得出、坐标系却映射到非有限像素」的坐标：靠近 plot 两端时交出 NaN。
 *
 * 造这种坐标是为了走通 `toScreen` 的最后一道门（base.ts）：值本身过得了 `project`，
 * 但屏幕点算不出来。半截坐标画到画布角落比不画更像数据，所以那里必须整点作废。
 */
const nanNearEdges: Coord = {
  plot: PLOT,
  map: (x, y) => (x <= 5 || x >= 95 ? [Number.NaN, y] : [PLOT.x + x, PLOT.y + y]),
  invert: (px, py) => [px - PLOT.x, py - PLOT.y],
};

describe('chart-plugin / bar mark 的隐藏与恢复', () => {
  it('屏幕点算不出来时隐掉整根柱子：任一端点的任一轴非有限就整点作废', () => {
    const { chart, layer } = barChart(
      [
        { m: 'a', v: 20 },
        { m: 'b', v: 50 },
        { m: 'c', v: 80 },
      ],
      { coord: nanNearEdges },
    );

    // 三类各占 100/3：柱心 16.67 / 50 / 83.33，柱宽 33.33
    // a 的近边落在 0（NaN 区）、c 的远边落在 100（NaN 区）；b 的两端都算得出
    expect(chart.nodes.get('a')?.visible).toBe(false);
    expect(chart.nodes.get('b')?.visible).toBe(true);
    expect(chart.nodes.get('c')?.visible).toBe(false);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(1);

    // 被隐掉的是「几何算不出来」的两根，b 的几何必须照常落到位：y(50) = 37.5、底在 100
    const bar = chart.nodes.get('b')?.shape as RectShape;
    expect(bar.x).toBeCloseTo(100 / 3, 6);
    expect(bar.width).toBeCloseTo(100 / 3, 6);
    expect(bar.y).toBeCloseTo(37.5, 6);
    expect(bar.height).toBeCloseTo(62.5, 6);
  });
});

// ── 点 ──

interface PointRow {
  x: number;
  y: number | null;
}

function pointChart(data: readonly PointRow[], options: ChartPluginOptions<PointRow> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<PointRow>({
    data,
    key: (row) => row.x,
    channels: {
      x: { field: 'x', scale: linearScale({ domain: [0, 100], range: [0, 100] }) },
      y: { field: 'y', scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
    },
    coord: cartesian(PLOT),
    markType: 'point',
    ...options,
  });
  app.use(chart);
  return { app, chart, layer: app.getLayer(CHART_LAYERS.marks) as Layer };
}

describe('chart-plugin / point mark 的隐藏与恢复', () => {
  it('缺值隐藏、数据回来重新可见，圆心跟着新值走', () => {
    const { chart, layer } = pointChart([
      { x: 25, y: null },
      { x: 75, y: 25 },
    ]);

    const node = chart.nodes.get(25) as Node;
    // 隐的是「这一行没有值」，不是整批数据：另一行照常画在 (75, 75)
    expect(node.visible).toBe(false);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(1);
    expect((chart.nodes.get(75)?.shape as CircleShape).cy).toBe(75);

    chart.setData([
      { x: 25, y: 50 },
      { x: 75, y: 25 },
    ]);
    chart.render();

    expect(chart.nodes.get(25)).toBe(node);
    expect(node.visible).toBe(true);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(2);
    // 不是只翻 visible：圆心按新值重算（y(50) = 50），半径仍是恒定值
    const circle = node.shape as CircleShape;
    expect(circle.cx).toBe(25);
    expect(circle.cy).toBe(50);
    expect(circle.r).toBe(3);
  });

  it('半径通道映射出非有限值时退回恒定半径：位置仍然可读，点不该消失', () => {
    // 标度自己算不出像素（这里给一个 map 恒为 NaN 的标度）。半径是次要编码，
    // 退回默认值仍读得出 x / y；隐藏会让「少了一个点」和「值为空」分不清
    const brokenSize: Scale = {
      domain: [0, 1],
      range: [0, 20],
      map: () => Number.NaN,
      invert: () => 0,
    };
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ x: number; y: number; pop: number }>({
      data: [{ x: 25, y: 75, pop: 0.5 }],
      channels: {
        x: { field: 'x', scale: linearScale({ domain: [0, 100], range: [0, 100] }) },
        y: { field: 'y', scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
        size: { field: 'pop', scale: brokenSize },
      },
      coord: cartesian(PLOT),
      markType: 'point',
      marks: [createPointMark<{ x: number; y: number; pop: number }>({ r: 4 })],
    });
    app.use(chart);

    const queue = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].visible).toBe(true);
    const circle = queue[0].shape as CircleShape;
    // r 是构造时给的 4，不是 20（range 上端）也不是 NaN
    expect(circle.r).toBe(4);
    expect(circle.cx).toBe(25);
    expect(circle.cy).toBe(25);
  });
});

// ── 折线 / 面积 ──

interface SeriesRow {
  x: number;
  y: number | null;
  s: string;
}

/** 一个系列一个节点；y 用固定标度，好让「缺值」与「标度建不出来」两件事分开 */
function seriesChart(data: readonly SeriesRow[], markType: 'line' | 'area') {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<SeriesRow>({
    data,
    key: (row) => `${row.s}-${row.x}`,
    channels: {
      x: { field: 'x', scale: linearScale({ domain: [0, 4], range: [0, 100] }) },
      y: { field: 'y', baseline: 0, scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
      series: { field: 's' },
    },
    coord: cartesian(PLOT),
    markType,
  });
  app.use(chart);
  return { app, chart, layer: app.getLayer(CHART_LAYERS.marks) as Layer };
}

describe('chart-plugin / line mark 的隐藏与恢复', () => {
  it('全部行缺值时一个线段都不产出并整条隐掉；下一帧有值又显示', () => {
    const { chart, layer } = seriesChart(
      [
        { x: 0, y: null, s: 'a' },
        { x: 1, y: null, s: 'a' },
      ],
      'line',
    );

    // 节点身份按系列算：一条线是一个节点，不是每个点一个
    expect(layer.getQueue()).toHaveLength(1);
    const node = layer.getQueue()[0];
    expect(node.visible).toBe(false);
    expect((node.shape as CurveShape).segments).toHaveLength(0);

    chart.setData([
      { x: 0, y: 20, s: 'a' },
      { x: 1, y: 60, s: 'a' },
    ]);
    chart.render();

    expect(layer.getQueue()[0]).toBe(node);
    expect(node.visible).toBe(true);
    // 不是只翻 visible：段真的按新值重算（x(0)=0、x(1)=25；y(20)=80、y(60)=40）
    const curve = node.shape as CurveShape;
    expect(curve.segments).toHaveLength(1);
    expect(curve.segments[0]).toEqual([
      [0, 80],
      [25, 40],
    ]);
  });
});

describe('chart-plugin / area mark 的隐藏与恢复', () => {
  it('上下边界都空时隐藏；恢复时上下两条边界一起回来', () => {
    const { chart, layer } = seriesChart(
      [
        { x: 0, y: null, s: 'a' },
        { x: 1, y: null, s: 'a' },
      ],
      'area',
    );

    const node = layer.getQueue()[0];
    expect(node.visible).toBe(false);
    const hidden = node.shape as AreaShape;
    // 上边界空就不可能有多边形：两侧都不该留下上一帧的残段
    expect(hidden.upperSegments).toHaveLength(0);
    expect(hidden.lowerSegments).toHaveLength(0);

    chart.setData([
      { x: 0, y: 20, s: 'a' },
      { x: 1, y: 60, s: 'a' },
    ]);
    chart.render();

    expect(layer.getQueue()[0]).toBe(node);
    expect(node.visible).toBe(true);
    const area = node.shape as AreaShape;
    expect(area.upperSegments).toHaveLength(1);
    expect(area.lowerSegments).toHaveLength(1);
    expect(area.upperSegments[0]).toEqual([
      [0, 80],
      [25, 40],
    ]);
    // 下边界贴着基线 y(0) = 100：恢复时两条边界必须成对回来
    expect(area.lowerSegments[0]).toEqual([
      [0, 100],
      [25, 100],
    ]);
  });
});

// ── 扇形 ──

/** 200 × 200 的方块：圆心 (100, 100)、外半径正好 100 */
const PIE_PLOT = { x: 0, y: 0, width: 200, height: 200 };
const TAU = Math.PI * 2;

interface Slice {
  name: string;
  start: number;
  end: number | null;
  value: number | null;
}

/** 按累计的 start / end 切饼；半径取 y 标度的 range（与 polar.test.ts 同一套 fixture） */
function pieChart(rows: readonly Slice[], markOptions: ArcMarkOptions = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Slice>({
    data: rows,
    key: (row) => row.name,
    channels: {
      // 累计起点单独一个通道：`baselineOf` 读的是行上的 `x0`
      x0: { field: 'start' },
      x: { field: 'end', scale: linearScale({ domain: [0, 1], range: [0, TAU] }) },
      y: { field: 'value', scale: linearScale({ domain: [0, 100], range: [0, 100] }) },
    },
    coord: polar({ plot: PIE_PLOT }),
    children: [{ type: 'arc' }],
    marks: [createArcMark(markOptions)],
  });
  app.use(chart);
  chart.render();
  return { app, chart, layer: app.getLayer(CHART_LAYERS.marks) as Layer };
}

const nodeOf = (chart: { nodes: ReadonlyMap<unknown, Node> }, key: string): Node => {
  const node = chart.nodes.get(key);
  if (!node) throw new Error(`没有这个节点：${key}`);
  return node;
};

const pathOf = (chart: { nodes: ReadonlyMap<unknown, Node> }, key: string): string => (nodeOf(chart, key).shape as PathShape).d;

/** 路径里每条 A 命令的半径：外弧一条、每个圆角一条（圆角的 rx / ry 相同） */
const arcRadii = (d: string): number[] => [...d.matchAll(/A([\d.]+) [\d.]+ 0 [01] [01] /gu)].map((match) => Number(match[1]));

/** 一片 90° 的饼：圆角相关的断言都在它上面做，跨度与半径都是整数好用 */
const quarter: Slice[] = [{ name: 'a', start: 0, end: 0.25, value: 1 }];

describe('chart-plugin / arc mark 的圆角与可见性', () => {
  it('请求的圆角大于等于外半径一半时第一次就判定放不下，按 0.75 收缩到能画', () => {
    // R = 100。r = 50 时 R − r = 50、r/(R − r) = 1：外角已经没有地方放圆角；
    // 收缩一次到 37.5 才放得下。断言路径里的圆角半径，而不是「没抛错」
    const half = pathOf(pieChart(quarter, { cornerRadius: 50 }).chart, 'a');
    expect(half.startsWith('M')).toBe(true);
    expect(half.endsWith('Z')).toBe(true);
    const halfRadii = arcRadii(half);
    expect(halfRadii[0]).toBe(100); // 外弧还是整条半径
    const halfFillets = halfRadii.slice(1);
    expect(halfFillets).toHaveLength(3); // 外弧两端 + 圆心那个角
    for (const fillet of halfFillets) {
      expect(fillet).toBeGreaterThan(0);
      expect(fillet).toBeLessThan(50);
      expect(fillet).toBeCloseTo(37.5, 6); // 50 × 0.75
    }

    // r = 120 > R：R − r 直接是负的，同一个分支的另一半（rho ≤ 0）也要挡住，
    // 否则会画出一个内外翻转的圆角
    const overRadii = arcRadii(pathOf(pieChart(quarter, { cornerRadius: 120 }).chart, 'a'));
    const overFillets = overRadii.slice(1);
    expect(overFillets).toHaveLength(3);
    for (const fillet of overFillets) {
      expect(fillet).toBeGreaterThan(0);
      expect(fillet).toBeLessThan(120);
    }
    // 每次乘 0.75 收到 37.96875：120 → 90 → 67.5 → 50.625 → 37.969
    expect(overFillets[0]).toBeCloseTo(37.969, 3);
    expect(new Set(overFillets).size).toBe(1); // 三个角用同一个收缩后的半径
  });

  it('radius 为 value 时，值不大于内半径或没有值都没有半径可画，节点隐掉', () => {
    const { chart, layer } = pieChart(
      [
        { name: 'a', start: 0, end: 0.25, value: 30 },
        { name: 'b', start: 0.25, end: 0.5, value: null },
        { name: 'c', start: 0.5, end: 0.75, value: 60 },
      ],
      { radius: 'value', innerRadius: 40 },
    );

    // a：外半径 30 落在内半径 40 里面，画出来是一块反向外翻的形状
    expect(chart.nodes.get('a')?.visible).toBe(false);
    // b：y 上没有值，外半径是 undefined
    expect(chart.nodes.get('b')?.visible).toBe(false);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(1);

    // c：外半径 60 > 内半径 40，π → 1.5π 的那片环，半径与角度都落在路径上
    expect(chart.nodes.get('c')?.visible).toBe(true);
    expect(pathOf(chart, 'c')).toBe('M40,100A60 60 0 0 0 100,160L100,140A40 40 0 0 1 60,100Z');
  });

  it('没有 range 的 y 标度：内半径 0、外半径 undefined，半径算不出来就隐掉', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Slice>({
      // 值列全空 + 标度用工厂：这一支标度建不出来，`ctx.scales.y` 就是 undefined，
      // 于是 range 也拿不到——半径没有任何来源
      data: [{ name: 'a', start: 0, end: 0.25, value: null }],
      key: (row) => row.name,
      channels: {
        x0: { field: 'start' },
        x: { field: 'end', scale: linearScale({ domain: [0, 1], range: [0, TAU] }) },
        y: { field: 'value', scale: () => linearScale({ domain: [0, 1], range: [0, 100] }) },
      },
      coord: polar({ plot: PIE_PLOT }),
      children: [{ type: 'arc' }],
      marks: [createArcMark()],
    });
    app.use(chart);
    chart.render();

    // 角度是有效的（0 → π/2），缺的只是半径：不兜一个半径出来，直接不画
    expect(chart.scales.y).toBeUndefined();
    expect(nodeOf(chart, 'a').visible).toBe(false);
  });

  it('窄到放不下任何圆角时整片退回直角：路径里只剩外弧一条 A 命令', () => {
    // 1e-7 圈的扇区 span ≈ 6.3e-7 弧度，而 10px 圆角在 R = 100 上要吃掉的角是
    // asin(10/90) ≈ 0.11 弧度，差了两个数量级：24 次 × 0.75 也收不到那个尺度。
    // 收不下去就放弃圆角（直角仍是一个正确的扇区），而不是把圆角画到邻片上去
    const thin = pathOf(pieChart([{ name: 'a', start: 0, end: 1e-7, value: 1 }], { cornerRadius: 10 }).chart, 'a');
    const radii = arcRadii(thin);
    expect(radii).toHaveLength(1); // 只有外弧，一个圆角都没画
    expect(radii[0]).toBe(100);
    expect(thin.endsWith('L100,100Z')).toBe(true); // 没有内半径：径向直线直接走回圆心
  });

  it('缺值隐藏后下一帧有值重新可见，路径按新角度重画', () => {
    const { chart, layer } = pieChart([
      { name: 'a', start: 0, end: 0.5, value: 1 },
      { name: 'b', start: 0.5, end: null, value: 1 },
    ]);

    const b = nodeOf(chart, 'b');
    expect(b.visible).toBe(false);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(1);
    // a 是 0 → π 的半片，第一帧就该在
    expect(pathOf(chart, 'a')).toBe('M200,100A100 100 0 0 0 0,100L100,100Z');

    chart.setData([
      { name: 'a', start: 0, end: 0.5, value: 1 },
      { name: 'b', start: 0.5, end: 1, value: 1 },
    ]);
    chart.render();

    expect(chart.nodes.get('b')).toBe(b);
    expect(b.visible).toBe(true);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(2);
    // 不是只翻 visible：形状按新角度真的重画成 π → 2π 的半片
    expect((b.shape as PathShape).d).toBe('M0,100A100 100 0 0 0 200,100L100,100Z');
  });
});
