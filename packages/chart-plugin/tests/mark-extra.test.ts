import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, boxValueChannels, pointScale, cartesian, chartPlugin, createBoxMark, createErrorMark, createViolinMark, domainKeys, domainRange, errorMark, linearScale, logScale, CHART_LAYERS } from '../src/main';

import { installMockCanvas } from './helpers/canvas';

import type { ChartPluginOptions } from '../src/main';
import type { Layer, Node, PathShape, RectShape } from '@weiliang0121/rendx-engine';

beforeEach(() => {
  installMockCanvas();
});

vi.stubGlobal('Path2D', class Path2DStub {});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

const marksOf = (app: App) => app.getLayer(CHART_LAYERS.marks) as Layer;
const nodeOf = (chart: { nodes: ReadonlyMap<unknown, Node> }, key: string): Node => chart.nodes.get(key) as Node;

interface BoxRow {
  g: string;
  min: number;
  q1: number;
  q2: number;
  q3: number;
  max: number;
  outliers?: readonly unknown[];
}

const boxRow = (g: string, value: number): BoxRow => ({ g, min: value, q1: value, q2: value, q3: value, max: value, outliers: [] });

/** 箱线图：统计量直接放在行上（`groupBox` 的输出形状） */
function makeBox(data: readonly BoxRow[], options: ChartPluginOptions<BoxRow> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<BoxRow>({
    data,
    key: (row) => row.g,
    channels: {
      x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
      ...boxValueChannels(
        data.map((row) => ({
          x: row.g,
          datum: row,
          count: row.outliers?.length ?? 0,
          mean: row.q2,
          min: row.min,
          q1: row.q1,
          q2: row.q2,
          q3: row.q3,
          max: row.max,
          outliers: Array.isArray(row.outliers) ? row.outliers.filter((value): value is number => typeof value === 'number') : [],
        })),
        { range: [PLOT.height, 0] },
      ),
    },
    coord: cartesian(PLOT),
    markType: 'box',
    marks: [createBoxMark()],
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

describe('箱线 mark 的退回路径', () => {
  it('值轴没有 y 标度时退到统计量通道上的那个标度', () => {
    const data = [boxRow('a', 10), boxRow('b', 20)];
    const scale = linearScale({ domain: [0, 20], range: [PLOT.height, 0] });
    const { app, chart } = (() => {
      const app = new App({ width: 200, height: 200 });
      const chart = chartPlugin<BoxRow>({
        data,
        key: (row) => row.g,
        channels: {
          x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
          // 只给 q1 配标度：mark 要从这里借
          q1: { field: 'q1', scale: scale },
          q2: { field: 'q2' },
          q3: { field: 'q3' },
          min: { field: 'min' },
          max: { field: 'max' },
        },
        coord: cartesian(PLOT),
        markType: 'box',
        marks: [createBoxMark()],
      });
      app.use(chart);
      return { app, chart };
    })();

    const node = nodeOf(chart, 'a');
    expect(node.visible).toBe(true);
    // 箱体画出来了：路径以 M 开头、含四条边
    const shape = node.shape as PathShape;
    shape.build();
    expect(shape.d.startsWith('M')).toBe(true);
    expect(marksOf(app).children).toHaveLength(2);
  });

  it('类别轴没有带宽时按下限 1px 画：不因为量不出宽度就消失', () => {
    const data = [boxRow('a', 10), boxRow('b', 20)];
    const { chart } = (() => {
      const app = new App({ width: 200, height: 200 });
      const chart = chartPlugin<BoxRow>({
        data,
        key: (row) => row.g,
        channels: {
          // 点标度：带宽 0，但 key 仍然查得到
          x: { field: 'g', scale: (domain) => pointScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
          y: { field: 'q2', scale: linearScale({ domain: [0, 20], range: [PLOT.height, 0] }) },
          q1: { field: 'q1' },
          q2: { field: 'q2' },
          q3: { field: 'q3' },
          min: { field: 'min' },
          max: { field: 'max' },
        },
        coord: cartesian(PLOT),
        markType: 'box',
        marks: [createBoxMark()],
      });
      app.use(chart);
      return { chart };
    })();

    const node = nodeOf(chart, 'a');
    expect(node.visible).toBe(true);
  });

  it('统计量缺一个就整箱隐掉；数据回来又显示', () => {
    const data: BoxRow[] = [boxRow('a', 10), boxRow('b', 20)];
    const { chart } = makeBox(data);
    const node = nodeOf(chart, 'a');
    expect(node.visible).toBe(true);

    // q3 变空：四角缺一个
    chart.setData([{ ...boxRow('a', 10), q3: Number.NaN }, boxRow('b', 20)]);
    chart.render();
    expect(node.visible).toBe(false);

    chart.setData(data);
    chart.render();
    expect(node.visible).toBe(true);
  });

  it('值轴标度算不出坐标时隐掉（域不可解），恢复后重新显示', () => {
    const data: BoxRow[] = [boxRow('a', 10), boxRow('b', 20)];
    const app = new App({ width: 200, height: 200 });
    // 混号域的对数标度整支不可用：project 全是 undefined
    const broken = logScale({ domain: [-10, 10], range: [PLOT.height, 0] });
    const chart = chartPlugin<BoxRow>({
      data,
      key: (row) => row.g,
      channels: {
        x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'q2', scale: broken },
        q1: { field: 'q1' },
        q2: { field: 'q2' },
        q3: { field: 'q3' },
        min: { field: 'min' },
        max: { field: 'max' },
      },
      coord: cartesian(PLOT),
      markType: 'box',
      marks: [createBoxMark()],
    });
    app.use(chart);
    const node = nodeOf(chart, 'a');
    expect(node.visible).toBe(false);

    chart.setChannels({
      x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
      y: { field: 'q2', scale: linearScale({ domain: [0, 20], range: [PLOT.height, 0] }) },
      q1: { field: 'q1' },
      q2: { field: 'q2' },
      q3: { field: 'q3' },
      min: { field: 'min' },
      max: { field: 'max' },
      outliers: { field: 'outliers' },
    });
    chart.render();
    expect(node.visible).toBe(true);
  });

  it('异常点不是数组就当作没有；算不出坐标的那一个跳过', () => {
    const data: BoxRow[] = [
      // outliers 不是数组（脏数据）：不进方块那一段，也不抛错
      { ...boxRow('a', 10), outliers: 'not-an-array' as unknown as readonly unknown[] },
      { ...boxRow('b', 20), outliers: [5, 15, Number.NaN] },
    ];
    const { chart } = makeBox(data);
    const count = (key: string) => {
      const shape = nodeOf(chart, key).shape as PathShape;
      shape.build();
      // 小方块最后一段是 `...h-NvNz`：数 z 就是方块数
      return (shape.d.match(/z/gi) ?? []).length;
    };

    // 箱体本身一个 z、须端没有；异常点为 0 个时只有箱体那一个
    expect(count('a')).toBe(1);
    // 三个异常点里 NaN 那个被跳过：5 与 15 各画一个方块，加箱体共三段
    expect(count('b')).toBe(3);
  });

  it('boxValueChannels 既没 scale 也没 range 时抛错，给了就照用', () => {
    // boxValueChannels 收的是 groupBox 的输出（BoxDatum：x / datum / 五数 / 异常点）
    const boxes = [{ x: 'a', datum: boxRow('a', 10), count: 1, mean: 10, min: 10, q1: 10, q2: 10, q3: 10, max: 10, outliers: [] }];
    expect(() => boxValueChannels(boxes, { scale: undefined, range: undefined })).toThrow(/需要 range 或 scale/);

    const scale = linearScale({ domain: [0, 30], range: [100, 0] });
    const channels = boxValueChannels(boxes, { scale });
    expect(channels.y?.scale).toBe(scale);
    // 统计量通道都在
    expect(Object.keys(channels).sort()).toEqual(['max', 'min', 'outliers', 'q1', 'q2', 'q3', 'y']);
  });
});

describe('误差棒 mark 的退回路径', () => {
  const row = (g: string, lo: number, hi: number) => ({ g, lo, hi });

  it('值轴没有 y 标度时退到 lo / hi 上的标度', () => {
    const app = new App({ width: 200, height: 200 });
    const scale = linearScale({ domain: [0, 20], range: [PLOT.height, 0] });
    const chart = chartPlugin<{ g: string; lo: number; hi: number }>({
      data: [row('a', 5, 15)],
      key: (item) => item.g,
      channels: {
        x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        lo: { field: 'lo', scale },
        hi: { field: 'hi' },
      },
      coord: cartesian(PLOT),
      markType: 'errorbar',
      marks: [errorMark],
    });
    app.use(chart);

    const node = nodeOf(chart, 'a');
    expect(node.visible).toBe(true);
    const shape = node.shape as PathShape;
    shape.build();
    expect(shape.d.length).toBeGreaterThan(0);
  });

  it('值轴没有 y、也没有 lo 时退到 hi 上的标度', () => {
    const app = new App({ width: 200, height: 200 });
    const scale = linearScale({ domain: [0, 20], range: [PLOT.height, 0] });
    const chart = chartPlugin<{ g: string; lo: number; hi: number }>({
      data: [row('a', 5, 15)],
      key: (item) => item.g,
      channels: {
        x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        // 只有 hi 带标度：lo 与 hi 必须共用同一个实例，mark 从 hi 借
        hi: { field: 'hi', scale },
        lo: { field: 'lo' },
      },
      coord: cartesian(PLOT),
      markType: 'errorbar',
      marks: [createErrorMark()],
    });
    app.use(chart);

    expect(nodeOf(chart, 'a').visible).toBe(true);
  });

  it('类别轴没有 bandwidth 方法时帽宽按下限 0.5px', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ g: string; lo: number; hi: number }>({
      data: [row('a', 5, 15)],
      key: (item) => item.g,
      channels: {
        x: { field: 'g', scale: (domain) => pointScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'lo', scale: linearScale({ domain: [0, 20], range: [PLOT.height, 0] }) },
        lo: { field: 'lo' },
        hi: { field: 'hi' },
      },
      coord: cartesian(PLOT),
      markType: 'errorbar',
      marks: [createErrorMark()],
    });
    app.use(chart);

    expect(nodeOf(chart, 'a').visible).toBe(true);
  });
});

describe('小提琴 mark 的退化轮廓', () => {
  interface ViolinRow {
    g: string;
    points: readonly unknown[];
    maxDensity: number;
  }
  const withPoints = (g: string, points: readonly unknown[], maxDensity = 1): ViolinRow => ({ g, points, maxDensity });

  function makeViolin(data: readonly ViolinRow[], options: ChartPluginOptions<ViolinRow> = {}) {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<ViolinRow>({
      data,
      key: (row) => row.g,
      channels: {
        x: { field: 'g', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'maxDensity', scale: linearScale({ domain: [0, 100], range: [PLOT.height, 0] }) },
        points: { field: 'points' },
        maxDensity: { field: 'maxDensity' },
      },
      coord: cartesian(PLOT),
      markType: 'violin',
      marks: [createViolinMark()],
      ...options,
    });
    app.use(chart);
    return { app, chart };
  }

  it('正常轮廓画成一条闭合路径', () => {
    const { chart } = makeViolin([
      withPoints('a', [
        { value: 0, density: 0 },
        { value: 50, density: 1 },
        { value: 100, density: 0 },
      ]),
    ]);

    const shape = nodeOf(chart, 'a').shape as PathShape;
    shape.build();
    expect(shape.d.trim().endsWith('Z')).toBe(true);
  });

  it('采点里有非对象或缺值的项就跳过，轮廓照样出', () => {
    const { chart } = makeViolin([withPoints('a', [null, 'oops', { value: 0, density: 0 }, { value: Number.NaN, density: 1 }, { value: 50, density: 1 }, { value: 100, density: 0 }])]);

    const shape = nodeOf(chart, 'a').shape as PathShape;
    shape.build();
    expect(shape.d.length).toBeGreaterThan(0);
  });

  it('密度全是 0：两侧落在同一点上，重复点并掉后不足三个就隐掉', () => {
    const { app, chart } = makeViolin([
      withPoints('a', [
        // 密度 0 且值也相同：左右两侧的折点全落在同一点上，并完只剩一个
        { value: 50, density: 0 },
        { value: 50, density: 0 },
      ]),
    ]);
    const node = nodeOf(chart, 'a');
    expect(node.visible).toBe(false);

    // 换成有峰的数据：同一节点重新显示
    chart.setData([
      withPoints('a', [
        { value: 0, density: 0 },
        { value: 50, density: 1 },
        { value: 100, density: 0 },
      ]),
    ]);
    chart.render();
    expect(node.visible).toBe(true);
    expect(marksOf(app).children.length).toBeGreaterThan(0);
  });

  it('shared 峰高缺失或不为正时隐掉（没有尺子就画不出宽度）', () => {
    const { chart } = makeViolin([withPoints('a', [{ value: 50, density: 1 }], 0)]);

    expect(nodeOf(chart, 'a').visible).toBe(false);
  });

  it('类别轴缺失时也会隐掉：先判中心再判轮廓', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<ViolinRow>({
      data: [
        withPoints('a', [
          { value: 0, density: 0 },
          { value: 50, density: 1 },
        ]),
      ],
      key: (row) => row.g,
      channels: {
        // 没有 x 的标度：centerAt 是 undefined
        x: { field: 'g' },
        y: { field: 'maxDensity', scale: linearScale({ domain: [0, 100], range: [PLOT.height, 0] }) },
        points: { field: 'points' },
        maxDensity: { field: 'maxDensity' },
      },
      coord: cartesian(PLOT),
      markType: 'violin',
      marks: [createViolinMark()],
    });
    app.use(chart);

    expect(nodeOf(chart, 'a').visible).toBe(false);
  });
});

describe('基线的读法', () => {
  it('行上的 <通道>0 不是数字时退回通道配置的 baseline', () => {
    interface StackRow {
      m: string;
      v: number;
      y0: string | number;
    }
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<StackRow>({
      data: [{ m: 'a', v: 20, y0: 'oops' }],
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', baseline: 10, scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
    });
    app.use(chart);

    const node = nodeOf(chart, 'a');
    const shape = node.shape as RectShape;
    // 基线 10、值 20、域 [0,20]：柱底在 plot 中线，高度半条 plot
    expect(shape.y).toBeCloseTo(0, 6);
    expect(shape.height).toBeCloseTo(50, 6);
  });
});
