import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, createBarMark, domainKeys, domainRange, linearScale, sqrtScale, CHART_LAYERS } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { AreaShape, CircleShape, CurveShape, Layer, RectShape } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

interface BarRow {
  m: string;
  v: number | null;
  y0?: number;
}

/** 类别 x + 数值 y 的最小柱状图；y 的域从数据聚合、基线 0 */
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
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

const ALL_KEYS = (count: number): BarRow[] => Array.from({ length: count }, (_, i) => ({ m: `k${i}`, v: i }));

/** 只数 create 次数、不做几何的 mark：用来观察 join 到底建了多少节点 */
function countingBar(counter: { create: number }) {
  return {
    type: 'bar',
    create() {
      counter.create += 1;
      return Node.create('rect', { fill: '#000' });
    },
    update() {},
  };
}

describe('chart-plugin / P3 mark 几何', () => {
  it('基线算进域：柱底落在 y(0) 上', () => {
    const { chart, layer } = barChart([
      { m: 'a', v: 20 },
      { m: 'b', v: 80 },
    ]);

    // 域被基线拉到 0：否则 0 落在域外，柱底会跑到 plot 外面
    expect(chart.domains.y).toEqual({ type: 'continuous', min: 0, max: 80, count: 2 });
    expect(chart.scales.y.map(0)).toBe(100);
    expect(chart.scales.y.map(80)).toBe(0);

    const queue = layer.getQueue();
    expect(queue).toHaveLength(2);
    const bar = queue[0].shape as RectShape;
    expect(bar.y).toBe(75); // y(20) = 75
    expect(bar.height).toBe(25); // 从 75 到基线 100
    expect(bar.width).toBe(50); // 两个类别，带宽 50
  });

  it('行上的 y0 覆盖基线：堆叠图中段柱子的底是前一段的顶', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<BarRow>({
      data: [
        { m: 'a', v: 30, y0: 20 },
        { m: 'b', v: 80 },
      ],
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
        y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [domainRange(domain)[0], domainRange(domain)[1]], range: [100, 0] }) },
        // 基线也可以逐行给：声明一个 y0 通道即可，不必改标度
        y0: { field: 'y0' },
      },
      coord: cartesian(PLOT),
    });
    app.use(chart);
    const bar = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue()[0].shape as RectShape;
    // y(20)=75、y(30)=62.5 → 顶在 62.5、高 12.5
    expect(bar.y).toBeCloseTo(62.5, 6);
    expect(bar.height).toBeCloseTo(12.5, 6);
  });

  it('缺值不画但保留节点身份：数据回来后仍是同一个节点', () => {
    const { chart, layer } = barChart([
      { m: 'a', v: 20 },
      { m: 'b', v: null },
    ]);
    const node = chart.nodes.get('b') as Node;
    expect(node).toBeDefined();
    expect(node.visible).toBe(false);
    // 不可见的节点仍在队列里（隐藏发生在绘制时），所以数可见的
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(1);

    chart.setData([
      { m: 'a', v: 20 },
      { m: 'b', v: 40 },
    ]);
    chart.render();

    expect(chart.nodes.get('b')).toBe(node);
    expect(node.visible).toBe(true);
    expect(layer.getQueue().filter((item) => item.visible)).toHaveLength(2);
  });

  it('横向条形图把数值放在 x 轴上', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<BarRow>({
      data: [
        { m: 'a', v: 50 },
        { m: 'b', v: 100 },
      ],
      key: (row) => row.m,
      channels: {
        x: { field: 'v', baseline: 0, scale: () => linearScale({ domain: [0, 100], range: [0, 100] }) },
        y: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
      },
      coord: cartesian(PLOT),
      marks: [createBarMark<BarRow>({ valueAxis: 'x' })],
    });
    app.use(chart);

    const bar = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue()[0].shape as RectShape;
    expect(bar.x).toBe(0);
    expect(bar.width).toBe(50);
    expect(bar.height).toBe(50); // 带宽
    expect(bar.y).toBe(0); // 第一格中心 25，上下各 25
  });

  it('散点 mark 把圆心放在 (x, y) 上', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ x: number; y: number }>({
      data: [{ x: 25, y: 75 }],
      channels: {
        x: { field: 'x', scale: () => linearScale({ domain: [0, 100], range: [0, 100] }) },
        y: { field: 'y', scale: () => linearScale({ domain: [0, 100], range: [0, 100] }) },
      },
      coord: cartesian(PLOT),
      markType: 'point',
    });
    app.use(chart);

    const circle = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue()[0].shape as CircleShape;
    expect(circle.cx).toBe(25);
    expect(circle.cy).toBe(75);
    expect(circle.r).toBe(3);
  });

  it('尺寸通道把值映射成半径：sqrt 标度让面积正比于数值', () => {
    interface Bubble {
      x: number;
      y: number;
      pop: number | null;
    }
    const bubbles: Bubble[] = [
      { x: 25, y: 75, pop: 400 },
      { x: 50, y: 50, pop: 100 },
      { x: 75, y: 25, pop: null },
    ];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Bubble>({
      data: bubbles,
      channels: {
        x: { field: 'x', scale: () => linearScale({ domain: [0, 100], range: [0, 100] }) },
        y: { field: 'y', scale: () => linearScale({ domain: [0, 100], range: [100, 0] }) },
        // 域从数据聚合，range 是半径像素：由调用方给定，不去看别的点有多大
        size: { field: 'pop', scale: () => sqrtScale({ domain: [0, 400], range: [3, 13] }) },
      },
      coord: cartesian(PLOT),
      markType: 'point',
    });
    app.use(chart);

    const queue = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue();
    expect((queue[0].shape as CircleShape).r).toBeCloseTo(13); // 域上界
    expect((queue[1].shape as CircleShape).r).toBeCloseTo(8); // sqrt(100/400) = 0.5 → 3 + 10 × 0.5
    // 缺值不隐藏这个点：半径退回默认值，x / y 仍然读得出来
    expect(queue[2].visible).toBe(true);
    expect((queue[2].shape as CircleShape).r).toBe(3);
  });

  it('没有尺寸标度时半径恒定，不猜一个映射', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ x: number; y: number; pop: number }>({
      data: [{ x: 25, y: 75, pop: 400 }],
      key: (row) => row.x,
      channels: {
        x: { field: 'x', scale: () => linearScale({ domain: [0, 100], range: [0, 100] }) },
        y: { field: 'y', scale: () => linearScale({ domain: [0, 100], range: [100, 0] }) },
        size: { field: 'pop' },
      },
      coord: cartesian(PLOT),
      markType: 'point',
    });
    app.use(chart);

    const circle = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue()[0].shape as CircleShape;
    expect(circle.r).toBe(3);
  });
});

describe('chart-plugin / P3 系列 mark', () => {
  interface SeriesRow {
    x: number;
    y: number | null;
    s: string;
  }

  function seriesChart(data: readonly SeriesRow[], markType: 'line' | 'area') {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<SeriesRow>({
      data,
      key: (row) => `${row.s}-${row.x}`,
      channels: {
        x: { field: 'x', scale: () => linearScale({ domain: [0, 4], range: [0, 100] }) },
        y: { field: 'y', baseline: 0, scale: () => linearScale({ domain: [0, 100], range: [100, 0] }) },
        series: { field: 's' },
      },
      coord: cartesian(PLOT),
      markType,
    });
    app.use(chart);
    return { chart, layer: app.getLayer(CHART_LAYERS.marks) as Layer };
  }

  it('折线和面积图按各自的类别域排序，重复类别保持输入顺序', () => {
    const data = [
      { m: '三', v: 30 },
      { m: '一', v: 10 },
      { m: '二', v: 20 },
      { m: '一', v: 40 },
    ];
    const band = (...domain: string[]) => bandScale({ domain, range: [0, 180] });
    const { chart } = barChart(data, {
      key: (_, i) => i,
      scales: { x: band('一', '二', '三'), y: linearScale({ domain: [0, 100], range: [100, 0] }) },
      children: [{ type: 'line' }, { type: 'area', scales: { x: band('三', '二', '一') } }],
    });
    const line = [...chart.seriesNodesOf('line').values()][0].shape as CurveShape;
    const area = [...chart.seriesNodesOf('area').values()][0].shape as AreaShape;
    expect(line.segments[0]).toEqual([
      [30, 90],
      [30, 60],
      [90, 80],
      [150, 70],
    ]);
    expect(area.upperSegments[0]).toEqual([
      [30, 70],
      [90, 80],
      [150, 90],
      [150, 60],
    ]);
    chart.setWindow({}).render();
    expect(area.upperSegments[0]).toEqual([
      [30, 70],
      [90, 80],
      [150, 90],
      [150, 60],
    ]);
  });

  it('类别横轴缺值是断点，折线和面积只在各自连续段内排序', () => {
    const data = ['B', 'A', '缺失', 'D', 'C'].map((m) => ({ m, v: 50 }));
    const { chart } = barChart(data, {
      channels: {
        x: { field: (row) => (row.m === '缺失' ? null : row.m), scale: bandScale({ domain: ['A', 'B', 'C', 'D'], range: [0, 100] }) },
        y: { field: 'v', scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
      },
      children: [{ type: 'line' }, { type: 'area' }],
    });
    const line = [...chart.seriesNodesOf('line').values()][0].shape as CurveShape;
    const area = [...chart.seriesNodesOf('area').values()][0].shape as AreaShape;
    expect(line.segments.map((segment) => segment.map(([x]) => x))).toEqual([
      [12.5, 37.5],
      [62.5, 87.5],
    ]);
    expect(area.upperSegments).toEqual(line.segments);
    expect(area.lowerSegments).toHaveLength(2);
  });

  it('空字符串可作为类别，窗口内的柱形、逻辑命中和刷选一致', () => {
    const { chart } = barChart(
      [
        { m: '', v: 10 },
        { m: 'B', v: 20 },
      ],
      { window: {}, brush: {} },
    );
    expect(chart.keys).toEqual(['', 'B']);
    expect(chart.nodes.get('')!.visible).toBe(true);
    expect(chart.hitTest(25, 75)?.key).toBe('');
    chart.startBrush(0, 50);
    chart.brushTo(50, 50);
    expect(chart.endBrush()?.keys).toEqual(['']);
  });

  it('窗口缩放仅重新解析可见行，重复类别不会复制系列中的点', () => {
    const data = Array.from({ length: 300 }, (_, i) => ({ m: String(i >> 1), v: (i % 2) + 1 }));
    const band = (...domain: string[]) => bandScale({ domain, range: [0, 100] });
    let reads = 0;
    const { chart } = barChart(data, {
      key: (_, i) => i,
      channels: {
        x: {
          field: (row) => {
            reads++;
            return row.m;
          },
          scale: band('0', '1'),
        },
        y: { field: 'v', scale: linearScale({ domain: [0, 2], range: [100, 0] }) },
        series: { field: 'v' },
      },
      markType: 'line',
      window: {},
    });
    const first = chart.seriesNodes.get(1);
    reads = 0;
    chart.setScales({ x: band('3', '2', '3') }).render();
    expect(reads).toBe(4);
    expect(chart.windowRange).toEqual({ start: 0, end: 4 });
    expect(chart.seriesNodes.get(1)).toBe(first);
    for (const node of chart.seriesNodes.values()) {
      const points = (node.shape as CurveShape).segments[0];
      expect(points).toHaveLength(2);
      expect(points[0][0]).toBeLessThan(points[1][0]);
    }
  });

  it('一个系列一个节点，组内按 x 升序（数据乱序也一样）', () => {
    const { chart, layer } = seriesChart(
      [
        { x: 2, y: 60, s: 'a' },
        { x: 0, y: 20, s: 'a' },
        { x: 1, y: 40, s: 'a' },
        { x: 1, y: 10, s: 'b' },
      ],
      'line',
    );

    expect(chart.seriesNodes.size).toBe(2);
    expect(layer.getQueue()).toHaveLength(2);

    const curve = (chart.seriesNodes.get('a') as Node).shape as CurveShape;
    expect(curve.segments).toHaveLength(1);
    // x = 0 / 1 / 2 在 domain [0,4] → range [0,100] 下是 0 / 25 / 50
    expect(curve.segments[0].map(([x]) => x)).toEqual([0, 25, 50]);
  });

  it('缺值处断开成多段，不把两个远点连成假线段', () => {
    const { chart } = seriesChart(
      [
        { x: 0, y: 20, s: 'a' },
        { x: 1, y: null, s: 'a' },
        { x: 2, y: 60, s: 'a' },
      ],
      'line',
    );
    const curve = (chart.seriesNodes.get('a') as Node).shape as CurveShape;
    expect(curve.segments).toHaveLength(2);
    expect(curve.segments[0]).toHaveLength(1);
    expect(curve.segments[1]).toHaveLength(1);
  });

  it('面积 mark 的上下边界成对断开', () => {
    const { chart } = seriesChart(
      [
        { x: 0, y: 40, s: 'a' },
        { x: 1, y: 60, s: 'a' },
        { x: 2, y: null, s: 'a' },
        { x: 3, y: 80, s: 'a' },
      ],
      'area',
    );
    const area = (chart.seriesNodes.get('a') as Node).shape as AreaShape;
    expect(area.upperSegments).toHaveLength(2);
    expect(area.lowerSegments).toHaveLength(2);
    // 下边界贴着基线 y(0) = 100
    expect(area.lowerSegments[0][0][1]).toBe(100);
  });

  it('细线默认不参与命中，矩形柱默认参与', () => {
    const { chart } = seriesChart([{ x: 0, y: 20, s: 'a' }], 'line');
    expect((chart.seriesNodes.get('a') as Node).pointerEvents).toBe(false);

    const bars = barChart([{ m: 'a', v: 20 }]);
    expect((bars.chart.nodes.get('a') as Node).pointerEvents).toBe(true);
  });

  it('没有系列通道时整张图算一个系列', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ x: number; y: number }>({
      data: [
        { x: 0, y: 20 },
        { x: 1, y: 40 },
      ],
      channels: {
        x: { field: 'x', scale: () => linearScale({ domain: [0, 1], range: [0, 100] }) },
        y: { field: 'y', scale: () => linearScale({ domain: [0, 40], range: [100, 0] }) },
      },
      coord: cartesian(PLOT),
      markType: 'line',
    });
    app.use(chart);
    expect(chart.seriesNodes.size).toBe(1);
  });

  it('切回逐行 mark 时系列节点被清掉', () => {
    const { chart, layer } = seriesChart([{ x: 0, y: 20, s: 'a' }], 'line');
    expect(layer.getQueue()).toHaveLength(1);

    chart.setMarkType('bar');
    chart.render();

    expect(chart.seriesNodes.size).toBe(0);
    expect(chart.nodes.size).toBe(1);
  });
});

describe('chart-plugin / P3 节点池', () => {
  it('100 → 110 只新增 10 个节点，旧节点引用不变', () => {
    const counter = { create: 0 };
    const { chart } = barChart(ALL_KEYS(100), { marks: [countingBar(counter)] });
    expect(counter.create).toBe(100);
    const before = new Map([...chart.nodes].map(([key, node]) => [key, node]));

    chart.setData(ALL_KEYS(110));
    chart.render();

    expect(counter.create).toBe(110);
    expect(chart.nodes.size).toBe(110);
    for (const [key, node] of before) expect(chart.nodes.get(key)).toBe(node);
  });

  it('100 → 90：节点与 key 表一起清掉，不进池', () => {
    const { chart, layer } = barChart(ALL_KEYS(100));

    chart.setData(ALL_KEYS(90));
    chart.render();

    expect(chart.nodes.size).toBe(90);
    expect(chart.nodes.has('k95')).toBe(false);
    expect(layer.getQueue()).toHaveLength(90);
    expect(chart.lastJoin.remove).toHaveLength(10);
    expect(chart.lastJoin.park).toHaveLength(0);
  });

  it('窗口平移：出窗的节点进池，移回来时复用', () => {
    const counter = { create: 0 };
    const data = Array.from({ length: 100 }, (_, i) => ({ t: i, v: i }));
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ t: number; v: number }>({
      data,
      key: (row) => row.t,
      channels: {
        x: { field: 't', scale: () => linearScale({ domain: [0, 9], range: [0, 100] }) },
        y: { field: 'v', scale: () => linearScale({ domain: [0, 100], range: [100, 0] }) },
      },
      coord: cartesian(PLOT),
      window: {},
      marks: [countingBar(counter)],
    });
    app.use(chart);
    expect(counter.create).toBe(10);

    // 窗口右移一位：出窗一个进池、进来一个新建的（它从没建过）
    chart.setScales({ x: linearScale({ domain: [1, 10], range: [0, 100] }) });
    chart.render();
    expect(chart.lastJoin.park).toHaveLength(1);
    expect(chart.lastJoin.enter).toHaveLength(1);
    expect(counter.create).toBe(11);

    // 移回去：从池里捡回来，不该再创建
    chart.setScales({ x: linearScale({ domain: [0, 9], range: [0, 100] }) });
    chart.render();
    expect(chart.lastJoin.reenter).toHaveLength(1);
    expect(counter.create).toBe(11);
  });
});

describe('chart-plugin / P3 边界', () => {
  it('mark 源码不依赖 rendx-dom：宽度只能来自声明，不能来自字体', () => {
    const dir = join(process.cwd(), 'packages/chart-plugin/src/mark');
    for (const file of readdirSync(dir)) {
      expect(readFileSync(join(dir, file), 'utf8')).not.toContain('@weiliang0121/rendx-dom');
    }
  });

  it('源码里不出现 lineWidth：渲染层认的线宽属性是 strokeWidth', () => {
    // canvas 读 strokeWidth 赋给 ctx.lineWidth，svg 把它转成 stroke-width。
    // 写成 lineWidth 两个后端都不认，也不报错——粗细永远停在 1。静默失效只能靠扫源码挡住。
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return entry.name.endsWith('.ts') ? [full] : [];
      });
    const root = join(process.cwd(), 'packages/chart-plugin/src');
    const files = walk(root);
    expect(files.length).toBeGreaterThan(20);

    const offenders = files.filter((file) => readFileSync(file, 'utf8').includes('lineWidth'));
    expect(offenders.map((file) => file.slice(root.length + 1))).toEqual([]);
  });
});
