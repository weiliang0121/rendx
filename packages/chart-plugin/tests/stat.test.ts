import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, createErrorMark, createViolinMark, errorStats, groupError, groupViolin, kernelDensity, linearScale, sampleStdev } from '../src/main';

import { installMockCanvas } from './helpers/canvas';

import type { Layer, PathShape } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions, ErrorDatum, ViolinDatum } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

// ── 误差棒统计 ──

describe('chart-plugin / errorbar 统计', () => {
  it('样本标准差用 n − 1；单个观测没有离散度（返回 0，不是 NaN）', () => {
    // 教科书示例：均值 5，总体标准差 2，样本标准差 2.138
    const values = [2, 4, 4, 4, 5, 5, 7, 9];
    expect(sampleStdev(values, 5)).toBeCloseTo(2.13809, 5);
    expect(sampleStdev([7], 7)).toBe(0);
    expect(sampleStdev([], Number.NaN)).toBe(0);
  });

  it('五种口径各自的区间：sd / se / ci / iqr / minmax', () => {
    const values = [2, 4, 4, 4, 5, 5, 7, 9];
    const sd = 2.138089935299395;

    const se = errorStats(values, { type: 'se' });
    expect(se?.center).toBeCloseTo(5, 10);
    expect(se?.count).toBe(8);
    // se = sd / √8
    expect(se?.lo).toBeCloseTo(5 - sd / Math.sqrt(8), 10);
    expect(se?.hi).toBeCloseTo(5 + sd / Math.sqrt(8), 10);
    // 默认口径就是 se
    expect(errorStats(values)).toEqual(se);

    const oneSd = errorStats(values, { type: 'sd' });
    expect(oneSd?.lo).toBeCloseTo(5 - sd, 10);
    // 倍数可以改（2σ 区间）
    const twoSd = errorStats(values, { type: 'sd', multiplier: 2 });
    expect(twoSd?.lo).toBeCloseTo(5 - 2 * sd, 10);

    const ci = errorStats(values, { type: 'ci' });
    expect(ci?.lo).toBeCloseTo(5 - (1.96 * sd) / Math.sqrt(8), 10);

    // iqr：R-7 下 q1 = 4、q3 = 5.5（与箱线图同一套分位数，不另立口径）
    const iqr = errorStats(values, { type: 'iqr' });
    expect(iqr?.lo).toBeCloseTo(4, 10);
    expect(iqr?.hi).toBeCloseTo(5.5, 10);

    const minmax = errorStats(values, { type: 'minmax' });
    expect(minmax?.lo).toBe(2);
    expect(minmax?.hi).toBe(9);
    expect(minmax?.center).toBeCloseTo(5, 10);
  });

  it('非数值被剔除；空组返回 undefined 而不是零宽区间', () => {
    expect(errorStats([])).toBeUndefined();
    expect(errorStats(['N/A', null, undefined, ''])).toBeUndefined();
    const junk = errorStats([1, 'x', 3, null]);
    expect(junk?.count).toBe(2);
    // 两个观测：均值 2、样本 sd = 2/√2 = √2、se = sd/√2 = 1 → 区间 [1, 3]
    expect(junk?.center).toBeCloseTo(2, 10);
    expect(junk?.lo).toBeCloseTo(1, 10);
    expect(junk?.hi).toBeCloseTo(3, 10);
  });

  it('groupError：按首次出现顺序分组，类别键归一成字符串', () => {
    const rows = [
      { day: 1, v: 10 },
      { day: 2, v: 5 },
      { day: 1, v: 14 },
    ];
    const bars = groupError(rows, { x: 'day', y: 'v' });
    expect(bars.map((bar) => bar.x)).toEqual(['1', '2']);
    expect(bars[0].count).toBe(2);
    expect(bars[0].center).toBeCloseTo(12, 10);
    // 单观测那一组：sd = 0 → 区间零宽，不是缺数据
    expect(bars[1].lo).toBe(5);
    expect(bars[1].hi).toBe(5);
  });
});

// ── 小提琴统计 ──

describe('chart-plugin / violin 统计', () => {
  it('密度网格点数由 steps 给定，两端按 extend 个带宽外延（默认 2）', () => {
    const density = kernelDensity([1, 2, 3], { bandwidth: 0.5, steps: 5, extend: 3 });
    expect(density).toBeDefined();
    if (!density) return;
    expect(density.points.length).toBe(5);
    expect(density.lo).toBeCloseTo(1 - 1.5, 10);
    expect(density.hi).toBeCloseTo(3 + 1.5, 10);
    // 网格是等距的
    expect(density.points[0].value).toBeCloseTo(density.lo, 10);
    expect(density.points[4].value).toBeCloseTo(density.hi, 10);
    expect(density.points[2].value).toBeCloseTo(2, 10);

    // 缺省外延 2 个带宽：够把两端密度压到近零，又不会拖出两根细长的针
    const padded = kernelDensity([1, 2, 3], { bandwidth: 0.5 });
    expect(padded?.lo).toBeCloseTo(1 - 1, 10);
    expect(padded?.hi).toBeCloseTo(3 + 1, 10);
  });

  it('对称数据的密度关于中点对称，最大值落在中点且被记进 maxDensity', () => {
    const density = kernelDensity([1, 2, 3], { bandwidth: 0.4, steps: 9 });
    expect(density).toBeDefined();
    if (!density) return;
    const first = density.points[0].density;
    const last = density.points[density.points.length - 1].density;
    expect(first).toBeCloseTo(last, 12);
    // 中点是峰值
    expect(density.points[4].density).toBeCloseTo(density.maxDensity, 12);
    for (const point of density.points) expect(point.density).toBeLessThanOrEqual(density.maxDensity);
  });

  it('带宽缺省用 Silverman 经验式；观测不足或全部相同时不画', () => {
    // [1,2,3]：σ = 1、IQR/1.34 = 0.7463 → min = 0.7463；n^(-1/5) = 3^(-0.2)
    const expected = 0.9 * (1 / 1.34) * Math.pow(3, -1 / 5);
    const density = kernelDensity([1, 2, 3]);
    expect(density?.bandwidth).toBeCloseTo(expected, 10);

    expect(kernelDensity([5])).toBeUndefined();
    expect(kernelDensity([])).toBeUndefined();
    // 全部取值相同：σ 与 IQR 都是 0，密度退化成一根尖刺，画出来是一条线
    expect(kernelDensity([2, 2, 2, 2])).toBeUndefined();
    // 给了带宽就能画（这是调用方的判断，不是框架的）
    expect(kernelDensity([2, 2, 2, 2], { bandwidth: 1 })).toBeDefined();
  });

  it('groupViolin：五数与箱线图同源，各组共用同一个 maxDensity，extent 覆盖全部网格', () => {
    const rows = [...Array.from({ length: 5 }, (_, i) => ({ team: 'A', score: i + 1 })), ...Array.from({ length: 10 }, (_, i) => ({ team: 'B', score: i * 3 }))];
    const { violins, maxDensity, extent } = groupViolin(rows, { x: 'team', y: 'score' });

    expect(violins.map((v) => v.x)).toEqual(['A', 'B']);
    // 五数来自 boxStats：A 组 1..5，中位数 3
    expect(violins[0].q2).toBe(3);
    expect(violins[0].min).toBe(1);
    expect(violins[0].max).toBe(5);
    expect(violins[0].count).toBe(5);
    // 每组都带着同一个归一化值：不这样的话“最宽的一根”只说明样本多
    expect(violins[0].maxDensity).toBe(maxDensity);
    expect(violins[1].maxDensity).toBe(maxDensity);
    expect(maxDensity).toBeGreaterThan(0);
    // extent 是所有网格的并集，外面的值轴域要能盖住它
    expect(extent[0]).toBeLessThanOrEqual(Math.min(...violins.map((v) => v.points[0].value)));
    expect(extent[1]).toBeGreaterThanOrEqual(Math.max(...violins.map((v) => v.points[v.points.length - 1].value)));
    // 观测越少，峰越高（同一把尺子下这是正确读数）
    expect(violins[0].points.reduce((m, p) => Math.max(m, p.density), 0)).toBeLessThanOrEqual(maxDensity);
  });

  it('缺观测的组不产生小提琴；bandwidth 0 的组也不产生', () => {
    const rows = [
      { team: 'A', score: 1 },
      { team: 'A', score: 5 },
      { team: 'B', score: 'x' },
      { team: 'C', score: 3 },
      { team: 'C', score: 3 },
      { team: 'C', score: 3 },
    ];
    const { violins } = groupViolin(rows, { x: 'team', y: 'score' });
    expect(violins.map((v) => v.x)).toEqual(['A']);
  });
});

// ── 几何 ──

const PLOT = { x: 0, y: 0, width: 100, height: 100 };
const moveCount = (d: string) => (d.match(/M/g) ?? []).length;

function errorChart(data: readonly ErrorDatum[], markOptions: Parameters<typeof createErrorMark>[0] = {}) {
  const xScale = bandScale({ domain: data.map((row) => String(row.x)), range: [0, 100] });
  const yScale = linearScale({ domain: [0, 100], range: [100, 0] });
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<ErrorDatum>({
    data,
    key: (row) => String(row.x),
    channels: {
      x: { field: 'x', scale: xScale },
      y: { field: 'center', scale: yScale },
      lo: { field: 'lo' },
      hi: { field: 'hi' },
    },
    coord: cartesian(PLOT),
    markType: 'errorbar',
    marks: [createErrorMark(markOptions)],
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

function violinChart(data: readonly ViolinDatum[], options: ChartPluginOptions<ViolinDatum> = {}, markOptions: Parameters<typeof createViolinMark>[0] = {}) {
  const xScale = bandScale({ domain: data.map((row) => String(row.x)), range: [0, 100] });
  const yScale = linearScale({ domain: [0, 100], range: [100, 0] });
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<ViolinDatum>({
    data,
    key: (row) => String(row.x),
    channels: {
      x: { field: 'x', scale: xScale },
      y: { field: 'q2', scale: yScale },
      points: { field: 'points' },
      maxDensity: { field: 'maxDensity' },
    },
    coord: cartesian(PLOT),
    markType: 'violin',
    marks: [createViolinMark(markOptions)],
    ...options,
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

const barOf = (x: string, lo: number, hi: number, center = (lo + hi) / 2): ErrorDatum => ({ x, datum: null, count: 3, center, lo, hi });

const violinOf = (x: string, points: { value: number; density: number }[], maxDensity = 1): ViolinDatum => ({
  x,
  datum: null,
  count: 3,
  min: points[0].value,
  q1: points[0].value,
  q2: points[Math.floor(points.length / 2)].value,
  q3: points[points.length - 1].value,
  max: points[points.length - 1].value,
  mean: points[Math.floor(points.length / 2)].value,
  outliers: [],
  points,
  bandwidth: 1,
  maxDensity,
  peakDensity: points.reduce((m, point) => Math.max(m, point.density), 0),
});

describe('chart-plugin / errorbar 几何', () => {
  it('一条 path 画完「竖线 + 两个端帽」，端帽宽度按带宽比例给', () => {
    const { layer } = errorChart([barOf('a', 30, 70), barOf('b', 20, 50)], { width: 0.4 });
    const d = (layer.getQueue()[0].shape as PathShape).d;

    // 2 个类别铺满 100px → 带宽 50、中心 25；端帽半宽 = 50 × 0.4 / 2 = 10
    // 值 30 → y 70、值 70 → y 30（range 反向）
    expect(d).toContain('M25,30L25,70');
    expect(d).toContain('M15,30L35,30');
    expect(d).toContain('M15,70L35,70');
    // 三段子路径，没有填充
    expect(moveCount(d)).toBe(3);
  });

  it('区间零宽时画成一个十字：不是“没有误差”，是“按这个口径算出来是 0”', () => {
    // 两行是为了拿到带宽 50（单行会铺满 100），几何断言都落在第一根上
    const { layer } = errorChart([barOf('a', 50, 50), barOf('b', 20, 50)], { width: 0.4 });
    const d = (layer.getQueue()[0].shape as PathShape).d;
    expect(d).toContain('M25,50L25,50');
    // 两个端帽落在同一处
    expect(d.match(/M15,50L35,50/g)?.length).toBe(2);
    expect(moveCount(d)).toBe(3);
  });

  it('横向误差棒：区间走 x，端帽竖在类别中心上下', () => {
    const xScale = linearScale({ domain: [0, 100], range: [0, 100] });
    const yScale = bandScale({ domain: ['a', 'b'], range: [0, 100] });
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<ErrorDatum>({
      data: [barOf('a', 20, 60)],
      key: (row) => String(row.x),
      channels: {
        y: { field: 'x', scale: yScale },
        x: { field: 'center', scale: xScale },
        lo: { field: 'lo' },
        hi: { field: 'hi' },
      },
      coord: cartesian(PLOT),
      markType: 'errorbar',
      marks: [createErrorMark({ valueAxis: 'x', width: 0.4 })],
    });
    app.use(chart);
    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    const d = (layer.getQueue()[0].shape as PathShape).d;

    // 类别中心在 y = 25，端帽半宽 10 → 帽在 y ∈ [15, 35]
    expect(d).toContain('M20,25L60,25');
    expect(d).toContain('M20,15L20,35');
    expect(d).toContain('M60,15L60,35');
  });

  it('缺 lo / hi 时整根隐掉，节点留着', () => {
    const broken = { ...barOf('a', 30, 70), hi: Number.NaN };
    const { chart, layer } = errorChart([broken]);
    expect(layer.getQueue()[0].visible).toBe(false);
    chart.setData([barOf('a', 30, 70)]).render();
    expect(layer.getQueue()[0].visible).toBe(true);
  });
});

describe('chart-plugin / violin 几何', () => {
  it('一条闭合 path：右侧按密度外扩、左侧镜像，两端在零密度处收口', () => {
    const points = [
      { value: 10, density: 0 },
      { value: 50, density: 1 },
      { value: 90, density: 0 },
    ];
    // 两行是为了拿到带宽 50（单行会铺满 100），断言都落在第一根上
    const { layer } = violinChart([violinOf('a', points), violinOf('b', points)], {}, { width: 0.9 });
    const d = (layer.getQueue()[0].shape as PathShape).d;

    // 带宽 50、width 0.9 → 最宽 45，半宽 22.5；中心 25
    // 值 10 → y 90、值 50 → y 50、值 90 → y 10
    // 两端密度为 0，左右两侧重合，重复点已并掉：5 个折点、闭合
    expect(d).toBe('M25,90L47.5,50L25,10L2.5,50Z');
  });

  it('宽度按共用的 maxDensity 归一：换 maxDensity 只改宽度，不改形状', () => {
    const points = [
      { value: 10, density: 0 },
      { value: 50, density: 0.5 },
      { value: 90, density: 0 },
    ];
    // 行上写 1 → 最宽处半宽 = 0.5 × 22.5 = 11.25，落在 25 + 11.25 = 36.25
    const wide = (violinChart([violinOf('a', points, 1), violinOf('b', points, 1)], {}, { width: 0.9 }).layer.getQueue()[0].shape as PathShape).d;
    expect(wide).toContain('L36.25,50');
    // 行上写 2 → 同一份数据只有一半宽：25 + 5.625 = 30.625，路径坐标取两位小数
    const narrow = (violinChart([violinOf('a', points, 2), violinOf('b', points, 2)], {}, { width: 0.9 }).layer.getQueue()[0].shape as PathShape).d;
    expect(narrow).toContain('L30.63,50');
    expect(narrow).toContain('L19.38,50');
  });

  it('normalize: own —— 每根的峰都占满自己的带（只比形状，不比峰高）', () => {
    const wide = [
      { value: 10, density: 0 },
      { value: 50, density: 1 },
      { value: 90, density: 0 },
    ];
    // 同一份采样点、峰高只有一半：shared 下窄一半，own 下与外向那根同宽
    const narrow = [
      { value: 10, density: 0 },
      { value: 50, density: 0.5 },
      { value: 90, density: 0 },
    ];
    const shared = (violinChart([violinOf('a', narrow, 1), violinOf('b', wide, 1)], {}, { width: 0.9 }).layer.getQueue()[0].shape as PathShape).d;
    expect(shared).toContain('L36.25,50');
    const own = (violinChart([violinOf('a', narrow, 1), violinOf('b', wide, 1)], {}, { width: 0.9, normalize: 'own' }).layer.getQueue()[0].shape as PathShape).d;
    expect(own).toContain('L47.5,50');
    // 自己的峰占满，不代表另一根变窄：b 本来就是峰高 1
    expect(own).toBe('M25,90L47.5,50L25,10L2.5,50Z');
  });

  it('采样点少于两个就隐掉：一个点连不成轮廓', () => {
    const { layer } = violinChart([violinOf('a', [{ value: 50, density: 1 }]), violinOf('b', [{ value: 50, density: 1 }])]);
    expect(layer.getQueue()[0].visible).toBe(false);
  });

  it('横向小提琴：值轴在 x 上，宽度沿 y 展开', () => {
    const xScale = linearScale({ domain: [0, 100], range: [0, 100] });
    const yScale = bandScale({ domain: ['a', 'b'], range: [0, 100] });
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<ViolinDatum>({
      data: [
        violinOf('a', [
          { value: 10, density: 0 },
          { value: 50, density: 1 },
          { value: 90, density: 0 },
        ]),
      ],
      key: (row) => String(row.x),
      channels: {
        y: { field: 'x', scale: yScale },
        x: { field: 'q2', scale: xScale },
        points: { field: 'points' },
        maxDensity: { field: 'maxDensity' },
      },
      coord: cartesian(PLOT),
      markType: 'violin',
      marks: [createViolinMark({ valueAxis: 'x', width: 0.9 })],
    });
    app.use(chart);
    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    const d = (layer.getQueue()[0].shape as PathShape).d;

    // 类别中心在 y = 25，半宽 22.5：最宽处 y ∈ [2.5, 47.5]
    expect(d).toBe('M10,25L50,47.5L90,25L50,2.5Z');
  });

  it('与 box 叠成两个子层：同一批行、各自一个节点', () => {
    const data = [
      violinOf('a', [
        { value: 10, density: 0 },
        { value: 50, density: 1 },
        { value: 90, density: 0 },
      ]),
    ];
    const { chart, layer } = violinChart(data, {
      children: [
        { type: 'violin', id: 'shape' },
        { type: 'box', id: 'inner' },
      ],
    });
    expect(chart.nodesOf('shape').size).toBe(1);
    expect(chart.nodesOf('inner').size).toBe(1);
    expect(layer.getQueue().length).toBe(2);
  });
});
