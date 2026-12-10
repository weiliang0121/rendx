import { beforeEach, describe, expect, it } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { bandScale, buildCustom, buildGuides, cartesian, chartPlugin, CHART_LAYERS, domainKeys, domainRange, linearScale, project, toScreen } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, LineShape, TextShape } from '@weiliang0121/rendx-engine';
import type { AnyMarkDefinition, GuideContext, GuideNodeSpec, GuideSpec, Key, MarkContext, MarkDefinition, MarkRow, MarkSpec, PlotRect, SeriesMarkDefinition } from '../src/main';

/**
 * 扩展点：自定义 mark 与自定义 guide。
 *
 * 这一组用例是 `docs/chart/custom.md` 的可执行版本——文档写「会这样」，这里断言「确实这样」。
 * 两边必须一起改：改了扩展点而这里没改，教程就变成一段没人验证过的代码。
 */

beforeEach(() => {
  installMockCanvas();
});

interface Row {
  readonly m: string;
  readonly v: number;
}

const ROWS: Row[] = [
  { m: '一月', v: 40 },
  { m: '二月', v: 80 },
  { m: '三月', v: 20 },
];

const PLOT: PlotRect = { x: 20, y: 10, width: 300, height: 100 };

const valueScale = (max = 100) => linearScale({ domain: [0, max], range: [PLOT.height, 0] });

const categoryScale = (keys: readonly Key[]) => bandScale({ domain: keys, range: [0, PLOT.width] });

const channels = (max = 100) => ({
  x: { field: 'm', scale: (domain: Parameters<typeof domainKeys>[0]) => categoryScale(domainKeys(domain)) },
  y: { field: 'v', baseline: 0, scale: () => valueScale(max) },
});

/** 数值标签：自定义 mark 的最小完整形态——一个节点、一行数据、几何全由标度算出 */
function createLabelMark(options: { offset?: number; format?: (value: number) => string } = {}): MarkDefinition<Row> {
  const { offset = 8, format = (value) => String(value) } = options;

  return {
    type: 'value-label',
    // 文字不参与命中：点在标签上应该命中所属的柱子，而不是这块没有意义的空白
    traits: { pickable: false },
    create: () => Node.create('text', { fontSize: 10, fill: '#000', textAnchor: 'middle' }),
    update(node, row: MarkRow<Row>, ctx: MarkContext) {
      const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values.y));
      if (!point) {
        // 缺值不画：留在 (0, 0) 会冒充一条真实读数，但节点身份要留着（数据回来仍是它）
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);
      (node.shape as TextShape).from(format(Number(row.values.y)), point[0], point[1] - offset);
      // 几何变了要自己标脏：渲染队列按 dirty 重建
      node.setDirty(true);
    },
  };
}

/** 自定义系列 mark：一个系列一个节点，一次拿到整组行 */
function createBandMark(): SeriesMarkDefinition<Row> {
  return {
    type: 'range-band',
    series: true,
    create: () => Node.create('path', { stroke: 'none' }),
    update(node, rows: readonly MarkRow<Row>[], ctx: MarkContext) {
      const xs = rows.map((row) => project(ctx.scales.x, row.values.x)).filter((x): x is number => x !== undefined);
      if (xs.length === 0) {
        node.setVisible(false);
        return;
      }
      const band = project(ctx.scales.y, 0) ?? 0;
      const [x0, y0] = ctx.coord.map(Math.min(...xs), band);
      const [x1] = ctx.coord.map(Math.max(...xs), band);
      node.shape.from(`M${x0},${y0}L${x1},${y0}`);
      node.setDirty(true);
    },
  };
}

interface MountOptions {
  readonly children?: MarkSpec<Row>[];
  readonly marks?: AnyMarkDefinition<Row>[];
  readonly guides?: readonly GuideSpec[];
}

function mountChart(options: MountOptions = {}) {
  const app = new App({ width: 400, height: 200 });
  const chart = chartPlugin<Row>({
    data: ROWS,
    key: (row) => row.m,
    channels: channels(),
    coord: cartesian(PLOT),
    children: options.children,
    marks: options.marks,
    guides: options.guides,
  });
  app.use(chart);
  return { app, chart };
}

const nodesOn = (app: App, name: string) => ((app.getLayer(name) as Layer).getQueue() as Node[]).length;

describe('自定义 mark / 注册与几何', () => {
  it('marks 选项注册的类型可以当子层用：一行一个节点，坐标由标度算出', () => {
    const { app, chart } = mountChart({ children: [{ type: 'bar' }, { type: 'value-label', clip: false }], marks: [createLabelMark()] });

    const labels = chart.nodesOf('value-label');
    expect(labels.size).toBe(ROWS.length);
    const feb = labels.get('二月')?.shape as TextShape;
    expect(feb.text).toBe('80');
    // 80/100 → 标度 20 → plot.y(10) + 20 = 30，标签再上移 8；浮点不保证整值，比到 1e-6
    expect(feb.y).toBeCloseTo(22, 6);
    // 两个子层同住 marks 层：多子层是按声明顺序插进同一层的，不是两层
    expect(nodesOn(app, CHART_LAYERS.marks)).toBe(ROWS.length * 2);
  });

  it('换标度后标签整体移动，节点身份不变', () => {
    const { chart } = mountChart({ children: [{ type: 'value-label', clip: false }], marks: [createLabelMark()] });
    const before = chart.nodesOf('value-label').get('二月') as Node;
    const yBefore = (before.shape as TextShape).y;

    chart.setChannels(channels(200));
    chart.render();

    const after = chart.nodesOf('value-label').get('二月') as Node;
    expect(after).toBe(before);
    // 同一个 80 在 [0,200] 上只走到一半高度，位置更低
    expect((after.shape as TextShape).y).toBeGreaterThan(yBefore);
  });

  it('register() 与构造选项等价：先 use 再注册、再加子层也能画', () => {
    const { chart } = mountChart({ children: [{ type: 'bar' }] });
    expect(chart.nodesOf('bar').size).toBe(ROWS.length);

    chart.register(createLabelMark());
    chart.addMark({ type: 'value-label', id: 'label', clip: false });
    chart.render();

    expect(chart.nodesOf('label').size).toBe(ROWS.length);
    expect(chart.children).toEqual(['bar', 'label']);
  });

  it('类型写错不会有任何提示：这个子层什么都不画，也不抛错', () => {
    // 这条正是「会被骗过去」的错：控制台干净、图上什么都没有，只有节点数是 0
    const { chart } = mountChart({ children: [{ type: 'value-lable' }] });
    expect(chart.nodesOf('value-lable').size).toBe(0);
    expect(chart.children).toEqual(['value-lable']);
  });

  it('自定义系列 mark：一个系列一个节点，拿到整组行', () => {
    const { chart } = mountChart({ children: [{ type: 'range-band' }], marks: [createBandMark()] });
    // 系列 mark 不走 join 的逐行节点表：它们的记录在 seriesNodes 那一侧
    expect(chart.seriesNodesOf('range-band').size).toBe(1);
    expect(chart.nodesOf('range-band').size).toBe(0);
  });
});

/** 阈值线：一条横线 + 右端文字，位置全部来自 ctx——这就是自定义 guide 的全部本事 */
function targetNodes(context: GuideContext, value: number, style: { stroke: string; label: string }): GuideNodeSpec[] {
  const y = project(context.scales.y, value);
  if (y === undefined) return [];
  const [, py] = context.coord.map(0, y);
  const right = context.plot.x + context.plot.width;
  return [
    { id: 'line', layer: 'guides', attrs: { stroke: style.stroke, strokeWidth: 1, strokeDasharray: '4,4' }, geometry: { kind: 'line', x1: context.plot.x, y1: py, x2: right, y2: py } },
    { id: 'label', layer: 'labels', attrs: { fill: style.stroke, fontSize: 10, textAnchor: 'end', dominantBaseline: 'middle' }, geometry: { kind: 'text', text: style.label, x: right - 2, y: py } },
  ];
}

const targetGuide = (value: number, style: { stroke: string; label: string }, id = 'target'): GuideSpec => ({ type: 'custom', id, build: (context) => targetNodes(context, value, style) });

describe('自定义 guide / 求值', () => {
  const ctx = (): GuideContext => ({ coord: cartesian(PLOT), plot: PLOT, scales: { x: categoryScale(['一月', '二月', '三月']), y: valueScale() }, dpr: 1 });

  it('节点 id 带 guide 前缀；层与几何原样透传', () => {
    const specs = buildGuides([targetGuide(25, { stroke: '#000', label: '目标 25' })], ctx());
    expect(specs.map((spec) => spec.id)).toEqual(['target:line', 'target:label']);
    expect(specs[0].layer).toBe('guides');
    expect(specs[1].layer).toBe('labels');
  });

  it('位置来自 ctx：25 在 [0,100] 上落在 plot 四分之一高度处', () => {
    const specs = buildGuides([targetGuide(25, { stroke: '#000', label: '目标 25' })], ctx());
    // linear [0,100] → [100,0]：25 → 75；cartesian(plot.y=10) → 85
    expect(specs[0].geometry).toEqual({ kind: 'line', x1: 20, y1: 85, x2: 320, y2: 85 });
    expect(specs[1].geometry).toEqual({ kind: 'text', text: '目标 25', x: 318, y: 85 });
  });

  it('同一份 context 两次求值完全一致：guide 仍然是纯函数', () => {
    const spec = targetGuide(25, { stroke: '#000', label: '目标 25' });
    expect(buildGuides([spec], ctx())).toEqual(buildGuides([spec], ctx()));
  });

  it('返回空数组就是「不画」：没有 hidden 开关，隐藏由 build 自己决定', () => {
    expect(buildGuides([{ type: 'custom', id: 'x', build: () => [] }], ctx())).toEqual([]);
    // 标度缺失时 targetNodes 自己返回 []，而不是画在零上
    const noScale: GuideContext = { coord: cartesian(PLOT), plot: PLOT, scales: {}, dpr: 1 };
    expect(buildGuides([targetGuide(25, { stroke: '#000', label: 'X' })], noScale)).toEqual([]);
  });

  it('同一条 guide 产出重复 id 当场报错，并指出是哪条 guide', () => {
    const dup: GuideSpec = {
      type: 'custom',
      id: 'dup',
      build: (): GuideNodeSpec[] => [
        { id: 'a', layer: 'guides', attrs: {}, geometry: { kind: 'line', x1: 0, y1: 0, x2: 1, y2: 1 } },
        { id: 'a', layer: 'guides', attrs: {}, geometry: { kind: 'text', text: 'x', x: 0, y: 0 } },
      ],
    };
    expect(() => buildGuides([dup], ctx())).toThrow(/guide「dup」产出了重复的节点 id/);
  });

  it('两条同 id 的自定义 guide 各自前缀，节点不会互相抢', () => {
    const specs = buildGuides([targetGuide(25, { stroke: '#000', label: 'A' }), targetGuide(75, { stroke: '#000', label: 'B' })], ctx());
    expect(specs.map((spec) => spec.id)).toEqual(['target:line', 'target:label', 'target#2:line', 'target#2:label']);
  });

  it('buildCustom 单独调用也拿得到同一份 ctx：不依赖插件', () => {
    const specs = buildCustom({ type: 'custom', id: 'solo', build: (context) => targetNodes(context, 50, { stroke: '#000', label: String(context.plot.width) }) }, ctx(), 'solo');
    expect(specs.map((spec) => spec.id)).toEqual(['solo:line', 'solo:label']);
    expect(specs[1].geometry).toEqual({ kind: 'text', text: '300', x: 318, y: 60 });
  });
});

describe('自定义 guide / 插件集成', () => {
  it('挂在 guides 层并按 id 复用：换数据后位置跟着标度走，节点不重建', () => {
    // 这一条要把 y 域交给数据（[0, max]），否则换数据域不变、位置当然也不变
    const app = new App({ width: 400, height: 200 });
    const chart = chartPlugin<Row>({
      data: ROWS,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => categoryScale(domainKeys(domain)) },
        y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      guides: [targetGuide(50, { stroke: '#888', label: '目标 50' })],
    });
    app.use(chart);

    const node = chart.guideNodes.get('target:line');
    // 域 [0,80]：50 → 100·(1 − 50/80) = 37.5，再加 plot.y
    expect((node?.shape as LineShape).y1).toBeCloseTo(47.5, 6);
    expect(nodesOn(app, CHART_LAYERS.guides)).toBe(1);

    chart.setData([
      { m: '一月', v: 10 },
      { m: '二月', v: 200 },
    ]);
    chart.render();

    // 域变成 [0, 200]：同一个 50 落在 3/4 高处，但节点还是那一个
    expect(chart.guideNodes.get('target:line')).toBe(node);
    expect((node?.shape as LineShape).y1).toBeCloseTo(10 + PLOT.height * 0.75, 6);
  });

  it('撤掉之后节点被销毁，层上不留残骸', () => {
    const { app, chart } = mountChart({ guides: [targetGuide(50, { stroke: '#888', label: '目标 50' })] });
    expect(nodesOn(app, CHART_LAYERS.guides)).toBe(1);

    chart.setGuides([]);
    chart.render();

    expect([...chart.guideNodes.keys()]).toEqual([]);
    expect(nodesOn(app, CHART_LAYERS.guides)).toBe(0);
  });

  it('facet 下每格各画一份：与网格同一规则，只有轴按边分格', () => {
    interface PanelRow extends Row {
      readonly g: string;
    }
    const data: PanelRow[] = [
      { m: 'a', v: 10, g: 'A' },
      { m: 'b', v: 20, g: 'A' },
      { m: 'c', v: 30, g: 'B' },
      { m: 'd', v: 40, g: 'B' },
    ];
    const app = new App({ width: 500, height: 240 });
    const chart = chartPlugin<PanelRow>({
      data,
      key: (row) => `${row.g}-${row.m}`,
      channels: {
        x: { field: 'm', scale: (domain) => categoryScale(domainKeys(domain)) },
        y: { field: 'v', baseline: 0, scale: () => linearScale({ domain: [0, 50], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      facet: { field: 'g', columns: 2, gap: { x: 10, y: 10 } },
      guides: [targetGuide(25, { stroke: '#888', label: '目标 25' })],
    });
    app.use(chart);

    expect(chart.panels.length).toBe(2);
    // 面板 id 会拼在 guide 节点 id 前面，否则两格的线会抢同一个节点
    const lines = [...chart.guideNodes.keys()].filter((id) => id.endsWith('target:line'));
    expect(lines).toHaveLength(2);
    expect(new Set(lines).size).toBe(2);
  });
});
