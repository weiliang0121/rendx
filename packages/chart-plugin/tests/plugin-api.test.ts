import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale, CHART_LAYERS } from '../src/main';

import { installMockCanvas } from './helpers/canvas';

import type { ChartPluginOptions, MarkSpec } from '../src/main';
import type { Layer, Node, RectShape } from '@weiliang0121/rendx-engine';

beforeEach(() => {
  installMockCanvas();
});

vi.stubGlobal('Path2D', class Path2DStub {});

const PLOT = { x: 0, y: 0, width: 100, height: 100 };

interface Row {
  m: string;
  v: number;
  g?: string;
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

describe('数据与配置的替换入口', () => {
  it('默认行键只匹配有效数字下标，换数组后才替换同步时的行引用', () => {
    const data = rows([10, 20]);
    const { app, chart } = makeChart(data, { key: undefined });
    const first = data[0];
    for (const key of ['0', 'length', -1, 0.5, 2, NaN, Infinity]) expect(chart.rowOf(key)).toBeUndefined();
    expect(chart.rowOf(-0)).toBe(first);
    data[0] = { m: 'A', v: 30 };
    data.pop();
    chart.setData(data).render();
    expect(chart.rowOf(0)).toBe(first);
    expect(chart.keys).toEqual([0, 1]);
    chart.setData([...data]).render();
    expect(chart.rowOf(0)).toBe(data[0]);
    expect(chart.rowOf(1)).toBeUndefined();
    expect(chart.nodes.has(1)).toBe(false);
    app.dispose();
  });

  it('setData 传同一个数组是空操作：节点不重建', () => {
    const data = rows([10, 20]);
    const { chart } = makeChart(data);
    const before = chart.nodes.get('A') as Node;

    expect(chart.setData(data)).toBe(chart);
    chart.render();
    // 版本号没动 → 节点还是同一个（重建过就不是了）
    expect(chart.nodes.get('A')).toBe(before);
  });

  it('setData 换数组后行身份按 key 复用', () => {
    const { chart } = makeChart(rows([10, 20]));
    const before = chart.nodes.get('A') as Node;

    chart.setData([
      { m: 'A', v: 99 },
      { m: 'B', v: 5 },
    ]);
    chart.render();
    // 节点还是同一个：身份按 key 复用
    expect(chart.nodes.get('A')).toBe(before);
    // 99 成了新的域上界，柱子顶到 0、高度就是整条 plot
    expect((before.shape as RectShape).y).toBe(0);
    expect((before.shape as RectShape).height).toBeCloseTo(100, 6);
  });

  it('setKey 之后行身份换了一套，旧节点全部退场', () => {
    const { chart } = makeChart(rows([10, 20]));
    expect([...chart.nodes.keys()]).toEqual(['A', 'B']);

    chart.setKey((row) => `${row.m}!`);
    chart.render();
    expect([...chart.keys]).toEqual(['A!', 'B!']);
    // 旧 key 不在这一次的列表里
    expect(chart.nodes.has('A')).toBe(false);
  });

  it('setEncoding / setScales 组合出通道表，后写的说了算', () => {
    const { chart } = makeChart(rows([10, 20]), { channels: {} });
    // 只给 encoding：字段有了、标度还没有
    chart.setEncoding({ x: 'm', y: 'v' });
    chart.render();
    // 只有字段、没有标度：域与标度都不建（画不出来，也不去猜一个域）
    expect(chart.domains.x).toBeUndefined();

    // 补上标度之后一切照旧
    chart.setScales({ x: bandScale({ domain: ['A', 'B'], range: [0, 100] }), y: linearScale({ domain: [0, 20], range: [100, 0] }) });
    chart.render();
    // 实例标度原样使用：域不再是聚合出来的，而是实例自己带的
    expect(chart.scales.x.domain).toEqual(['A', 'B']);
    expect(chart.scales.y.domain).toEqual([0, 20]);
  });

  it('setChannels 换成实例标度后不再按数据聚合', () => {
    const { chart } = makeChart(rows([10, 20]));
    chart.setChannels({ y: { field: 'v', scale: linearScale({ domain: [0, 100], range: [100, 0] }) } });
    chart.render();

    // 实例标度原样使用：域是 0..100，不是数据聚合出来的 0..20
    expect(chart.scales.y.domain).toEqual([0, 100]);
  });

  it('setCoord 换坐标系后几何跟着换', () => {
    const { chart } = makeChart(rows([10]));
    chart.setCoord(cartesian({ x: 20, y: 20, width: 50, height: 50 }));
    chart.render();

    const node = chart.nodes.get('A') as Node;
    // coordinate 原点右移 20：柱子左边缘跟着移
    expect((node.shape as RectShape).x).toBeGreaterThanOrEqual(20);
  });

  it('setWindow 与 setSeriesChannel 都是链式配置', () => {
    const { chart } = makeChart(rows([10, 20]));

    expect(chart.setWindow({ overscan: 2 })).toBe(chart);
    chart.render();
    // 类别轴下窗口是「x 的 domain 保留哪几类」：domain 还是两类，窗口区间就是它的长度
    expect(chart.windowRange).toEqual({ start: 0, end: 2 });
    expect(chart.keys).toHaveLength(2);

    expect(chart.setWindow(null)).toBe(chart);
    chart.render();
    expect(chart.windowRange).toBeNull();

    expect(chart.setSeriesChannel('g')).toBe(chart);
  });

  it('setMarkType 改的是第一个子层的类型', () => {
    const { chart } = makeChart(rows([10, 20]));
    expect(chart.setMarkType('point')).toBe(chart);
    chart.render();

    const node = chart.nodes.get('A') as Node;
    expect(node.shapeType).toBe('circle');
  });

  it('addMark 返回 id，removeMark 只认自己发出去的 id', () => {
    const { chart } = makeChart(rows([10, 20]));
    const spec: MarkSpec<Row> = { type: 'point', id: 'dots' };

    expect(chart.addMark(spec)).toBe('dots');
    expect(chart.children).toEqual(['bar', 'dots']);
    // 不认识的 id 是空操作，不会误删别人
    expect(chart.removeMark('nope')).toBe(chart);
    expect(chart.children).toEqual(['bar', 'dots']);
    expect(chart.removeMark('dots')).toBe(chart);
    expect(chart.children).toEqual(['bar']);
  });

  it('setFacet(null) 回到不分面；setFacet 换分组字段后面板重排', () => {
    const data: Row[] = [
      { m: 'A', v: 10, g: 'one' },
      { m: 'B', v: 20, g: 'two' },
    ];
    const { chart } = makeChart(data, { facet: { field: 'g', columns: 2 } });
    expect(chart.panels.length).toBeGreaterThan(0);

    expect(chart.setFacet(null)).toBe(chart);
    chart.render();
    expect(chart.panels).toEqual([]);

    expect(chart.setFacet({ field: (row) => row.m, columns: 2 })).toBe(chart);
    chart.render();
    expect(chart.panels).toEqual(['A', 'B']);
  });
});

describe('裁剪开关', () => {
  it('打开后节点带 clipPath，关掉后引用被移除', () => {
    const { chart } = makeChart(rows([10, 20]), { clip: true });
    const node = chart.nodes.get('A') as Node;
    expect(chart.plotClip?.path).toBe('M0 0 L100 0 L100 100 L0 100 Z');
    expect(node.attrs.clipPath).toBe(chart.plotClip);

    // 同一个值再设一次是空操作
    expect(chart.setClip(true)).toBe(chart);

    chart.setClip(false);
    chart.render();
    expect(chart.plotClip).toBeNull();
    expect(node.attrs.clipPath).toBeUndefined();
  });

  it('分面时一条 path 里每格一个矩形子路径', () => {
    const data: Row[] = [
      { m: 'A', v: 10, g: 'one' },
      { m: 'B', v: 20, g: 'two' },
    ];
    const { chart } = makeChart(data, { clip: true, facet: { field: 'g', columns: 2 } });

    // 两格各 50 宽，两段子路径
    expect(chart.plotClip?.path.match(/M/g)).toHaveLength(2);
  });
});

describe('观察用的 getter', () => {
  it('children / panels / nodes / keys 都指向当前状态', () => {
    const { chart } = makeChart(rows([10, 20]));

    expect(chart.children).toEqual(['bar']);
    expect(chart.panels).toEqual([]);
    expect([...chart.nodes.keys()]).toEqual(['A', 'B']);
    expect(chart.keys).toEqual(['A', 'B']);
    expect(chart.nodesOf()).toBe(chart.nodes);
    expect(chart.keysOf('nope')).toEqual([]);
    expect([...chart.seriesNodesOf('nope').keys()]).toEqual([]);
    expect(chart.lastJoinOf('nope').keys).toEqual([]);
  });

  it('rowOf 拿得到原始数据，未知 key 是 undefined', () => {
    const data = rows([10, 20]);
    const { chart } = makeChart(data);

    expect(chart.rowOf('A')).toBe(data[0]);
    expect(chart.rowOf('zzz')).toBeUndefined();
  });

  it('系列 mark 下 keys 是系列 key、nodes 为空', () => {
    const data: Row[] = [
      { m: 'A', v: 10, g: 'one' },
      { m: 'B', v: 20, g: 'two' },
    ];
    const { chart } = makeChart(data, {
      markType: 'line',
      series: 'g',
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [PLOT.height, 0] }) },
        // 系列通道：一条线一个节点，key 取这个通道的值
        g: { field: 'g' },
      },
    });

    expect(chart.keys).toEqual(['one', 'two']);
    expect(chart.nodes.size).toBe(0);
    expect([...chart.seriesNodes.keys()]).toEqual(['one', 'two']);
  });

  it('scalesOf / domainsOf 对子层给的是子层自己那份', () => {
    const { chart } = makeChart(rows([10, 20]), {
      children: [{ type: 'bar' }, { type: 'line', id: 'trend', children: undefined, channels: { y: { field: 'v', scale: (domain) => linearScale({ domain: [0, Math.max(10, domainRange(domain)[1] * 2)], range: [100, 0] }) } } }] as MarkSpec<Row>[],
    });

    // 子层自己声明了 y：域被放大到两倍
    expect(chart.scalesOf('trend').y.domain[1]).toBeCloseTo(40, 6);
    // 通道声明了 `baseline: 0`，基线也算进域：min 是 0 而不是 10
    expect(chart.domainsOf('trend').y).toEqual({ type: 'continuous', min: 0, max: 20, count: 2 });
    // 图级那份没被改
    expect(chart.scales.y.domain[1]).toBeCloseTo(20, 6);
  });

  it('guideChildMisses 报出写了但图上没有的子层', () => {
    const { chart } = makeChart(rows([10, 20]), {
      guides: [{ type: 'axis', axis: 'y', child: 'nope' }],
    });

    expect(chart.guideChildMisses).toEqual(['nope']);
    expect(chart.guideNodes.size).toBe(0);
  });

  it('setGuides 换掉 guide 清单后节点跟着换', () => {
    const { chart } = makeChart(rows([10, 20]));
    expect(chart.guideNodes.size).toBe(0);

    chart.setGuides([{ type: 'axis', axis: 'y' }]);
    chart.render();
    expect([...chart.guideNodes.keys()].some((id) => id.includes('axis'))).toBe(true);

    chart.setGuides([]);
    chart.render();
    expect(chart.guideNodes.size).toBe(0);
  });
});

describe('命中与悬停的入口', () => {
  it('hitTest 的 by 指定子层、panel 限定面板，找不到就给 null', () => {
    const { chart } = makeChart(rows([10, 20]), {
      children: [{ type: 'bar' }, { type: 'line', id: 'trend' }] as MarkSpec<Row>[],
      tooltip: { width: 120, lineHeight: 16 },
    });

    // by 指向存在 / 不存在的子层
    expect(chart.hitTest(12.5, 50, { by: 'bar' })?.rows[0].key).toBe('A');
    expect(chart.hitTest(12.5, 50, { by: 'nope' })).toBeNull();
    // panel 指定一个不存在的面板：不猜，返回 null
    expect(chart.hitTest(12.5, 50, { panel: 'ghost' })).toBeNull();
  });

  it('hoverAt(null) 收起提示并返回 null', () => {
    const { chart } = makeChart(rows([10, 20]), { tooltip: { width: 120, lineHeight: 16 } });

    expect(chart.hoverAt(12.5, 50)?.rows[0].key).toBe('A');
    expect(chart.hoverAt(null)).toBeNull();
    expect(chart.hover).toBeNull();
  });

  it('面板给定时不落在任何一格里的点没有 query', () => {
    const data: Row[] = [
      { m: 'A', v: 10, g: 'one' },
      { m: 'B', v: 20, g: 'two' },
    ];
    const { chart } = makeChart(data, { facet: { field: 'g', columns: 2 }, tooltip: { width: 120, lineHeight: 16 } });

    // 落在一格里：正常命中
    const inside = chart.panels.length;
    expect(inside).toBe(2);
    // 画布之外：没有面板包含它
    expect(chart.hitTest(500, 500)).toBeNull();
  });
});

describe('重装与拆卸', () => {
  it('重复 install 是幂等的：层上不会留下两套节点', () => {
    const { app, chart } = makeChart(rows([10, 20]));
    const marks = app.getLayer(CHART_LAYERS.marks) as Layer;
    const before = marks.children.length;

    chart.install(app);
    chart.render();
    expect(marks.children.length).toBe(before);
  });

  it('dispose 摘掉帧回调与刷选注册，之后再 render 不抛错', () => {
    const { app, chart } = makeChart(rows([10, 20]), { brush: {} });

    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    chart.dispose();
    expect(() => chart.render()).not.toThrow();
  });
});

describe('缺标度时的提示', () => {
  it('warnings: false 时一条都不报', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    makeChart(rows([10, 20]), { channels: { x: { field: 'm' }, y: { field: 'v' } }, warnings: false });

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('同一条配置问题只报一次：连画三帧也只有一条', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // y 通道只声明了字段、没有标度：marks 算不出坐标
    const { chart } = makeChart(rows([10, 20]), { channels: { x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) }, y: { field: 'v' } } });

    chart.render();
    chart.render();
    chart.render();

    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.filter((message) => message.includes('y 没有标度'))).toHaveLength(1);
    warn.mockRestore();
  });

  it('子层自己把标度补齐时，图级缺 x 不算问题（组合图不该被误报）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { chart } = makeChart(rows([10, 20]), {
      channels: { y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [100, 0] }) } },
      children: [{ type: 'bar', channels: { x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) } } }] as MarkSpec<Row>[],
    });
    chart.render();

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

// ════════════════════════════════════════════════════════════
//  App.clear()：按同一份 spec 重画
// ════════════════════════════════════════════════════════════

describe('App.clear() 之后', () => {
  it('marks 层重新画满：不是剩下五个空层', () => {
    const { app, chart } = makeChart(rows([10, 20]));
    chart.render();

    const marks = app.getLayer(CHART_LAYERS.marks)!;
    expect(marks.children).toHaveLength(2);

    app.clear();

    // 节点对象是新造的，但数量与归属必须回来：只清不建的话画面是空白，
    // 控制台一句都没有，直到下一次改数据
    expect(marks.children).toHaveLength(2);
    expect(marks.children.every((child) => child.parent === marks)).toBe(true);
  });

  it('guide 一起重建：轴线还在 guides 层上', () => {
    const { app, chart } = makeChart(rows([10, 20]), { guides: [{ type: 'axis', axis: 'y', tick: { count: 3, maxLabels: 10 } }] });
    chart.render();

    const guides = app.getLayer(CHART_LAYERS.guides)!;
    const before = guides.children.length;
    expect(before).toBeGreaterThan(0);

    app.clear();

    expect(guides.children.length).toBe(before);
    expect(guides.children.every((child) => child.parent === guides)).toBe(true);
  });

  it('提示与刷选框的池作废，getter 归零；再刷一次还能画', () => {
    const { app, chart } = makeChart(rows([10, 20, 30]), { brush: {} });
    chart.render();

    expect(chart.startBrush(10, 10)).toBe(true);
    chart.brushTo(80, 80);
    app.render();
    expect(chart.brushNode).toBeTruthy();

    app.clear();

    // 层里的框已经没了，字段还留着的话 getter 会继续报「正在显示」
    expect(chart.brushNode).toBeNull();
    expect(chart.tooltipNodes).toEqual([]);
    expect(chart.brushSelection).toBeNull();

    expect(chart.startBrush(20, 20)).toBe(true);
    chart.brushTo(60, 60);
    app.render();
    expect(chart.brushNode).toBeTruthy();
  });
});
