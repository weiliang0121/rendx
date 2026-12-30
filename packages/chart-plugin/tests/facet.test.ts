import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, domainKeys, domainRange, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, Node, RectShape } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  // guide 会真的走一遍 draw：画线要 Path2D，happy-dom 没有
  vi.stubGlobal('Path2D', class Path2DStub {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLOT = { x: 0, y: 0, width: 200, height: 100 };

interface Row {
  q: string;
  m: string;
  v: number;
}

/** 两格、每格两个类别：格与格之间只有数值不同，形状一样 */
const DATA: Row[] = [
  { q: 'A', m: '1月', v: 10 },
  { q: 'A', m: '2月', v: 20 },
  { q: 'B', m: '1月', v: 30 },
  { q: 'B', m: '2月', v: 40 },
];

function makeChart(data: readonly Row[], options: ChartPluginOptions<Row> = {}) {
  const app = new App({ width: 300, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => `${row.q}/${row.m}`,
    channels: {
      // range 跟着这一格的 plot 走：facet 下每格宽度不同，写死就溢到格间距里
      x: { field: 'm', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width] }) },
      y: { field: 'v', baseline: 0, scale: (domain, plot) => linearScale({ domain: [0, domainRange(domain)[1]], range: [plot.height, 0] }) },
    },
    coord: cartesian(PLOT),
    facet: { field: 'q', columns: 2, gap: { x: 20, y: 0 } },
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

function rectOf(chart: ReturnType<typeof makeChart>['chart'], panel: string, key: string): RectShape {
  const node: Node | undefined = chart.nodesOf('bar', panel).get(key);
  if (!node) throw new Error(`没有 ${panel} 的 ${key}`);
  return node.shape as RectShape;
}

type Chart = ReturnType<typeof makeChart>['chart'];

const guideIds = (chart: Chart): string[] => [...chart.guideNodes.keys()];

describe('chart-plugin / facet 矩形网格', () => {
  it('面板与子层聚合域时，字段函数读取全图下标，与窗口、几何和命中一致', () => {
    const { chart } = makeChart(DATA, {
      key: (_, index) => index,
      channels: {
        x: { field: (_, index) => `列${index}`, scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width] }) },
        y: { field: (_, index) => index + 1, baseline: 0, scale: (domain) => linearScale({ domain: domainRange(domain), range: [100, 0] }) },
      },
      children: [{ type: 'bar' }, { type: 'point', channels: { y: { field: (_, index) => (index + 1) * 10 } } }],
      window: {},
      facet: { field: 'q', columns: 2, scales: 'free' },
    });
    expect(chart.scalesOf('bar', 'B').x.domain).toEqual(['列2', '列3']);
    expect(chart.scalesOf('point', 'B').y.domain).toEqual([0, 40]);
    expect(chart.nodesOf('bar', 'B').get(2)!.visible).toBe(true);
    expect(chart.hitTest(125, 50)?.key).toBe(2);
  });

  it('分面值和子层 id 中的 @ 不会让独立域串用', () => {
    const { chart } = makeChart(
      [
        { q: 'a@b', m: '1月', v: 10 },
        { q: 'b', m: '1月', v: 20 },
      ],
      {
        facet: { field: 'q', columns: 2, scales: 'free' },
        children: ['foo', 'foo@a'].map((id) => ({ id, type: 'bar', channels: { y: { field: 'v' } } })),
      },
    );
    expect(chart.scalesOf('foo', 'a@b').y.domain).toEqual([0, 10]);
    expect(chart.scalesOf('foo@a', 'b').y.domain).toEqual([0, 20]);
  });

  it('类别窗口保留每格中该类别下的所有业务键', () => {
    const { chart } = makeChart(DATA, { window: {} });
    expect(chart.keysOf('bar', 'A')).toEqual(['A/1月', 'A/2月']);
    expect(chart.keysOf('bar', 'B')).toEqual(['B/1月', 'B/2月']);
    chart.setScales({ x: bandScale({ domain: ['2月'], range: [0, 90] }) }).render();
    expect(chart.keysOf('bar', 'A')).toEqual(['A/2月']);
    expect(chart.keysOf('bar', 'B')).toEqual(['B/2月']);
    expect(chart.hitTest(45, 50)?.key).toBe('A/2月');
  });

  it('切换分组字段后同名面板和独立子层使用新行集的域', () => {
    const options: ChartPluginOptions<Row> = {
      facet: { field: 'q', columns: 2, scales: 'free' },
      children: [{ type: 'bar' }, { type: 'point', channels: { y: { field: 'v', baseline: 0 } } }],
    };
    const { chart } = makeChart(DATA, options);
    const next = { field: (row: Row) => (row.q === 'A' ? 'B' : 'A'), columns: 2, scales: 'free' as const };
    chart.setFacet(next).render();
    const { chart: fresh } = makeChart(DATA, { ...options, facet: next });
    for (const mark of ['bar', 'point']) {
      expect(chart.domainsOf(mark, 'A').y).toEqual(fresh.domainsOf(mark, 'A').y);
      expect(chart.scalesOf(mark, 'A').y.domain).toEqual([0, 40]);
      expect(chart.scalesOf(mark, 'A').y.ticks?.(4)).toEqual(fresh.scalesOf(mark, 'A').y.ticks?.(4));
    }
    expect(rectOf(chart, 'A', 'B/1月').height).toBe(rectOf(fresh, 'A', 'B/1月').height);
  });

  it('空串是独立分组，渲染、命中、刷选与未分面状态互不混用', () => {
    const data = [
      { q: '', m: '1月', v: 10 },
      { q: 'B', m: '1月', v: 20 },
      { q: '缺失', m: '1月', v: 30 },
    ];
    const facet = { field: (row: Row) => (row.q === '缺失' ? null : row.q), columns: 2 };
    const { chart } = makeChart(data, { facet: undefined, brush: {}, guides: [{ type: 'axis', axis: 'x', size: 20 }] });
    chart.setFacet(facet).render();
    expect(chart.panels).toEqual(['', 'B']);
    expect(chart.keysOf('bar', '')).toEqual(['/1月']);
    expect(chart.keysOf('bar', 'B')).toEqual(['B/1月']);
    expect(guideIds(chart)).toContain('/axis-x:line');
    expect(chart.hitTest(50, 50)).toMatchObject({ panel: '', key: '/1月' });
    expect(chart.startBrush(10, 50)).toBe(true);
    chart.brushTo(90, 50);
    expect(chart.endBrush()).toMatchObject({ panel: '', keys: ['/1月'] });
    chart.setFacet(null).render();
    expect(chart.hitTest(50, 50)?.panel).toBeNull();
    expect(chart.keys).toHaveLength(3);
  });

  it('按字段切格：顺序是首次出现顺序，每格均分外层 plot', () => {
    const { chart } = makeChart(DATA);

    expect(chart.panels).toEqual(['A', 'B']);
    // 两列、间隙 20：每格宽 (200 - 20) / 2 = 90，占满整高
    const a = rectOf(chart, 'A', 'A/1月');
    const b = rectOf(chart, 'B', 'B/1月');
    expect(a.width).toBe(45);
    expect(b.width).toBe(45);
    // 第二格整体右移 90 + 20
    expect(b.x - a.x).toBe(110);
  });

  it('每格只画自己那段数据：同一个类别在两格是两套节点', () => {
    const { chart } = makeChart(DATA);

    expect([...chart.nodesOf('bar', 'A').keys()]).toEqual(['A/1月', 'A/2月']);
    expect([...chart.nodesOf('bar', 'B').keys()]).toEqual(['B/1月', 'B/2月']);
    expect(chart.nodesOf('bar', 'A').get('A/1月')).not.toBe(chart.nodesOf('bar', 'B').get('B/1月'));

    // 共享标度：域是 0–40，所以 v = 10 占高度的 1/4、v = 30 占 3/4
    expect(rectOf(chart, 'A', 'A/1月').height).toBe(25);
    expect(rectOf(chart, 'B', 'B/1月').height).toBe(75);
  });

  it('facet 字段缺值的行不进任何一格', () => {
    const withBlank = [...DATA, { q: null as unknown as string, m: '3月', v: 50 }];
    const { chart } = makeChart(withBlank);

    expect(chart.panels).toEqual(['A', 'B']);
    // 给它一个「空面板」等于把「没填」画成一种分类，所以直接丢掉
    expect(chart.nodesOf('bar', 'A').size).toBe(2);
    expect(chart.nodesOf('bar', 'B').size).toBe(2);
  });

  it('默认 shared：两格共用图级标度，格与格可比', () => {
    const { chart } = makeChart(DATA);

    expect(chart.scalesOf('bar', 'A').y.domain).toEqual([0, 40]);
    expect(chart.scalesOf('bar', 'B').y.domain).toEqual([0, 40]);
  });

  it("scales: 'free'：每格按自己那段数据算域", () => {
    const { chart } = makeChart(DATA, { facet: { field: 'q', columns: 2, gap: { x: 20, y: 0 }, scales: 'free' } });

    expect(chart.scalesOf('bar', 'A').y.domain).toEqual([0, 20]);
    expect(chart.scalesOf('bar', 'B').y.domain).toEqual([0, 40]);
    // A 的最大值顶满整格，B 的还是四分之三：两格的竖尺子不一样，格与格不能比高度
    expect(rectOf(chart, 'A', 'A/2月').height).toBe(100);
    expect(rectOf(chart, 'B', 'B/1月').height).toBe(75);
  });

  it('guide 每格一份，id 带面板前缀；刻度按这一格的标度算', () => {
    const { chart } = makeChart(DATA, {
      guides: [
        { type: 'axis', axis: 'y', size: 30, tick: { interval: 20 } },
        { type: 'grid', axis: 'y', tick: { interval: 20 } },
      ],
    });

    const ids = guideIds(chart);
    expect(ids).toContain('A/axis-y:line');
    expect(ids).toContain('B/axis-y:line');
    expect(ids).toContain('A/grid:line:0');
    expect(ids).toContain('B/grid:line:0');
    // 同一份 guide 两次求值 → 两个节点，不是一份被挪来挪去
    expect(chart.guideNodes.get('A/axis-y:line')).not.toBe(chart.guideNodes.get('B/axis-y:line'));
  });

  it('面板标题按标题带高度画，标题带扣在 plot 之外', () => {
    const { chart } = makeChart(DATA, { facet: { field: 'q', columns: 2, gap: { x: 20, y: 0 }, titleHeight: 16 } });

    const title = chart.guideNodes.get('A/facet:title');
    expect(title).toBeDefined();
    // 标题贴在画图区上方 6px：plot.y = 0 + 16，所以标题 y = 10
    expect((title?.shape as unknown as { y: number }).y).toBe(10);
    expect(chart.guideNodes.has('B/facet:title')).toBe(true);
    // 标题带把画图区压到 100 - 16 = 84 高：柱高仍是按 plot.height 算的
    expect((chart.scalesOf('bar', 'A').y as { range: readonly number[] }).range).toEqual([84, 0]);
  });

  it("guides: 'edge' 只画外圈：x 轴落在最后一行，y 轴落在第一列", () => {
    const guides: ChartPluginOptions<Row>['guides'] = [
      { type: 'axis', axis: 'x', size: 20, tick: { interval: 1 } },
      { type: 'axis', axis: 'y', size: 30, tick: { interval: 20 } },
    ];
    const { chart } = makeChart(DATA, { guides, facet: { field: 'q', columns: 2, gap: { x: 20, y: 0 }, guides: 'edge' } });

    const ids = guideIds(chart);
    // 只有一行，所以两格都有 x 轴
    expect(ids).toContain('A/axis-x:line');
    expect(ids).toContain('B/axis-x:line');
    // y 轴只画在第一列
    expect(ids).toContain('A/axis-y:line');
    expect(ids).not.toContain('B/axis-y:line');
  });

  it('图例只有一份：每格各画一遍会叠在同一个位置上', () => {
    const { chart } = makeChart(DATA, { guides: [{ type: 'legend', items: [{ label: '甲' }], x: 0, y: 0 }] });

    const ids = guideIds(chart).filter((id) => id.includes('item:0:label'));
    expect(ids).toEqual(['legend:item:0:label']);
  });

  it('各面板都保留两组同名网格，隐藏边轴不改变网格的序号', () => {
    const { chart } = makeChart(DATA, {
      facet: { field: 'q', columns: 2, guides: 'edge' },
      guides: [
        { type: 'axis', axis: 'y', id: 'grid#2' },
        { type: 'grid', axis: 'x', tick: { values: ['1月'] }, stroke: 'red' },
        { type: 'grid', axis: 'y', tick: { values: [20] }, stroke: 'blue' },
      ],
    });
    const nodes = chart.guideNodes;
    expect(nodes.has('A/grid#2:line')).toBe(true);
    expect(nodes.has('B/grid#2:line')).toBe(false);
    for (const panel of ['A', 'B']) {
      expect(nodes.get(`${panel}/grid:line:0`)?.attrs.get('stroke')).toBe('red');
      expect(nodes.get(`${panel}/grid#3:line:0`)?.attrs.get('stroke')).toBe('blue');
    }
    chart.render();
    expect(chart.guideNodes.get('B/grid#3:line:0')).toBe(nodes.get('B/grid#3:line:0'));
  });

  it('裁剪路径是所有格拼成的多矩形', () => {
    const { chart } = makeChart(DATA);

    const path = chart.plotClip?.path ?? '';
    expect(path.split('M').length - 1).toBe(2);
    expect(path).toContain('L90 0');
    expect(path).toContain('L90 100');
  });

  it('面板数变化：格 rect 与标度走同一段时长，逐帧插值', () => {
    const { app, chart } = makeChart(DATA, { transition: { update: { duration: 100, easing: 'linear' } } });
    const path = (): string => chart.plotClip?.path ?? '';

    // 加第三类：2 列 → 2 行，每格高 100 → 50
    chart.setData([...DATA, { q: 'C', m: '1月', v: 50 }]).render();
    expect(chart.panels).toEqual(['A', 'B', 'C']);
    expect(chart.reflowing).toBe(true);
    // 起步帧必须是上一帧的画面
    expect(path()).toContain('L90 100');

    app.advance(0);
    app.advance(50);
    expect(path()).toContain('L90 75');

    app.advance(100);
    expect(path()).toContain('L90 50');
    expect(chart.reflowing).toBe(false);
  });

  it('关掉 facet 回到一块 plot：guide id 去掉前缀，裁剪只剩一个矩形', () => {
    const { chart } = makeChart(DATA, { guides: [{ type: 'axis', axis: 'y', size: 30, tick: { interval: 20 } }] });
    expect(guideIds(chart)).toContain('A/axis-y:line');

    chart.setFacet(null).render();

    expect(chart.panels).toEqual([]);
    expect(guideIds(chart)).toContain('axis-y:line');
    expect(guideIds(chart)).not.toContain('A/axis-y:line');
    expect((chart.plotClip?.path ?? '').split('M').length - 1).toBe(1);
    // 回到单块 plot 后所有行都在同一格
    expect(chart.nodesOf().size).toBe(4);
  });

  it('SVG 后端：多矩形裁剪写成一条 path，节点仍共用同一个 url', () => {
    const app = new App({ width: 300, height: 200, renderer: 'svg' });
    const chart = chartPlugin<Row>({
      data: DATA,
      key: (row) => `${row.q}/${row.m}`,
      channels: {
        x: { field: 'm', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width] }) },
        y: { field: 'v', baseline: 0, scale: (domain, plot) => linearScale({ domain: [0, domainRange(domain)[1]], range: [plot.height, 0] }) },
      },
      coord: cartesian(PLOT),
      facet: { field: 'q', columns: 2, gap: { x: 20, y: 0 } },
    });
    app.use(chart);
    app.render();

    const svg = (app.getLayer(CHART_LAYERS.marks) as Layer).renderer.el as unknown as SVGSVGElement;
    const defs = svg.querySelectorAll('defs clipPath');
    expect(defs.length).toBe(1);
    // 两格的矩形写在同一条 d 里：`userSpaceOnUse` 下多子路径就是并集
    const d = defs[0].querySelector('path')?.getAttribute('d') ?? '';
    expect(d.split('M').length - 1).toBe(2);
    const rects = [...svg.querySelectorAll('rect')];
    expect(rects).toHaveLength(DATA.length);
    expect(defs[0].id).toBeTruthy();
    for (const rect of rects) expect(rect.getAttribute('clip-path')).toBe(`url(#${defs[0].id})`);
  });

  it('多子层：每个子层在每格各有一套节点，绘制顺序仍是声明顺序', () => {
    const { chart } = makeChart(DATA, {
      children: [{ type: 'bar' }, { type: 'point', channels: { y: { field: 'v', baseline: 0 } } }],
    });

    expect(chart.children).toEqual(['bar', 'point']);
    expect(chart.nodesOf('bar', 'A').size).toBe(2);
    expect(chart.nodesOf('point', 'A').size).toBe(2);
    expect(chart.nodesOf('point', 'B').size).toBe(2);
  });
});
