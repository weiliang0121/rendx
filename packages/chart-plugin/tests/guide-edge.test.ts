import { beforeEach, describe, expect, it } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { axisSize, bandScale, buildGuides, cartesian, defaultMaxLabels, guideTicks, identityScale, linearScale, timeScale } from '../src/main';
import { GuideRenderer } from '../src/guide/renderer';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, LineShape, PathShape, TextShape } from '@weiliang0121/rendx-engine';
import type { ChartTransitionOptions, Coord, GuideContext, GuideLayerName, GuideNodeSpec, GuidePathGeometry, GuideSpec, GuideTextGeometry, PlotRect, Scale } from '../src/main';
import type { GuideRenderHost } from '../src/guide/renderer';

/**
 * guide 子系统的边缘分支。
 *
 * 一半是纯函数（`buildGuides`）：断言「少产出哪几个节点」，不是「没抛错」——`hidden`、
 * 默认值这类开关写错时不会报任何错，只会多画或少画一个节点，所以必须逐 id 比对。
 *
 * 另一半是渲染器（`GuideRenderer` 没有导出到 main，直接从模块 import，配一个手写 host）：
 * 断言的是「坐标系没了整帧跳过」「层不在就跳过那层的节点」「同一帧只解析一次子层标度」
 * 「edge 模式下轴落在哪几格」——这些都是插件本体不方便构造出来的状态。
 */

beforeEach(() => {
  installMockCanvas();
});

const PLOT: PlotRect = { x: 0, y: 0, width: 100, height: 100 };

/** 轴 / 网格 / 图例求值用的上下文：x 是两个类别，y 是 0–10 的数值 */
const ctx = (extra: Partial<GuideContext> = {}): GuideContext => ({
  coord: cartesian(PLOT),
  plot: PLOT,
  scales: {
    x: bandScale({ domain: ['a', 'b'], range: [0, PLOT.width] }),
    y: linearScale({ domain: [0, 10], range: [PLOT.height, 0] }),
  },
  ...extra,
});

const ids = (specs: readonly GuideNodeSpec[]): string[] => specs.map((spec) => spec.id);

function specOf(specs: readonly GuideNodeSpec[], id: string): GuideNodeSpec {
  const found = specs.find((spec) => spec.id === id);
  if (!found) throw new Error(`没有产出节点「${id}」`);
  return found;
}

/** 取文字几何：kind 不对就直接抛，不靠 `as` 把形状错误藏起来 */
function textOf(specs: readonly GuideNodeSpec[], id: string): GuideTextGeometry {
  const geometry = specOf(specs, id).geometry;
  if (geometry.kind !== 'text') throw new Error(`节点「${id}」不是文字`);
  return geometry;
}

function pathOf(specs: readonly GuideNodeSpec[], id: string): GuidePathGeometry {
  const geometry = specOf(specs, id).geometry;
  if (geometry.kind !== 'path') throw new Error(`节点「${id}」不是路径`);
  return geometry;
}

describe('guide / 轴的边缘选项', () => {
  it('不写 axis 时按 x 画：节点名与轴线方向都落在 x 轴上', () => {
    const specs = buildGuides([{ type: 'axis', tick: { values: [] } }], ctx());

    // 名字自动起成 axis-x；轴线贴 plot 下边（y = 100）而不是贴左边（x = 0）
    expect(ids(specs)).toEqual(['axis-x:line']);
    expect(specs[0].geometry).toEqual({ kind: 'line', x1: 0, y1: 100, x2: 100, y2: 100 });
  });

  it('line.hidden：整条轴线不产出，刻度线与标签照旧', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'x', line: { hidden: true }, tick: { values: ['a', 'b'] } }], ctx());

    // 少了 axis-x:line 这一个 id，其余一个不少：轴线画在 guides 层，两条刻度线也在
    expect(ids(specs)).toEqual(['axis-x:tick:0', 'axis-x:label:0', 'axis-x:tick:1', 'axis-x:label:1']);
  });

  it('tickLine.hidden：刻度线不产出，轴线与标签照旧', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'x', tickLine: { hidden: true }, tick: { values: ['a', 'b'] } }], ctx());

    expect(ids(specs)).toEqual(['axis-x:line', 'axis-x:label:0', 'axis-x:label:1']);
  });

  it('label.hidden：标签不产出，轴线与刻度线照旧', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'x', label: { hidden: true }, tick: { values: ['a', 'b'] } }], ctx());

    // 标签是唯一落在 labels 层的产物：它一关，这一层就不该再有这条轴的节点
    expect(ids(specs)).toEqual(['axis-x:line', 'axis-x:tick:0', 'axis-x:tick:1']);
    expect(specs.some((spec) => spec.layer === 'labels')).toBe(false);
  });

  it('y 向轴的 tickLine.hidden 与 label.hidden 各少产出一种节点', () => {
    const noTick = buildGuides([{ type: 'axis', axis: 'y', tickLine: { hidden: true }, tick: { values: [0, 10] } }], ctx());
    expect(ids(noTick)).toEqual(['axis-y:line', 'axis-y:label:0', 'axis-y:label:1']);

    const noLabel = buildGuides([{ type: 'axis', axis: 'y', label: { hidden: true }, tick: { values: [0, 10] } }], ctx());
    expect(ids(noLabel)).toEqual(['axis-y:line', 'axis-y:tick:0', 'axis-y:tick:1']);
  });

  it('y 轴标题不写 fontSize 时用默认 12：字号与标题位置都由给定尺寸算出', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'y', title: { text: '数值' } }], ctx());

    expect(specOf(specs, 'axis-y:title').attrs.fontSize).toBe(12);
    // 轴带默认 28、字号 12 → 锚点离轴线 28 − 12/2 = 22（朝轴外，即 −22）；竖排读，转 −90°
    expect(textOf(specs, 'axis-y:title')).toEqual({ kind: 'text', text: '数值', x: -22, y: 50, rotate: -90 });
  });

  it('axisSize：写不写 size 都能问轴带厚度，默认 28 与标题落点用的是同一个常量', () => {
    expect(axisSize({ type: 'axis' })).toBe(28);
    expect(axisSize({ type: 'axis', size: 40 })).toBe(40);

    // 交叉验证：默认厚度 28 时标题落在「plot 下边 + 28 − 12/2」——两个数出自同一个常量
    const specs = buildGuides([{ type: 'axis', axis: 'x', title: { text: '月份' } }], ctx());
    expect(textOf(specs, 'axis-x:title').y).toBe(PLOT.height + axisSize({ type: 'axis' }) - 12 / 2);
  });
});

describe('guide / 网格的边缘选项', () => {
  it('hidden 的网格一个节点都不产出', () => {
    // 空数组而不是「只剩轴线」：网格本来就没有轴线，hidden 必须连刻度线一起停
    expect(buildGuides([{ type: 'grid', hidden: true, tick: { values: [0] } }], ctx())).toEqual([]);
    expect(buildGuides([{ type: 'grid', axis: 'x', hidden: true, tick: { values: ['a'] } }], ctx())).toEqual([]);
  });

  it('dash 非空时拼成 strokeDasharray；空数组表示实线、属性根本不出现', () => {
    const dashed = buildGuides([{ type: 'grid', axis: 'y', dash: [4, 2, 1], tick: { values: [5] } }], ctx());
    // 逗号连接是 SVG 的写法：canvas 与 svg 两个后端读的是同一个字符串
    expect(specOf(dashed, 'grid:line:0').attrs.strokeDasharray).toBe('4,2,1');

    const solid = buildGuides([{ type: 'grid', axis: 'y', dash: [], tick: { values: [5] } }], ctx());
    // 空数组不写属性：写 '' 也会被当成「有虚线设置」，后端行为不一致
    expect('strokeDasharray' in specOf(solid, 'grid:line:0').attrs).toBe(false);
  });

  it('axis 为 x 的网格线是竖的：x1 等于 x2，两端跨满 plot 高', () => {
    const specs = buildGuides([{ type: 'grid', axis: 'x', tick: { values: ['a', 'b'] } }], ctx());

    // 两个类别在 0–100 上的中心是 25 与 75；竖线的 x 取类别位置、y 跨满 plot
    expect(specOf(specs, 'grid:line:0').geometry).toEqual({ kind: 'line', x1: 25, y1: 0, x2: 25, y2: 100 });
    expect(specOf(specs, 'grid:line:1').geometry).toEqual({ kind: 'line', x1: 75, y1: 0, x2: 75, y2: 100 });
  });

  it('不写 axis 与显式写 y 完全等价：横线的位置由 y 标度决定', () => {
    const implicit = buildGuides([{ type: 'grid', tick: { values: [5] } }], ctx());
    const explicit = buildGuides([{ type: 'grid', axis: 'y', tick: { values: [5] } }], ctx());

    expect(implicit).toEqual(explicit);
    // 5 在域 [0, 10] 的中点：横线落在 y = 50、跨满 plot 宽
    expect(specOf(implicit, 'grid:line:0').geometry).toEqual({ kind: 'line', x1: 0, y1: 50, x2: 100, y2: 50 });
  });
});

describe('guide / 图例的边缘选项', () => {
  it('带 title 时多一个标题节点：贴在条目上方，字号默认 12', () => {
    const specs = buildGuides([{ type: 'legend', x: 10, y: 10, title: { text: '图例' }, items: [{ label: 'A', color: '#f00' }] }], ctx());

    // 标题先产出、条目随后：id 以 :title 结尾，条目仍然是 0 号格
    expect(ids(specs)).toEqual(['legend:title', 'legend:item:0:swatch', 'legend:item:0:label']);

    expect(specOf(specs, 'legend:title').attrs.fontSize).toBe(12);
    // 标题贴在整块左上角（给定坐标），textAnchor=start 所以 x 不再调整
    expect(textOf(specs, 'legend:title')).toEqual({ kind: 'text', text: '图例', x: 10, y: 10 });

    // 条目被标题往下推「字号 + 8」：不推的话第一格会压在标题上
    expect(textOf(specs, 'legend:item:0:label').y).toBe(10 + 12 + 8 + 20 / 2);
  });

  it('shape 为 line 的色块是水平线段：起止都在格子竖直中线上', () => {
    const specs = buildGuides([{ type: 'legend', x: 10, y: 10, items: [{ label: 'L', color: '#0a0', shape: 'line' }] }], ctx());

    // 默认 swatchWidth 10、itemHeight 20：线段在格子竖直中线 y = 10 + 10 上
    expect(specOf(specs, 'legend:item:0:swatch').geometry).toEqual({ kind: 'line', x1: 10, y1: 20, x2: 20, y2: 20 });
    // 线形色块是描边不是填充：只给 fill 的话线段看不见
    expect(specOf(specs, 'legend:item:0:swatch').attrs).toEqual({ stroke: '#0a0', strokeWidth: 2 });
  });

  it('shape 为 circle 的色块走 path，半径取宽高较小者的一半', () => {
    const wide = buildGuides([{ type: 'legend', x: 0, y: 0, swatchWidth: 20, swatchHeight: 10, items: [{ label: 'C', color: '#00a', shape: 'circle' }] }], ctx());
    // 宽 20 高 10：半径按 5 算而不是按 10 算，否则圆会溢出格子
    expect(pathOf(wide, 'legend:item:0:swatch').path).toBe('M5 10a5 5 0 1 0 10 0a5 5 0 1 0 -10 0');

    const square = buildGuides([{ type: 'legend', x: 0, y: 0, swatchWidth: 20, swatchHeight: 20, items: [{ label: 'C', color: '#00a', shape: 'circle' }] }], ctx());
    // 宽高相等时半径就是 10：证明取的是 min 而不是某个固定值
    expect(pathOf(square, 'legend:item:0:swatch').path).toBe('M0 10a10 10 0 1 0 20 0a10 10 0 1 0 -20 0');
  });
});

describe('guide / 刻度的边缘输入', () => {
  /** 位置恒在中点、且没有 step / ticks 的标度：把「值画不出来」与「标签怎么印」分开看 */
  const pinned: Scale = { domain: [0, 1], range: [0, 100], map: () => 50, invert: () => 0 };

  it('非有限的数字刻度值原样印成字符串：标签不能是空串、也不能让刻度整条消失', () => {
    const ticks = guideTicks(pinned, 100, { values: [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY] });

    expect(ticks.map((tick) => tick.label)).toEqual(['NaN', 'Infinity', '-Infinity']);
    // 三个值都还在刻度表里：丢的只该是位置非有限的那种刻度，不是这一类值
    expect(ticks.map((tick) => tick.position)).toEqual([50, 50, 50]);
  });

  it('Date 刻度值印成 UTC 的 YYYY-MM-DD：不随本地时区变', () => {
    const scale = timeScale({ domain: [new Date('2024-03-01T00:00:00.000Z'), new Date('2024-03-31T00:00:00.000Z')], range: [0, 100] });
    // 13:47 UTC 仍然印 03-05：取的是 UTC 那一日，标签在任何时区的机器上都一样
    const ticks = guideTicks(scale, 100, { values: [new Date('2024-03-05T13:47:31.000Z')] });

    expect(ticks.map((tick) => tick.label)).toEqual(['2024-03-05']);
  });

  it('时间轴按实际刻度自动区分秒、毫秒、跨日和逆序的 UTC 标签', () => {
    const start = Date.UTC(2026, 2, 8);
    const scale = (delta: number) => timeScale({ domain: [start, start + delta], range: [0, 480] });
    expect(guideTicks(scale(2_000), 480, { interval: 1_000 }).map((t) => t.label)).toEqual(['00:00:00', '00:00:01', '00:00:02']);
    expect(guideTicks(scale(2), 480, { interval: 1 }).map((t) => t.label)).toEqual(['00:00:00.000', '00:00:00.001', '00:00:00.002']);
    expect(guideTicks(scale(-7_200_000), 480, { interval: 3_600_000 }).map((t) => t.label)).toEqual(['2026-03-08 00:00', '2026-03-07 23:00', '2026-03-07 22:00']);
    expect(guideTicks(scale(86_400_000), 480, { interval: 86_400_000 }).map((t) => t.label)).toEqual(['2026-03-08', '2026-03-09']);
    expect(guideTicks(scale(60_000), 480, { values: [start, start + 60_000], format: 'HH:mm:ss' }).map((t) => t.label)).toEqual(['00:00:00', '00:01:00']);
    const custom = guideTicks(scale(2), 480, { values: [start + 1], format: (value, i) => `${i}/${value}` });
    expect(custom[0]).toMatchObject({ value: start + 1, label: `0/${start + 1}` });
  });

  it('显式步长遇到域端点不是数字时铺不出刻度：空表，也不抛错', () => {
    const categorical: Scale = { domain: ['a', 'b'], range: [0, 100], map: () => 50, invert: () => 0 };
    expect(guideTicks(categorical, 100, { interval: 10 })).toEqual([]);

    // 同一个标度换成数字域就能铺：证明空结果来自端点不可转成数字，而不是 interval 被忽略
    expect(guideTicks(linearScale({ domain: [0, 100], range: [0, 100] }), 100, { interval: 40, maxLabels: 20 }).map((tick) => tick.value)).toEqual([0, 40, 80]);
  });

  it('递减域按显式步长铺刻度：值与位置都反向，首尾仍是域端点', () => {
    const backward = guideTicks(linearScale({ domain: [100, 0], range: [100, 0] }), 100, { interval: 25, maxLabels: 20 });

    // 值从大到小（域的方向），位置也随之从 100 到 0：轴的读数方向跟域一致
    expect(backward.map((tick) => tick.value)).toEqual([100, 75, 50, 25, 0]);
    expect(backward.map((tick) => tick.position)).toEqual([100, 75, 50, 25, 0]);
  });

  it('值数量远大于上限时等步长抽样：末位落在步长上就不补、落不上就补并挤掉一个', () => {
    const scale = linearScale({ domain: [0, 100], range: [0, 100] });
    const values = (count: number) => Array.from({ length: count }, (_, i) => i);

    // 100 个值、上限 12 → 步长 9，正好抽到末位 99：不补，数量就等于上限
    const aligned = guideTicks(scale, 100, { values: values(100), maxLabels: 12 });
    expect(aligned.map((tick) => tick.value)).toEqual([0, 9, 18, 27, 36, 45, 54, 63, 72, 81, 90, 99]);

    // 20 个值、上限 7 → 步长 3，抽到 18 就到头了：补上 19，再挤掉一个免得超上限
    const pushed = guideTicks(scale, 100, { values: values(20), maxLabels: 7 });
    expect(pushed.map((tick) => tick.value)).toEqual([0, 3, 6, 9, 12, 15, 19]);

    // 上限 8 → 同样是步长 3，但补完还没到上限，不用挤
    const roomy = guideTicks(scale, 100, { values: values(20), maxLabels: 8 });
    expect(roomy.map((tick) => tick.value)).toEqual([0, 3, 6, 9, 12, 15, 18, 19]);
  });

  it('标度没有 ticks 方法时返回空刻度表：不假装自己会算', () => {
    // 手写标度只承诺 map / invert：轴不能因为「对方没给 ticks」就抛错或凭空造刻度
    expect(guideTicks(pinned, 100, {})).toEqual([]);
  });

  it('像素槽位报不出数字（identity）时上限退回最小间距口径', () => {
    // identity 的 range 只是占位：slots 是 NaN，拿它去 min 会得到 NaN，所以只能用 byGap（2400）
    expect(defaultMaxLabels(identityScale(), 2400, { minGap: 1 })).toBe(2400);
    // 同一段 range 换成连续标度就报得出 2 个槽位，上限随之被它卡住——差别只在 slots 是不是数
    expect(defaultMaxLabels(linearScale({ domain: [0, 1], range: [0, 1] }), 2400, { minGap: 1 })).toBe(2);
  });
});

// ── 渲染器：GuideRenderer 没导出到 main，配一个手写 host 直接测 ──

type Panel = ReturnType<GuideRenderHost['panels']>[number];

const panel = (id: string | null, index: number): Panel => ({ id, index, value: id, cell: PLOT, plot: PLOT, title: null });

/** 一条最简的自定义 guide：只给属性，用来观察节点身份与不透明度 */
const probe = (fill: string): GuideSpec => ({
  type: 'custom',
  id: 'probe',
  build: () => [{ id: 'x', layer: 'guides', attrs: { fill }, geometry: { kind: 'text', text: 'hi', x: 5, y: 6 } }],
});

interface HostState {
  coord: Coord | null;
  panels: readonly Panel[];
  guides: readonly GuideSpec[];
  transition: ChartTransitionOptions | null;
  edge: boolean;
  columns: number;
  missingLayers: readonly GuideLayerName[];
  child: (name: string) => Readonly<Record<string, Scale>> | undefined;
  /** 子层标度被真正解析了几次：缓存命中时不该增加 */
  childCalls: string[];
}

/**
 * 手写 host：渲染器只看这一面。
 *
 * 层用真的 `Layer`（节点要真的挂上去才能断言「层上留没留残骸」），其余全是函数——
 * 每个用例改 `state` 的一个字段，就能造出插件本体不方便构造的那几种状态。
 */
function makeHost(overrides: Partial<HostState> = {}) {
  const app = new App({ width: 400, height: 300, layers: ['edge:grid', 'edge:labels', 'edge:guides'] });
  const layers: Record<GuideLayerName, Layer> = {
    grid: app.getLayer('edge:grid') as Layer,
    labels: app.getLayer('edge:labels') as Layer,
    guides: app.getLayer('edge:guides') as Layer,
  };
  const state: HostState = {
    coord: cartesian(PLOT),
    panels: [panel(null, 0)],
    guides: [],
    transition: null,
    edge: false,
    columns: 1,
    missingLayers: [],
    child: () => undefined,
    childCalls: [],
    ...overrides,
  };
  const host: GuideRenderHost = {
    coord: () => state.coord,
    panels: () => state.panels,
    plotOf: (current) => current.plot,
    coordFor: (plot) => cartesian(plot),
    panelScales: () => ({ x: bandScale({ domain: ['a', 'b'], range: [0, PLOT.width] }), y: linearScale({ domain: [0, 10], range: [PLOT.height, 0] }) }),
    childScales: () => (name) => {
      state.childCalls.push(name);
      return state.child(name);
    },
    layer: (name) => (state.missingLayers.includes(name) ? null : layers[name]),
    guides: () => state.guides,
    transition: () => state.transition,
    edge: () => state.edge,
    columns: () => state.columns,
  };
  return { host, state, layers, renderer: new GuideRenderer(host) };
}

describe('chart / guide 渲染器的边缘分支', () => {
  it('coord() 返回 null 时整帧不画：既不建节点，也不把已有节点当成「该消失」', () => {
    const { renderer, state, layers } = makeHost({ guides: [{ type: 'axis', axis: 'x', tick: { values: [] } }] });
    renderer.render();
    expect([...renderer.nodes.keys()]).toEqual(['axis-x:line']);
    expect(layers.guides.children).toHaveLength(1);

    // 坐标系还没装配好（或已经被拆掉）：这一帧直接返回
    state.coord = null;
    state.guides = [];
    renderer.render();
    expect([...renderer.nodes.keys()]).toEqual(['axis-x:line']);
    expect(layers.guides.children).toHaveLength(1);

    // 装回来之后同一份改动才生效：证明上一帧是真的没执行，而不是被缓存住了
    state.coord = cartesian(PLOT);
    renderer.render();
    expect([...renderer.nodes.keys()]).toEqual([]);
    expect(layers.guides.children).toHaveLength(0);
  });

  it('没有面板（空数据）时退回外层 plot：轴照画，节点名不带面板前缀', () => {
    const { renderer } = makeHost({ panels: [], guides: [{ type: 'axis', axis: 'x', tick: { values: [] } }] });
    renderer.render();

    // 退化面板的 id 是 null，名字不带分面前缀。
    expect([...renderer.nodes.keys()]).toEqual(['axis-x:line']);
  });

  it('host.layer() 没有那一层时只跳过那层的节点，装回来之后才补建', () => {
    const { renderer, state, layers } = makeHost({
      guides: [{ type: 'axis', axis: 'y', title: { text: '值' }, tick: { values: [0] } }],
      missingLayers: ['labels'],
    });
    renderer.render();
    // 轴线与刻度线在 guides 层：照画；标签与标题在 labels 层：一个都不建
    expect([...renderer.nodes.keys()]).toEqual(['axis-y:line', 'axis-y:tick:0']);
    expect(layers.labels.children).toHaveLength(0);

    // 层装回来：被跳过的那两个节点这一帧才出现（跳过的 id 没被记成「已见过」）
    state.missingLayers = [];
    renderer.render();
    expect([...renderer.nodes.keys()]).toEqual(['axis-y:line', 'axis-y:tick:0', 'axis-y:label:0', 'axis-y:title']);
    expect(layers.labels.children).toHaveLength(2);
  });

  it('同一帧里两条 guide 要同一个子层：标度只解析一次，两处落到同一高度', () => {
    const rate = { y: linearScale({ domain: [0, 10], range: [PLOT.height, 0] }) };
    const { renderer, state } = makeHost({
      guides: [
        { type: 'axis', axis: 'y', side: 'right', child: 'rate', tick: { values: [5] } },
        { type: 'grid', axis: 'y', child: 'rate', tick: { values: [5] } },
      ],
      child: () => rate,
    });
    renderer.render();
    // 双轴图的右轴与右轴网格指向同一个子层：一帧问一次就够
    expect(state.childCalls).toEqual(['rate']);

    // 两条 guide 拿的必须是同一份标度：值 5 在轴上落在 50，网格线也在 50
    expect((renderer.nodes.get('axis-y-right:label:0') as Node).shape as TextShape).toMatchObject({ y: 50 });
    const gridLine = (renderer.nodes.get('grid:line:0') as Node).shape as LineShape;
    expect([gridLine.y1, gridLine.y2]).toEqual([50, 50]);

    // 缓存只管一帧：子层在重排里会换标度，跨帧复用会把轴画在旧位置上
    renderer.render();
    expect(state.childCalls).toEqual(['rate', 'rate']);
  });

  it('guides 为 edge 时：非轴每格都画，x 轴只画最后一行，y 轴按左右列落位', () => {
    const panels = ['p0', 'p1', 'p2', 'p3'].map((id, index) => panel(id, index));
    const { renderer } = makeHost({
      panels,
      edge: true,
      columns: 2,
      guides: [
        { type: 'axis', axis: 'x', id: 'ax', tick: { values: [] } },
        // 不写 axis 的那条也按 x 算：edge 模式下「默认方向」要落到最后一行
        { type: 'axis', id: 'adef', tick: { values: [] } },
        { type: 'axis', axis: 'y', id: 'ayl', tick: { values: [] } },
        { type: 'axis', axis: 'y', side: 'right', id: 'ayr', tick: { values: [] } },
        { type: 'grid', axis: 'y', id: 'g', tick: { values: [5] } },
        { type: 'custom', id: 'note', build: () => [{ id: 'n', layer: 'guides', attrs: { fill: '#000' }, geometry: { kind: 'rect', x: 0, y: 0, width: 1, height: 1 } }] },
      ],
    });
    renderer.render();

    const all = [...renderer.nodes.keys()];
    const where = (guide: string) => all.filter((id) => id.split('/')[1]?.startsWith(`${guide}:`));
    // 4 格 2 列 → 2 行：x 轴只画在最后一行（p2 / p3）
    expect(where('ax')).toEqual(['p2/ax:line', 'p3/ax:line']);
    expect(where('adef')).toEqual(['p2/adef:line', 'p3/adef:line']);
    // 左 y 轴落在第一列（p0 / p2），右 y 轴落在最后一列（p1 / p3）：右轴跟着右边缘走
    expect(where('ayl')).toEqual(['p0/ayl:line', 'p2/ayl:line']);
    expect(where('ayr')).toEqual(['p1/ayr:line', 'p3/ayr:line']);
    // 非轴（网格、自定义注记）每格都要：边缘模式省的是轴，不是读数参照
    expect(where('g')).toEqual(['p0/g:line:0', 'p1/g:line:0', 'p2/g:line:0', 'p3/g:line:0']);
    expect(where('note')).toEqual(['p0/note:n', 'p1/note:n', 'p2/note:n', 'p3/note:n']);
  });

  it('退化面板（null id）带标题时标题 id 是 facet:title：不拼出「/facet:title」', () => {
    const { renderer } = makeHost({ panels: [{ ...panel(null, 0), title: '总量' }], guides: [] });
    renderer.render();

    // 面板标题贴在画图区正上方、水平居中；y 固定上移 6
    const node = renderer.nodes.get('facet:title') as Node;
    expect(node.shape as TextShape).toMatchObject({ text: '总量', x: 50, y: -6 });
  });

  it('不认识的缓动名字退回 linear：退场在各时间点都走直线', () => {
    const { renderer, state } = makeHost({ guides: [probe('#111')], transition: { exit: { duration: 100, easing: '不存在的缓动' } } });
    renderer.render();
    const node = renderer.nodes.get('probe:x') as Node;

    state.guides = [];
    renderer.render();
    renderer.step(0);
    renderer.step(25);
    // 线性在 1/4 处正好是 0.75（inOutCubic 会给 0.9375、outCubic 是 0.422）：
    // 名字不认识时退回 linear，而不是换成某个「更好看」的默认缓动
    expect(Number(node.attrs.get('opacity'))).toBeCloseTo(0.75, 6);

    // 走完照旧摘掉：缓动名字写错不影响退场收尾
    renderer.step(200);
    expect(renderer.nodes.has('probe:x')).toBe(false);
  });

  it('图例圆点的色块走 path 几何：PathShape 拿到的就是 circlePath 的 d', () => {
    const { renderer, layers } = makeHost({
      guides: [{ type: 'legend', x: 10, y: 10, swatchWidth: 20, swatchHeight: 10, items: [{ label: 'A', color: '#f00', shape: 'circle' }] }],
    });
    renderer.render();

    const node = renderer.nodes.get('legend:item:0:swatch') as Node;
    // 圆心在色块框中心 (20, 20)，半径取宽高较小者的一半 = 5
    expect(node.shape.command).toBe('path');
    expect((node.shape as PathShape).d).toBe('M15 20a5 5 0 1 0 10 0a5 5 0 1 0 -10 0');
    expect(layers.guides.children.includes(node)).toBe(true);
  });

  it('退场淡出没画完就被要回来：抢回同一个节点、取消退场，不留下半透明残影', () => {
    const { renderer, state } = makeHost({ guides: [probe('#111')], transition: { exit: { duration: 100 } } });
    renderer.render();
    const node = renderer.nodes.get('probe:x') as Node;
    // 没配进场时长：节点一上来就是全不透明（连 opacity 键都不写）
    expect(node.attrs.get('opacity')).toBeUndefined();

    state.guides = [];
    renderer.render();
    renderer.step(0);
    renderer.step(50);
    expect(Number(node.attrs.get('opacity'))).toBeCloseTo(0.5, 6);

    state.guides = [probe('#222')];
    renderer.render();
    // 同一个节点被抢回来：淡出没画完就先摘会闪一下
    expect(renderer.nodes.get('probe:x')).toBe(node);
    expect(node.attrs.get('fill')).toBe('#222');
    // 取消退场把 opacity 键删掉（缺省即 1）：没配 enter 时不会停在半透明上
    expect(node.attrs.get('opacity')).toBeUndefined();
    // 退场记录也没留下：否则下一帧还会继续把它往 0 拉
    expect(renderer.step(60)).toBe(false);
  });
});
