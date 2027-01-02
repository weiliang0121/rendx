import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, boxDomain, boxStats, boxValueChannels, cartesian, chartPlugin, createBoxMark, groupBox, linearScale, quantileSorted, CHART_LAYERS } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, PathShape } from '@weiliang0121/rendx-engine';
import type { BoxDatum, ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

// ── 统计层 ──

describe('chart-plugin / box 统计', () => {
  it('分位数是 R-7 线性插值：与 Excel / numpy 默认口径一致', () => {
    const values = [1, 2, 3, 4];
    expect(quantileSorted(values, 0.25)).toBeCloseTo(1.75, 10);
    expect(quantileSorted(values, 0.5)).toBeCloseTo(2.5, 10);
    expect(quantileSorted(values, 0.75)).toBeCloseTo(3.25, 10);
    // 单调序列上更直观：1..10 的三分位
    const ten = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(quantileSorted(ten, 0.25)).toBeCloseTo(3.25, 10);
    expect(quantileSorted(ten, 0.75)).toBeCloseTo(7.75, 10);
    // 端点不插值，单个观测原样返回
    expect(quantileSorted(ten, 0)).toBe(1);
    expect(quantileSorted(ten, 1)).toBe(10);
    expect(quantileSorted([7], 0.3)).toBe(7);
  });

  it('须是栅栏内最远的实际观测，不是栅栏本身', () => {
    const stats = boxStats([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]);
    expect(stats).toBeDefined();
    if (!stats) return;
    // q1 = 3.25, q3 = 7.75, IQR = 4.5 → 上栅栏 14.5
    expect(stats.q1).toBeCloseTo(3.25, 10);
    expect(stats.q3).toBeCloseTo(7.75, 10);
    // 上须落在 9，而不是栅栏的 14.5：栅栏不是数据
    expect(stats.max).toBe(9);
    expect(stats.min).toBe(1);
    expect(stats.outliers).toEqual([100]);
    expect(stats.count).toBe(10);
  });

  it('十进制栅栏包含两端，紧邻栅栏外的实测值仍属离群点', () => {
    expect(boxStats([0.1, 0.4, 0.5, 0.6, 0.9])).toMatchObject({ min: 0.1, max: 0.9, outliers: [] });
    expect(boxStats([0.09999999999999999, 0.4, 0.5, 0.6, 0.9000000000000001])?.outliers).toEqual([0.09999999999999999, 0.9000000000000001]);
    // 六条记录需插值，Q1 = 0.425，Q3 = 0.575。
    expect(boxStats([0.2, 0.4, 0.5, 0.5, 0.6, 0.8])?.outliers).toEqual([]);
    expect(boxStats([-9e-8, -6e-8, -5e-8, -4e-8, -1e-8])?.outliers).toEqual([]);
    expect(boxStats([1, 1, 1, 1, 1 + Number.EPSILON])?.outliers).toEqual([1 + Number.EPSILON]);
  });

  it('非数值被剔除；空组返回 undefined；IQR 为 0 时不把须端和异常点画重', () => {
    expect(boxStats([])).toBeUndefined();
    expect(boxStats(['N/A', null, undefined, ''])).toBeUndefined();

    const withJunk = boxStats([1, 'x', 2, null, 3]);
    expect(withJunk?.count).toBe(3);

    // 四个一样的值加一个离群值：IQR = 0，栅栏退化成一个点。
    // 须端必须退回中位数，若退回观测极值，10 会既当须端又当异常点。
    const degenerate = boxStats([1, 1, 1, 1, 10]);
    expect(degenerate).toBeDefined();
    if (!degenerate) return;
    expect(degenerate.q1).toBe(1);
    expect(degenerate.q3).toBe(1);
    expect(degenerate.min).toBe(1);
    expect(degenerate.max).toBe(1);
    expect(degenerate.outliers).toEqual([10]);
    expect(degenerate.mean).toBeCloseTo(2.8, 10);
  });

  it('groupBox 按首次出现排序，类别键归一成字符串，异常值摊平', () => {
    const rows = [
      { g: 2, v: 5 },
      { g: 1, v: 1 },
      { g: 1, v: 2 },
      { g: 1, v: 3 },
      { g: 1, v: 100 },
    ];
    const { boxes, outliers } = groupBox(rows, { x: 'g', y: 'v' });

    // 顺序是数据顺序，不是字典序：排序该由调用方决定
    expect(boxes.map((box) => box.x)).toEqual(['2', '1']);
    expect(boxes[1].count).toBe(4);
    expect(boxes[1].outliers).toEqual([100]);
    // 摊平后的异常值能直接喂给 point mark
    expect(outliers).toEqual([{ x: '1', y: 100 }]);
  });

  it('值域把异常点也算进去，否则异常点会被画到 plot 外', () => {
    const boxes: BoxDatum[] = [
      { x: 'a', datum: null, count: 4, min: 1, q1: 2, q2: 3, q3: 4, max: 5, mean: 3, outliers: [40] },
      { x: 'b', datum: null, count: 4, min: 2, q1: 3, q2: 4, q3: 5, max: 6, mean: 4, outliers: [] },
    ];
    expect(boxDomain(boxes)).toEqual([1, 40]);
  });
});

// ── 几何 ──

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

function boxOf(x: string, stats: { min: number; q1: number; q2: number; q3: number; max: number; outliers: number[] }): BoxDatum {
  return { x, datum: null, count: 10, mean: (stats.q1 + stats.q3) / 2, ...stats };
}

/**
 * 固定标度的小图：2 个类别铺满 100px → 带宽 50、中心 25 / 75；
 * 值轴 [0, 100] → [100, 0]，所以值 25 落在 y=75。
 */
function boxChart(data: readonly BoxDatum[], options: ChartPluginOptions<BoxDatum> = {}, markOptions: Parameters<typeof createBoxMark>[0] = {}) {
  const xScale = bandScale({ domain: data.map((row) => String(row.x)), range: [0, 100] });
  const yScale = linearScale({ domain: [0, 100], range: [100, 0] });
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<BoxDatum>({
    data,
    key: (row) => String(row.x),
    channels: { ...boxValueChannels(data, { scale: yScale }), x: { field: 'x', scale: xScale } },
    coord: cartesian(PLOT),
    markType: 'box',
    marks: [createBoxMark(markOptions)],
    ...options,
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

/** 一条 path 里每个子路径的起点：用来数“画了几段” */
const moveCount = (d: string) => (d.match(/M/g) ?? []).length;

describe('chart-plugin / box 几何', () => {
  it('一条 path 画完箱体、中位线、两条须、两个帽', () => {
    const data = [boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [] }), boxOf('b', { min: 20, q1: 40, q2: 55, q3: 70, max: 85, outliers: [] })];
    const { layer } = boxChart(data, {}, { width: 0.6, cap: 0.5 });
    const d = (layer.getQueue()[0].shape as PathShape).d;

    // 2 个类别铺满 100px → 带宽 50、中心 25；箱宽 = 50 × 0.6 = 30 → x ∈ [10, 40]
    // 值 25 → y 75、值 75 → y 25，箱体四角逆时针走一圈
    expect(d).toContain('M10,25L40,25L40,75L10,75Z');
    // 中位线在同一宽度上（值 50 → y 50）
    expect(d).toContain('M10,50L40,50');
    // 须：中心竖线，从箱边走到须端（max 90 → y 10，min 10 → y 90）
    expect(d).toContain('M25,10L25,25');
    expect(d).toContain('M25,90L25,75');
    // 帽：半宽 = 箱宽 × 0.5 / 2 = 7.5
    expect(d).toContain('M17.5,10L32.5,10');
    expect(d).toContain('M17.5,90L32.5,90');
    // 6 段：箱 + 中位线 + 2 须 + 2 帽
    expect(moveCount(d)).toBe(6);
  });

  it('须端比箱体还靠里就不画那条须，不会穿进箱体', () => {
    // min 落在箱体内（30 > q1 = 25）：下须应为零长度，只有上须与两个帽
    const { layer } = boxChart([boxOf('a', { min: 30, q1: 25, q2: 50, q3: 75, max: 90, outliers: [] })], {}, { width: 0.6 });
    const d = (layer.getQueue()[0].shape as PathShape).d;
    expect(d).toContain('M50,10L50,25');
    expect(d).not.toContain('M50,90L50,75');
    // 箱 + 中位线 + 1 条须 + 2 个帽
    expect(moveCount(d)).toBe(5);
  });

  it('异常点画成形如方块的子路径，个数跟着数据走', () => {
    const data = [boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [2, 98] }), boxOf('b', { min: 20, q1: 40, q2: 55, q3: 70, max: 85, outliers: [] })];
    const { layer } = boxChart(data, {}, { width: 0.6, outlierRadius: 2 });
    const d = (layer.getQueue()[0].shape as PathShape).d;
    // 每个异常点一段：中心 ±2 的方块，用相对命令避免重复写 x
    expect(d.match(/h4v4h-4z/g)?.length).toBe(2);
    expect(d).toContain('M23,96h4v4h-4z'); // 值 2 → y 98，中心 x 25
    expect(d).toContain('M23,0h4v4h-4z'); // 值 98 → y 2
    // 箱 + 中位线 + 2 须 + 2 帽 + 2 个异常点
    expect(moveCount(d)).toBe(8);
  });

  it('缺统计量的处理：箱缺一个角就整箱隐藏，缺中位数只少一条线', () => {
    const missingQ1 = { ...boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [] }), q1: Number.NaN };
    const hidden = boxChart([missingQ1]);
    expect(hidden.layer.getQueue()[0].visible).toBe(false);

    // q2 缺失：箱体与须照画，只是没有中位线
    const missingMedian = { ...boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [] }), q2: Number.NaN };
    const { layer } = boxChart([missingMedian]);
    const d = (layer.getQueue()[0].shape as PathShape).d;
    expect(d).toContain('M20,25L80,25L80,75L20,75Z');
    expect(moveCount(d)).toBe(5);
  });

  it('横向箱线图：类别轴走在 y 上，厚度在 x 方向', () => {
    const xScale = linearScale({ domain: [0, 100], range: [0, 100] });
    const yScale = bandScale({ domain: ['a', 'b'], range: [0, 100] });
    const data = [boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [] })];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<BoxDatum>({
      data,
      key: (row) => String(row.x),
      channels: { ...boxValueChannels(data, { valueAxis: 'x', scale: xScale }), y: { field: 'x', scale: yScale } },
      coord: cartesian(PLOT),
      markType: 'box',
      marks: [createBoxMark({ valueAxis: 'x', width: 0.6 })],
    });
    app.use(chart);
    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    const d = (layer.getQueue()[0].shape as PathShape).d;

    // 类别中心在 y = 25，厚度 30 → 箱在 y 上 [10, 40]；值 25…75 → x 25…75
    expect(d).toContain('M25,10L25,40L75,40L75,10Z');
    // 中位线横向：x = 值 50，纵向跨箱厚 [10, 40]
    expect(d).toContain('M50,10L50,40');
    // 须沿 x 走：max 90 → x 90，帽竖在 x 90 上
    expect(d).toContain('M90,25L75,25');
    expect(d).toContain('M90,17.5L90,32.5');
  });

  it('两个子层共用一份数据：box 与 point 叠在同一张图上互不清空', () => {
    const data = [boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [98] })];
    const { chart, layer } = boxChart(data, {
      children: [
        { type: 'box', id: 'box' },
        { type: 'point', id: 'dots' },
      ],
    });

    // point 子层读不到 outliers 数组，但两个子层都建了节点，且各自持有
    expect(chart.nodesOf('box').size).toBe(1);
    expect(chart.nodesOf('dots').size).toBe(1);
    expect(layer.getQueue().length).toBe(2);
    // 节点名前缀带子层 id，同 key 不互相覆盖
    expect([...chart.nodesOf('box').values()][0].name).toBe('mark-box-a');
    expect([...chart.nodesOf('dots').values()][0].name).toBe('mark-dots-a');
  });

  it('装箱子的行身份不随统计量变化：数据更新后仍是同一批节点', () => {
    const before = [boxOf('a', { min: 10, q1: 25, q2: 50, q3: 75, max: 90, outliers: [] })];
    const { chart } = boxChart(before);
    const first = [...chart.nodesOf('box').values()][0];

    // 观测变化 → 五数概括变化，但类别没变，所以还是同一个节点
    chart.setData([boxOf('a', { min: 5, q1: 20, q2: 40, q3: 60, max: 95, outliers: [99] })]).render();
    expect([...chart.nodesOf('box').values()][0]).toBe(first);
  });
});
