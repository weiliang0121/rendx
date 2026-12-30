import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, brushBox, cartesian, chartPlugin, containsPoint, domainKeys, domainRange, defaultTooltipLines, linearScale, logicalHit, tooltipLayout, CHART_LAYERS } from '../src/main';

import { installMockCanvas } from './helpers/canvas';

import type { HitQuery, LogicalHit } from '../src/main';
import type { ChartPluginOptions } from '../src/main';
import type { Layer, Node, RectShape, TextShape } from '@weiliang0121/rendx-engine';

beforeEach(() => {
  installMockCanvas();
  vi.stubGlobal('Path2D', class Path2DStub {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLOT = { x: 10, y: 10, width: 100, height: 100 };

interface Row {
  m: string;
  v: number;
}

const rows = (values: readonly number[]): Row[] => values.map((v, i) => ({ m: String.fromCharCode(65 + i), v }));

/** 纯函数用：100px 宽的 band、y 向上为 [100, 0] */
function queryOf(values: readonly number[]): HitQuery {
  const x = bandScale({ domain: values.map((_, i) => String.fromCharCode(65 + i)), range: [0, 100] });
  const y = linearScale({ domain: [0, 100], range: [100, 0] });
  return {
    coord: cartesian(PLOT),
    scales: { x, y },
    rows: values.map((v, i) => ({ key: String.fromCharCode(65 + i), index: i, values: { x: String.fromCharCode(65 + i), y: v } })),
  };
}

function makeChart(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100], paddingInner: 0 }) },
      y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
    },
    coord: cartesian(PLOT),
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

const overlay = (app: App) => app.getLayer(CHART_LAYERS.overlay) as Layer;

describe('logicalHit（纯函数）', () => {
  it('类别轴：整列都算命中，最近类别中心决定归属', () => {
    const query = queryOf([10, 20, 30, 40]);
    // 4 个类别各 25 宽，中心在 12.5 / 37.5 / 62.5 / 87.5
    const hit = logicalHit(query, PLOT.x + 12.5, PLOT.y + 50) as LogicalHit;
    expect(hit.rows[0].key).toBe('A');
    // 中心偏右一点仍然算 A，偏过中点才算 B
    expect((logicalHit(query, PLOT.x + 24, PLOT.y + 50) as LogicalHit).rows[0].key).toBe('A');
    expect((logicalHit(query, PLOT.x + 26, PLOT.y + 50) as LogicalHit).rows[0].key).toBe('B');
  });

  it('类别轴：反解值就是那个类别，y 是指针反解出来的值（不是行的值）', () => {
    const query = queryOf([10, 20, 30, 40]);
    const hit = logicalHit(query, PLOT.x + 12.5, PLOT.y + 10) as LogicalHit;
    expect(hit.x).toBe('A');
    // plot 高 100、y 域 [0,100]：从顶往下 10px → 90
    expect(hit.y).toBeCloseTo(90, 6);
  });

  it('连续轴：取像素距离最近的一行，radius 之外算没命中', () => {
    const x = linearScale({ domain: [0, 100], range: [0, 100] });
    const y = linearScale({ domain: [0, 100], range: [100, 0] });
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: { x, y },
      rows: [
        { key: 'a', index: 0, values: { x: 10, y: 50 } },
        { key: 'b', index: 1, values: { x: 60, y: 50 } },
      ],
    };
    expect((logicalHit(query, PLOT.x + 14, PLOT.y + 50) as LogicalHit).rows[0].key).toBe('a');
    expect((logicalHit(query, PLOT.x + 54, PLOT.y + 50) as LogicalHit).rows[0].key).toBe('b');
    // 距离 a 有 30px：给了 radius 就不算命中
    expect(logicalHit({ ...query, radius: 5 }, PLOT.x + 40, PLOT.y + 50)).toBeNull();
    expect(logicalHit({ ...query, radius: 40 }, PLOT.x + 40, PLOT.y + 50)).not.toBeNull();
  });

  it('没有这个通道的标度就没有命中', () => {
    const query = queryOf([10]);
    expect(logicalHit({ ...query, scales: { y: query.scales.y } }, PLOT.x + 10, PLOT.y + 10)).toBeNull();
  });

  it('containsPoint：边界算内，轴带与标题带在外', () => {
    expect(containsPoint(PLOT, PLOT.x, PLOT.y)).toBe(true);
    expect(containsPoint(PLOT, PLOT.x + PLOT.width, PLOT.y + PLOT.height)).toBe(true);
    expect(containsPoint(PLOT, PLOT.x - 1, PLOT.y + 5)).toBe(false);
  });
});

describe('hitTest（插件）', () => {
  it('命中的行带 datum 与每个子层的值；snap 吸附到那一列', () => {
    const { chart } = makeChart(rows([10, 20, 30]));
    const hit = chart.hitTest(PLOT.x + 50, PLOT.y + 60);
    expect(hit).not.toBeNull();
    expect(hit?.key).toBe('B');
    expect(hit?.datum).toEqual({ m: 'B', v: 20 });
    expect(hit?.values.bar).toMatchObject({ x: 'B', y: 20 });
    expect(hit?.axis).toBe('x');
    // 3 个类别各 33.33 宽：B 的中心 = 16.67 + 33.33 = 50
    expect(hit?.snap[0]).toBeCloseTo(PLOT.x + 50, 6);
    // 另一轴取指针位置
    expect(hit?.snap[1]).toBeCloseTo(PLOT.y + 60, 6);
  });

  it('指针不在 plot 里就没有命中：轴带上不弹提示', () => {
    const { chart } = makeChart(rows([10, 20, 30]));
    expect(chart.hitTest(PLOT.x - 6, PLOT.y + 40)).toBeNull();
    expect(chart.hitTest(PLOT.x + 40, PLOT.y + PLOT.height + 8)).toBeNull();
  });

  it('多子层：一次拿到柱与线两列值', () => {
    const data: Row[] = rows([10, 20, 30]);
    const { chart } = makeChart(data, {
      children: [{ type: 'bar' }, { type: 'line', id: 'trend', channels: { y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) } } }],
    });
    const hit = chart.hitTest(PLOT.x + 50, PLOT.y + 40);
    expect(Object.keys(hit?.values ?? {}).sort()).toEqual(['bar', 'trend']);
    expect(hit?.values.trend.y).toBe(20);
  });

  it('系列 mark 也能命中：数据来自通道，不靠节点', () => {
    const x = linearScale({ domain: [0, 100], range: [0, 100] });
    const { chart } = makeChart(
      [
        { m: '10', v: 30 },
        { m: '50', v: 60 },
        { m: '90', v: 20 },
      ],
      {
        markType: 'line',
        channels: { x: { field: 'm', type: 'continuous', scale: x }, y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) } },
        tooltip: { width: 80, lineHeight: 14 },
      },
    );
    // 线只有一个节点、路径还细，节点命中点不中；逻辑命中按 x 就近
    const hit = chart.hitTest(PLOT.x + 48, PLOT.y + 40);
    expect(hit?.key).toBe('50');
    expect(hit?.values.line.y).toBe(60);
  });

  it('窗口外的行不参与命中：指针停在远处也不会命中被滤掉的那行', () => {
    // x 的域由调用方定死成 [0, 60]：窗口就是它，m = 90 的行不建节点
    const x = linearScale({ domain: [0, 60], range: [0, 100] });
    const { chart } = makeChart(
      [
        { m: '10', v: 30 },
        { m: '50', v: 60 },
        { m: '90', v: 20 },
      ],
      {
        channels: { x: { field: 'm', type: 'continuous', scale: x }, y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) } },
        window: {},
      },
    );
    // 窗口外的行不建节点：三行数据只画出两个
    expect(chart.nodes.size).toBe(2);
    // 指针在最右边：几何上离 90 最近，但那一行不在窗口里，只能落到 50
    expect(chart.hitTest(PLOT.x + 99, PLOT.y + 40)?.key).toBe('50');
    expect(chart.hitTest(PLOT.x + 20, PLOT.y + 40)?.key).toBe('10');
  });

  it('facet：命中落在指针所在的那一格，域是共享的所以两格的类别位置一致', () => {
    const data: Row[] = [
      { m: 'A', v: 10 },
      { m: 'B', v: 20 },
      { m: 'C', v: 30 },
      { m: 'D', v: 40 },
    ];
    const { chart } = makeChart(data, {
      // 位置标度的 range 必须按这一格的宽度给：写死 100 的话柱子会溢出到右边那格里
      channels: {
        x: { field: 'm', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0 }) },
        y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
      },
      facet: { field: (_row, index) => (index < 2 ? '左' : '右'), columns: 2, gap: { x: 0, y: 0 } },
    });
    expect(chart.panels).toEqual(['左', '右']);
    expect(chart.keys).toEqual(['A', 'B']);
    expect(chart.keysOf(undefined, '右')).toEqual(['C', 'D']);

    // 两格各 50 宽，域都是 A..D：类别中心在 6.25 / 18.75 / 31.25 / 43.75（相对格宽）
    const left = chart.hitTest(PLOT.x + 6, PLOT.y + 40);
    expect(left?.panel).toBe('左');
    expect(left?.key).toBe('A');
    // 右格里同样的位置就是 C：域共享，所以两格的刻度位置是同一套
    const right = chart.hitTest(PLOT.x + 50 + 31, PLOT.y + 40);
    expect(right?.panel).toBe('右');
    expect(right?.key).toBe('C');
    // 但行不共享：右格里 A 那一列是空的，命中不到 A
    expect(chart.hitTest(PLOT.x + 50 + 6, PLOT.y + 40)).toBeNull();
    // 显式指面板只限定“哪一格”，像素仍按那一格的 plot 解释
    expect(chart.hitTest(PLOT.x + 50 + 31, PLOT.y + 40, { panel: '右' })?.key).toBe('C');
  });

  it('行表按版本缓存：同一份数据重复命中复用同一批行对象', () => {
    const { chart } = makeChart(rows([10, 20, 30]));
    const first = chart.hitTest(PLOT.x + 50, PLOT.y + 40);
    const again = chart.hitTest(PLOT.x + 50, PLOT.y + 40);
    expect(again).not.toBeNull();
    // 命中结果本身是逐次新建的（datum / snap 跟着指针走），行对象是同一批：
    // 每次 pointermove 重造一遍 10k 个 row + values，正是端到端里那 0.9ms
    expect(again?.rows[0]).toBe(first?.rows[0]);
    expect(again).not.toBe(first);
  });

  it('数据换了之后行表重建：新行能命中，旧的不在了', () => {
    const { chart } = makeChart(rows([10, 20, 30]));
    expect(chart.hitTest(PLOT.x + 10, PLOT.y + 40)?.key).toBe('A');
    chart.setData([{ m: 'Z', v: 99 }]).render();
    const hit = chart.hitTest(PLOT.x + 50, PLOT.y + 40);
    expect(hit?.key).toBe('Z');
    expect(hit?.values.bar).toMatchObject({ x: 'Z', y: 99 });
  });

  it('通道换了之后行表按新通道重建：values 不是缓存里那份旧的', () => {
    const data = rows([10, 20, 30]).map((row, i) => ({ ...row, w: (i + 1) * 7 }));
    const { chart } = makeChart(data);
    expect(chart.hitTest(PLOT.x + 50, PLOT.y + 40)?.values.bar.y).toBe(20);
    // 数据没变、只有通道换了：版本号要能单独把行表打掉，否则提示里还是旧字段
    chart.setChannels({
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100], paddingInner: 0 }) },
      y: { field: 'w', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
    });
    expect(chart.hitTest(PLOT.x + 50, PLOT.y + 40)?.values.bar.y).toBe(14);
  });
});

describe('tooltip', () => {
  it('hoverAt 建节点并写内容；节点按行复用', () => {
    const { app, chart } = makeChart(rows([10, 20, 30]), { tooltip: { width: 80, lineHeight: 14 } });
    expect(chart.hover).toBeNull();
    expect(overlay(app).children.length).toBe(0);

    chart.hoverAt(PLOT.x + 50, PLOT.y + 60);
    const texts = chart.tooltipNodes.filter((node) => node.shape.command === 'text') as Node[];
    expect((texts[0].shape as TextShape).text).toBe('B');
    expect((texts[1].shape as TextShape).text).toBe('bar 20');
    const first = chart.tooltipNodes[0];

    // 换一列：还是同一批节点，只是文本变了
    chart.hoverAt(PLOT.x + 90, PLOT.y + 60);
    expect(chart.tooltipNodes[0]).toBe(first);
    expect((texts[0].shape as TextShape).text).toBe('C');

    // 收起：节点留着但不再绘制（池不改，getter 只说“现在没有”）
    chart.hoverAt(null);
    expect(chart.hover).toBeNull();
    expect(first.display).toBe(false);
    expect(overlay(app).children.includes(first)).toBe(true);
    expect(chart.tooltipNodes).toHaveLength(0);
  });

  it('盒子宽度、行高、内边距都是给定量：位置由它们算出来', () => {
    const { chart } = makeChart(rows([10, 20, 30]), { tooltip: { width: 60, lineHeight: 14, padding: 6, offset: [10, 10], fontSize: 10 } });
    chart.hoverAt(PLOT.x + 12, PLOT.y + 12);
    const box = chart.tooltipNodes[0].shape as RectShape;
    expect(box.width).toBe(60);
    // 两行：6 * 2 + 14 * 2
    expect(box.height).toBe(40);
    expect(box.x).toBe(PLOT.x + 22);
    expect(box.y).toBe(PLOT.y + 22);
  });

  it('靠近右下边时盒子翻到左侧上方，并钳在 plot 内', () => {
    const { chart } = makeChart(rows([10, 20, 30]), { tooltip: { width: 80, lineHeight: 14, padding: 6, offset: [10, 10], fontSize: 10 } });
    chart.hoverAt(PLOT.x + 95, PLOT.y + 95);
    const box = chart.tooltipNodes[0].shape as RectShape;
    expect(box.x).toBeLessThan(PLOT.x + 95);
    expect(box.y).toBeLessThan(PLOT.y + 95);
    expect(box.x + box.width).toBeLessThanOrEqual(PLOT.x + PLOT.width);
    expect(box.y + box.height).toBeLessThanOrEqual(PLOT.y + PLOT.height);
  });

  it('十字准线贴着命中列，横竖由 axis 决定', () => {
    const x = linearScale({ domain: [0, 100], range: [0, 100] });
    const { chart } = makeChart(
      [
        { m: '10', v: 30 },
        { m: '50', v: 60 },
      ],
      {
        channels: { x: { field: 'm', type: 'continuous', scale: x }, y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) } },
        tooltip: { width: 60, lineHeight: 12, crosshair: {} },
      },
    );
    chart.hoverAt(PLOT.x + 47, PLOT.y + 40);
    const crosshair = chart.tooltipNodes.find((node) => node.shape.command === 'line')?.shape as unknown as { x1: number; y1: number; x2: number; y2: number };
    expect(crosshair.x1).toBeCloseTo(PLOT.x + 50, 6);
    expect(crosshair.x2).toBeCloseTo(PLOT.x + 50, 6);
    expect(crosshair.y1).toBe(PLOT.y);
    expect(crosshair.y2).toBeCloseTo(PLOT.y + PLOT.height, 6);
  });

  it('没命中的位置收起提示：不写字就等于不显示', () => {
    const { chart } = makeChart(rows([10, 20, 30]), { tooltip: { width: 80, lineHeight: 14 } });
    expect(chart.hoverAt(PLOT.x - 4, PLOT.y + 10)).toBeNull();
    expect(chart.tooltipNodes.length).toBe(0);
  });

  it('数据换了之后，提示按新值重画', () => {
    const { chart } = makeChart(rows([10, 20, 30]), { tooltip: { width: 80, lineHeight: 14 } });
    chart.hoverAt(PLOT.x + 50, PLOT.y + 60);
    const texts = chart.tooltipNodes.filter((node) => node.shape.command === 'text') as Node[];
    expect((texts[1].shape as TextShape).text).toBe('bar 20');
    chart.setData(rows([10, 90, 30])).render();
    expect((texts[1].shape as TextShape).text).toBe('bar 90');
  });

  it('format 自己给内容：第一行当标题', () => {
    const { chart } = makeChart(rows([10, 20, 30]), {
      tooltip: { width: 80, lineHeight: 14, format: (hit) => [`月份 ${String(hit.values.bar.x)}`, `值 ${String(hit.values.bar.y)}`] },
    });
    chart.hoverAt(PLOT.x + 50, PLOT.y + 60);
    const texts = chart.tooltipNodes.filter((node) => node.shape.command === 'text') as Node[];
    expect(texts.map((node) => (node.shape as TextShape).text)).toEqual(['月份 B', '值 20']);
  });
});

describe('tooltipLayout / defaultTooltipLines（纯函数）', () => {
  it('翻边与钳位', () => {
    const layout = tooltipLayout({ width: 50, lineHeight: 10 }, PLOT, [PLOT.x + 90, PLOT.y + 90], ['a']);
    expect(layout.box.x + layout.box.width).toBeLessThanOrEqual(PLOT.x + PLOT.width);
    expect(layout.box.y + layout.box.height).toBeLessThanOrEqual(PLOT.y + PLOT.height);
  });

  it('默认内容：标题是驱动轴的值，之后一行一个子层', () => {
    const lines = defaultTooltipLines({
      panel: null,
      axis: 'x',
      key: 'B',
      keys: ['B'],
      datum: { m: 'B', v: 20 },
      x: 'B',
      y: 90,
      px: 0,
      py: 0,
      rows: [{ key: 'B', values: { x: 'B', y: 20 } }],
      values: { bar: { x: 'B', y: 20 }, trend: { x: 'B', y: 33 } },
      snap: [0, 0],
    });
    expect(lines).toEqual(['B', 'bar 20', 'trend 33']);
  });
});

describe('brush', () => {
  const brushOptions = { axes: 'x' as const, onSelect: vi.fn() };

  beforeEach(() => brushOptions.onSelect.mockClear());

  it('拖出一段：框钳进 plot，按数据算出选中的行', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: brushOptions });
    expect(chart.startBrush(PLOT.x + 1, PLOT.y + 40)).toBe(true);
    chart.brushTo(PLOT.x + 55, PLOT.y + 40);
    const box = chart.brushNode?.shape as RectShape;
    // axes: 'x' → 竖直方向铺满 plot
    expect(box.y).toBe(PLOT.y);
    expect(box.height).toBe(PLOT.height);
    expect(box.width).toBeCloseTo(54, 6);

    const selection = chart.endBrush();
    expect(selection?.keys).toEqual(['A', 'B']);
    expect(chart.brushSelection?.keys).toEqual(['A', 'B']);
    expect(brushOptions.onSelect).toHaveBeenCalledTimes(1);
    // 类别轴上没有「区间」
    expect(selection?.x).toBeNull();
    // 框留在画布上
    expect(overlay(app).children.length).toBe(1);
  });

  it('连续轴给数值区间，方向反着拖也一样', () => {
    const x = linearScale({ domain: [0, 100], range: [0, 100] });
    const { chart } = makeChart(
      [
        { m: '10', v: 30 },
        { m: '50', v: 60 },
        { m: '90', v: 20 },
      ],
      {
        channels: { x: { field: 'm', type: 'continuous', scale: x }, y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) } },
        brush: { axes: 'x', onSelect: brushOptions.onSelect },
      },
    );
    chart.startBrush(PLOT.x + 60, PLOT.y + 50);
    chart.brushTo(PLOT.x + 20, PLOT.y + 50);
    const selection = chart.endBrush();
    expect(selection?.x?.[0]).toBeCloseTo(20, 6);
    expect(selection?.x?.[1]).toBeCloseTo(60, 6);
    expect(selection?.keys).toEqual(['50']);
  });

  it('拖得比阈值还短当点击：不算刷选，上一次的选择不动', () => {
    const { chart } = makeChart(rows([10, 20, 30, 40]), { brush: { axes: 'x', threshold: 6, onSelect: brushOptions.onSelect } });
    chart.startBrush(PLOT.x + 1, PLOT.y + 40);
    chart.brushTo(PLOT.x + 55, PLOT.y + 40);
    const first = chart.endBrush();
    expect(first?.keys).toEqual(['A', 'B']);

    chart.startBrush(PLOT.x + 80, PLOT.y + 40);
    chart.brushTo(PLOT.x + 82, PLOT.y + 40);
    expect(chart.endBrush()).toBeNull();
    expect(chart.brushSelection).toBe(first);
    expect(brushOptions.onSelect).toHaveBeenCalledTimes(1);
  });

  it('plot 之外不开始；没配 brush 也不开始', () => {
    const { chart } = makeChart(rows([10, 20]), { brush: brushOptions });
    expect(chart.startBrush(PLOT.x - 5, PLOT.y + 20)).toBe(false);
    const plain = makeChart(rows([10, 20])).chart;
    expect(plain.startBrush(PLOT.x + 10, PLOT.y + 20)).toBe(false);
  });

  it('通道被别人占着就不抢', () => {
    const { app, chart } = makeChart(rows([10, 20]), { brush: brushOptions });
    app.interaction.acquire('pointer-exclusive', 'drag');
    expect(chart.startBrush(PLOT.x + 10, PLOT.y + 20)).toBe(false);
    app.interaction.release('pointer-exclusive', 'drag');
    expect(chart.startBrush(PLOT.x + 10, PLY(20))).toBe(true);
    chart.endBrush();
  });

  it('clearBrush 收起框', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: brushOptions });
    chart.startBrush(PLOT.x + 1, PLOT.y + 40);
    chart.brushTo(PLOT.x + 55, PLOT.y + 40);
    chart.endBrush();
    const box = chart.brushNode as Node;
    expect(overlay(app).children.includes(box)).toBe(true);
    chart.clearBrush();
    // 不摘层：节点留在池里，下一次刷选还是它
    expect(overlay(app).children.includes(box)).toBe(true);
    expect(box.display).toBe(false);
    expect(chart.brushNode).toBeNull();
    expect(chart.brushSelection).toBeNull();
  });

  it('brushBox：单轴选区在另一轴上铺满，xy 就是拖出来的矩形', () => {
    expect(brushBox(PLOT, [20, 30], [60, 70], 'x')).toEqual({ x: 20, y: PLOT.y, width: 40, height: PLOT.height });
    expect(brushBox(PLOT, [20, 30], [60, 70], 'y')).toEqual({ x: PLOT.x, y: 30, width: PLOT.width, height: 40 });
    expect(brushBox(PLOT, [20, 30], [60, 70], 'xy')).toEqual({ x: 20, y: 30, width: 40, height: 40 });
    // 钳在 plot 内
    expect(brushBox(PLOT, [-50, -50], [1000, 1000], 'xy')).toEqual({ x: PLOT.x, y: PLOT.y, width: PLOT.width, height: PLOT.height });
  });
});

/** 让测试读起来像“plot 内的第几像素” */
function PLY(offset: number) {
  return PLOT.y + offset;
}
