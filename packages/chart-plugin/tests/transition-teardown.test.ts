import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, createLineMark, domainKeys, domainRange, linearScale, scaleResolution, CHART_LAYERS } from '../src/main';
// 这三个是内部工具，没有进公开入口：标度插值与 plot 指纹只服务于重排本身
import { lerpScale, lerpScales } from '../src/scale/lerp';
import { plotsSignature, lerpPlot } from '../src/transition/layout';

import { installMockCanvas } from './helpers/canvas';

import type { ChartPluginOptions, MarkSpec, Scale } from '../src/main';
import type { Layer, Node, RectShape } from '@weiliang0121/rendx-engine';

beforeEach(() => {
  installMockCanvas();
});

vi.stubGlobal('Path2D', class Path2DStub {});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

interface Row {
  m: string;
  v: number;
}

const rows = (values: readonly number[]): Row[] => values.map((v, i) => ({ m: String.fromCharCode(65 + i), v }));

function makeChart(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
      y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [PLOT.height, 0] }) },
    },
    coord: cartesian(PLOT),
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

const marksOf = (app: App) => app.getLayer(CHART_LAYERS.marks) as Layer;

describe('过渡的收尾路径', () => {
  it('进场还没淡完就要离场：先把不透明度还原，别把半透明留在池里', () => {
    const { app, chart } = makeChart(rows([10, 20]), { transition: { enter: { duration: 200 } } });
    const node = chart.nodes.get('A') as Node;
    // 第一帧是 0，第二帧到一半
    app.advance(0);
    app.advance(100);
    expect(node.attrs.get('opacity')).toBeCloseTo(0.5, 6);

    // 没有 exit 配置：离场是即时的，走 cancelFade 而不是淡出
    chart.setData([]);
    chart.render();

    expect(marksOf(app).children.includes(node)).toBe(false);
    // opacity 被删掉而不是写成 0：池里复用时不该是透明
    expect(node.attrs.get('opacity')).toBeUndefined();
  });

  it('exitOnReflow 为 remove 时重排不淡出：当场摘掉，不留幽灵柱', () => {
    const { app, chart } = makeChart(rows([10, 20]), { transition: { exit: { duration: 500 }, exitOnReflow: 'remove' } });
    const first = chart.nodes.get('A') as Node;

    // 换一整套 key：旧的两行离开，新的三行进来 → 标度重排
    chart.setData([
      { m: 'X', v: 11 },
      { m: 'Y', v: 21 },
      { m: 'Z', v: 31 },
    ]);
    chart.render();

    // 即时路径：旧节点立刻离开层，不留在上面淡出
    expect(marksOf(app).children.includes(first)).toBe(false);
  });

  it('removeMark 时还在淡出：节点被销毁，层上不留', () => {
    const { app, chart } = makeChart(rows([10, 20]), { transition: { exit: { duration: 500 } } });
    const node = chart.nodes.get('A') as Node;

    chart.setData([{ m: 'B', v: 20 }]);
    chart.render();
    app.advance(0);
    // 淡出中：还在层上，但不透明度已经往下走了
    expect(marksOf(app).children.includes(node)).toBe(true);

    chart.removeMark('bar');
    expect(marksOf(app).children.includes(node)).toBe(false);
    expect(chart.nodes.size).toBe(0);
  });

  it('removeMark 时数据过渡还在跑：过渡记录一并丢掉', () => {
    const { app, chart } = makeChart(rows([10, 20]), { transition: { update: { duration: 400 } } });
    const node = chart.nodes.get('A') as Node;

    chart.setData(rows([70, 20]));
    chart.render();
    app.advance(0);
    // 起步帧还是旧高度（10 在 0..20 的域里占半条 plot）：过渡真的建起来了
    expect((node.shape as RectShape).height).toBeCloseTo(50, 6);

    chart.removeMark('bar');
    // 逐行 mark 走的是 dropUpdatesOf：节点表清空，之后的帧也没有可推进的记录
    expect(chart.nodes.size).toBe(0);
    expect(() => app.advance(100)).not.toThrow();
  });

  it('removeMark 时系列过渡还在跑：系列记录一并丢掉', () => {
    const data: Row[] = [
      { m: 'A', v: 10 },
      { m: 'B', v: 20 },
      { m: 'C', v: 30 },
    ];
    const { app, chart } = makeChart(data, {
      markType: 'line',
      marks: [createLineMark({})],
      transition: { update: { duration: 400 } },
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [PLOT.height, 0] }) },
      },
    });
    chart.setData([
      { m: 'A', v: 90 },
      { m: 'B', v: 20 },
      { m: 'C', v: 30 },
    ]);
    chart.render();
    // 系列过渡起步帧画的是旧值连成的线
    const node = chart.seriesNodes.get('__all__') as Node;
    expect(node).toBeDefined();

    chart.removeMark('line');
    // 系列子层走的是 dropSeriesUpdatesOf：节点表清空
    expect(chart.seriesNodes.size).toBe(0);
    expect(() => app.advance(100)).not.toThrow();
  });
});

describe('plot 指纹与插值（纯函数）', () => {
  it('plotsSignature：null 与空表都是「没有面板布局」', () => {
    expect(plotsSignature(null)).toBe('');
    expect(plotsSignature({})).toBe('');
    expect(plotsSignature({ a: { x: 0, y: 0, width: 1, height: 2 } })).toBe('a=0,0,1,2');
  });

  it('lerpPlot 两端直接返回原对象，中间逐值插值', () => {
    const a = { x: 0, y: 0, width: 10, height: 20 };
    const b = { x: 100, y: 200, width: 30, height: 40 };

    expect(lerpPlot(a, b, 0)).toBe(a);
    expect(lerpPlot(a, b, 1)).toBe(b);
    expect(lerpPlot(a, b, 0.5)).toEqual({ x: 50, y: 100, width: 20, height: 30 });
  });
});

describe('标度插值（纯函数）', () => {
  const band = (domain: readonly string[]) => bandScale({ domain, range: [0, 100] });
  const linear = (d: [number, number], r: [number, number] = [0, 100]) => linearScale({ domain: d, range: r });

  it('两端直接返回原标度，不新建对象', () => {
    const from = linear([0, 10]);
    const to = linear([0, 20]);

    expect(lerpScale(from, to, 0)).toBe(from);
    expect(lerpScale(from, to, 1)).toBe(to);
  });

  it('中间帧的映射是两条映射的加权，位置类标度同时插带宽与步长', () => {
    const from = band(['a', 'b']);
    const to = band(['a', 'b', 'c', 'd']);
    const mixed = lerpScale(from, to, 0.5);

    // 语义上已经是新布局
    expect(mixed.domain).toEqual(['a', 'b', 'c', 'd']);
    // 带宽与步长各取一半
    expect(mixed.bandwidth?.()).toBeCloseTo((Number(from.bandwidth?.()) + Number(to.bandwidth?.())) / 2, 6);
    expect(mixed.step?.()).toBeCloseTo((Number(from.step?.()) + Number(to.step?.())) / 2, 6);
    // 映射本身也是加权
    expect(mixed.map('a')).toBeCloseTo((Number(from.map('a')) + Number(to.map('a'))) / 2, 6);
  });

  it('一边查不到这个值时用另一边顶上：重排不会把柱子丢到 NaN 上', () => {
    const from = band(['a']);
    const to = band(['b']);
    const mixed = lerpScale(from, to, 0.5);

    // a 只在旧标度里、b 只在新标度里，各自取有值的那一边
    expect(mixed.map('a')).toBe(from.map('a'));
    expect(mixed.map('b')).toBe(to.map('b'));
  });

  it('连续标度不挂带宽与步长：恒返回 0 会让调用方误判成类别标度', () => {
    const mixed = lerpScale(linear([0, 10]), linear([0, 20]), 0.5);

    expect(mixed.bandwidth).toBeUndefined();
    expect(mixed.step).toBeUndefined();
    expect(mixed.ticks?.(3)).toEqual(linear([0, 20]).ticks?.(3));
    expect(mixed.nice?.(5).domain).toEqual(linear([0, 20]).nice?.(5).domain);
  });

  it('类别标度与连续标度互插：只有一边有带宽 / 步长时用 0 补齐', () => {
    const from = bandScale({ domain: ['a'], range: [0, 100] });
    // 连续标度没有 bandwidth / step：混合后仍要有这两个能力（调用方已按类别标度处理）
    const to = linearScale({ domain: [0, 1], range: [0, 100] });
    const mixed = lerpScale(from, to, 0.5);

    expect(mixed.bandwidth?.()).toBeCloseTo(Number(from.bandwidth?.()) / 2, 6);
    expect(mixed.step?.()).toBeCloseTo(Number(from.step?.()) / 2, 6);
    // 目标有 kind 就报目标的：混合标度在语义上已经切到新布局
    expect(mixed.kind).toBe('continuous');
    // 目标没有 kind 时沿用来源的
    expect(lerpScale(from, { ...to, kind: undefined }, 0.5).kind).toBe('band');
  });

  it('目标标度没有 ticks / nice 能力时，混合标度也不挂这两个方法', () => {
    const from = linearScale({ domain: [0, 10], range: [0, 100] });
    const to = bandScale({ domain: ['a'], range: [0, 100] });
    const mixed = lerpScale(from, to, 0.5);

    expect(mixed.ticks).toBeUndefined();
    expect(mixed.nice).toBeUndefined();
  });

  it('lerpScales：只有一侧有的通道直接取那一侧，同一个实例不重复插值', () => {
    const shared = linear([0, 10]);
    const onlyInTo = linear([0, 5]);

    const mixed = lerpScales({ x: shared }, { x: shared, y: onlyInTo }, 0.5);
    expect(mixed.x).toBe(shared);
    expect(mixed.y).toBe(onlyInTo);

    // 两侧都没有的通道不出现在结果里
    expect(Object.keys(lerpScales({}, {}, 0.5))).toEqual([]);
  });
});

describe('可表达性判定（纯函数）', () => {
  it('对数标度域不可解时给出理由，而不是只报 warn', () => {
    const broken: Scale = { kind: 'continuous', domain: [-10, 10], range: [0, 100], map: () => Number.NaN, invert: () => Number.NaN, ticks: () => [] };
    const resolution = scaleResolution(broken);

    expect(resolution.expressible).toBe(false);
    expect(resolution.reasons.some((reason) => reason.includes('反解不可用'))).toBe(true);
  });

  it('没有 kind 的标度按能力推断：带宽 > 0 是 band、带宽 0 是 point、有 ticks 是 continuous', () => {
    const band = bandScale({ domain: ['a', 'b'], range: [0, 100] });
    const point = bandScale({ domain: ['a', 'b'], range: [0, 100], paddingInner: 1 });
    const continuous = linearScale({ domain: [0, 1], range: [0, 100] });

    expect(scaleResolution({ ...band, kind: undefined }).kind).toBe('band');
    expect(scaleResolution({ ...point, kind: undefined }).kind).toBe('point');
    expect(scaleResolution({ ...continuous, kind: undefined }).kind).toBe('continuous');
    // 既没有带宽也没有 ticks：identity，槽位数没有意义
    const identity = scaleResolution({ domain: [0, 1], range: [0, 100], map: (value) => Number(value), invert: (value) => value });
    expect(identity.kind).toBe('identity');
    expect(Number.isNaN(identity.slots)).toBe(true);
  });
});

describe('子层 id 与 mark 注册', () => {
  it('同名子层不会重复注册：children 里还是两条', () => {
    const spec: MarkSpec<Row>[] = [{ type: 'bar' }, { type: 'point', id: 'dots' }];
    const { chart } = makeChart(rows([10, 20]), { children: spec });

    expect(chart.children).toEqual(['bar', 'dots']);
  });
});
