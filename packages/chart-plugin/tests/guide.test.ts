import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, buildGuides, cartesian, chartPlugin, CHART_LAYERS, defaultMaxLabels, domainKeys, domainRange, guideTicks, inferTickCount, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, Node } from '@weiliang0121/rendx-engine';
import type { GuideContext, GuideLineGeometry, GuideSpec, GuideTextGeometry, PlotRect, Scale } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

const PLOT: PlotRect = { x: 0, y: 0, width: 600, height: 200 };

const keys = (count: number): string[] => Array.from({ length: count }, (_, i) => `k${i}`);

const bandX = (domain: readonly string[], width = 600): Scale => bandScale({ domain, range: [0, width] });

const linearY = (domain: readonly [number, number], height = 200): Scale => linearScale({ domain, range: [height, 0] });

/** 只取某一个 id 的节点描述 */
function specOf(specs: ReturnType<typeof buildGuides>, id: string) {
  const found = specs.find((spec) => spec.id === id);
  if (!found) throw new Error(`missing guide node: ${id}`);
  return found;
}

const textOf = (specs: ReturnType<typeof buildGuides>, id: string) => specOf(specs, id).geometry as GuideTextGeometry;

describe('guide / 刻度生成', () => {
  it('类别标度：一个 key 一个刻度，位置来自 scale.map', () => {
    const scale = bandX(['a', 'b', 'c']);
    const ticks = guideTicks(scale, PLOT.width, { maxLabels: 10 });

    expect(ticks.map((tick) => tick.value)).toEqual(['a', 'b', 'c']);
    expect(ticks.map((tick) => tick.position)).toEqual([100, 300, 500]);
    expect(ticks[0].label).toBe('a');
  });

  it('连续标度：刻度位置就是标度输出，不另算一套', () => {
    const scale = linearY([0, 100]);
    const ticks = guideTicks(scale, PLOT.height, { count: 5, maxLabels: 10 });

    expect(ticks.map((tick) => tick.label)).toEqual(['0', '20', '40', '60', '80', '100']);
    for (const tick of ticks) expect(tick.position).toBeCloseTo(scale.map(tick.value), 10);
  });

  it('显式步长铺刻度：锚在步长的整数倍上，不是从域下界起算', () => {
    const scale = linearY([30, 1000]);
    const ticks = guideTicks(scale, PLOT.height, { interval: 250, maxLabels: 20 });
    expect(ticks.map((tick) => tick.value)).toEqual([250, 500, 750, 1000]);
  });

  it('稀疏浮点步长不会把 0.30000000000000004 印到标签上', () => {
    const scale = linearY([0, 1]);
    const ticks = guideTicks(scale, PLOT.height, { interval: 0.1, maxLabels: 20 });
    expect(ticks.map((tick) => tick.label).slice(0, 4)).toEqual(['0', '0.1', '0.2', '0.3']);
  });

  it('超过上限按等步长抽样，并且补上末位：标签数由输入决定，不由数据量决定', () => {
    const scale = bandX(keys(2000));
    const limit = defaultMaxLabels(scale, PLOT.width);
    expect(limit).toBe(25); // min(像素槽位 601, ⌊600 / 24⌋)

    const ticks = guideTicks(scale, PLOT.width);
    expect(ticks.length).toBeLessThanOrEqual(limit);
    expect(ticks[0].value).toBe('k0');
    expect(ticks[ticks.length - 1].value).toBe('k1999');
  });

  it('maxLabels 直接可从像素槽位取：密度只由 range 与 dpr 决定', () => {
    const scale = bandX(keys(10));
    expect(defaultMaxLabels(scale, 600, { minGap: 1 })).toBe(600);
    expect(defaultMaxLabels(scale, 600, { minGap: 1, dpr: 2 })).toBe(600); // slots 从 601 涨到 1201，仍被 600px 间距卡住
    expect(defaultMaxLabels(scale, 240, { minGap: 24 })).toBe(10);
  });

  it('默认刻度数只看轴长：短轴少、长轴多，上限 12', () => {
    expect(inferTickCount(0)).toBe(2);
    expect(inferTickCount(200)).toBe(2);
    expect(inferTickCount(600)).toBe(7);
    expect(inferTickCount(2000)).toBe(12);
  });

  it('map 给出非有限值的刻度被丢掉：画不出来也点不中', () => {
    const scale = { domain: ['a', 'b'], range: [0, 100] as const, map: (v: unknown) => (v === 'a' ? 10 : NaN), invert: () => undefined, step: () => 50, bandwidth: () => 50 };
    const ticks = guideTicks(scale, 600, { maxLabels: 10 });
    expect(ticks.map((tick) => tick.value)).toEqual(['a']);
  });
});

describe('guide / 轴', () => {
  const build = (specs: readonly GuideSpec[]) => buildGuides(specs, { coord: cartesian(PLOT), plot: PLOT, scales: { x: bandX(['a', 'b', 'c']), y: linearY([0, 100]) }, dpr: 1 });

  it('x 轴：轴线贴 plot 下边，刻度线朝外，标签挂在刻度末端', () => {
    const specs = build([{ type: 'axis', axis: 'x', tick: { maxLabels: 10 } }]);

    expect(specOf(specs, 'axis-x:line').geometry).toEqual({ kind: 'line', x1: 0, y1: 200, x2: 600, y2: 200 });

    const tick = textOf(specs, 'axis-x:label:0');
    // 轴长 600、3 个类别：带宽 200，中心在 100
    expect(tick.x).toBe(100);
    expect(tick.y).toBe(210); // 200 轴线 + 4 刻度线 + 6 标签间距
    expect(tick.text).toBe('a');

    const attrs = specOf(specs, 'axis-x:label:0').attrs;
    expect(attrs.textAnchor).toBe('middle');
    expect(attrs.dominantBaseline).toBe('hanging');
  });

  it('y 轴：标签右对齐，位置在轴带里；数值刻度来自标度', () => {
    const specs = build([{ type: 'axis', axis: 'y', tick: { count: 5, maxLabels: 10 } }]);
    const labels = specs.filter((spec) => spec.id.startsWith('axis-y:label:'));
    expect(labels.length).toBeGreaterThan(1);

    const first = textOf(specs, 'axis-y:label:0');
    expect(first.x).toBe(-10); // 0 - 刻度线 4 - 间距 6
    expect(specOf(specs, 'axis-y:label:0').attrs.textAnchor).toBe('end');
    expect(specOf(specs, 'axis-y:label:0').attrs.dominantBaseline).toBe('middle');
  });

  it('线宽用渲染层的属性名 strokeWidth：写成 lineWidth 会被静默忽略', () => {
    // canvas 读 strokeWidth 赋给 ctx.lineWidth，svg 把驼峰转成 stroke-width；
    // 两个后端都不认 lineWidth——写错了不报错，只是粗细永远是 1。
    const plain = build([{ type: 'axis', axis: 'x', tick: { maxLabels: 10 } }]);
    expect(specOf(plain, 'axis-x:line').attrs.strokeWidth).toBe(1);
    expect(specOf(plain, 'axis-x:tick:0').attrs.strokeWidth).toBe(1);

    // 轴线加粗不带上刻度线：两个字段各管各的
    const thick = build([{ type: 'axis', axis: 'x', line: { strokeWidth: 3 }, tick: { maxLabels: 10 } }]);
    expect(specOf(thick, 'axis-x:line').attrs.strokeWidth).toBe(3);
    expect(specOf(thick, 'axis-x:tick:0').attrs.strokeWidth).toBe(1);

    const ticks = build([{ type: 'axis', axis: 'x', tickLine: { strokeWidth: 2 }, tick: { maxLabels: 10 } }]);
    expect(specOf(ticks, 'axis-x:tick:0').attrs.strokeWidth).toBe(2);
    expect(specOf(ticks, 'axis-x:line').attrs.strokeWidth).toBe(1);
  });

  it('标签旋转是度数，交给节点矩阵；坐标本身不变', () => {
    const specs = build([{ type: 'axis', axis: 'x', label: { rotate: 45 }, tick: { maxLabels: 10 } }]);
    expect(textOf(specs, 'axis-x:label:1').rotate).toBe(45);
    expect(textOf(specs, 'axis-x:label:1').x).toBe(300);
  });

  it('标题位置由 size 决定：不给就按默认轴带厚度算，不做文本测量', () => {
    const specs = build([{ type: 'axis', axis: 'x', size: 40, title: { text: '月份' }, tick: { maxLabels: 10 } }]);
    const title = textOf(specs, 'axis-x:title');
    expect(title.text).toBe('月份');
    expect(title.y).toBe(200 + 40 - 12 / 2);
    expect(title.x).toBe(300);
  });

  it('同样的输入两次求值完全一致：没有隐藏测量', () => {
    const spec: GuideSpec = { type: 'axis', axis: 'x', tick: { maxLabels: 10 }, label: { fontSize: 14 } };
    const a = build([spec]);
    const b = build([spec]);
    expect(a).toEqual(b);
    // 标签文字长短不参与坐标：换一批更长的标签，位置一个都不动
    const long = buildGuides([spec], { coord: cartesian(PLOT), plot: PLOT, scales: { x: bandX(['一段很长的类别名', 'b', 'c']) }, dpr: 1 });
    expect(long.filter((s) => s.id.includes(':label:')).map((s) => (s.geometry as GuideTextGeometry).x)).toEqual(a.filter((s) => s.id.includes(':label:')).map((s) => (s.geometry as GuideTextGeometry).x));
  });

  it('不存在的通道不产出节点：没有 y 标度就没有 y 轴', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'y' }], { coord: cartesian(PLOT), plot: PLOT, scales: { x: bandX(['a']) }, dpr: 1 });
    expect(specs).toEqual([]);
  });
});

describe('guide / 网格与图例', () => {
  const build = (specs: readonly GuideSpec[]) => buildGuides(specs, { coord: cartesian({ x: 40, y: 20, width: 600, height: 200 }), plot: { x: 40, y: 20, width: 600, height: 200 }, scales: { x: bandX(['a', 'b']), y: linearY([0, 100]) }, dpr: 1 });

  it('y 网格线横跨 plot，落在 grid 层（在 marks 之下）', () => {
    const specs = build([{ type: 'grid', axis: 'y', tick: { count: 2, maxLabels: 10 } }]);
    expect(specs.length).toBeGreaterThan(0);
    for (const spec of specs) {
      expect(spec.layer).toBe('grid');
      const geometry = spec.geometry;
      if (geometry.kind !== 'line') throw new Error('grid 只产线');
      expect(geometry.x1).toBe(40);
      expect(geometry.x2).toBe(640);
    }
  });

  it('图例按给定格子摆：色块与文字都在格内，位置不含任何测量', () => {
    const specs = build([
      {
        type: 'legend',
        x: 10,
        y: 10,
        itemWidth: 96,
        itemHeight: 20,
        columns: 1,
        items: [
          { label: 'A', color: '#f00' },
          { label: 'B', color: '#0f0' },
        ],
      },
    ]);

    expect(specOf(specs, 'legend:item:0:swatch').geometry).toEqual({ kind: 'rect', x: 10, y: 15, width: 10, height: 10 });
    const label0 = textOf(specs, 'legend:item:0:label');
    expect(label0).toEqual({ kind: 'text', text: 'A', x: 26, y: 20 });
    expect(textOf(specs, 'legend:item:1:label').y).toBe(40);
  });

  it('多列时先竖排后换列：行数由条目数推出', () => {
    const specs = build([{ type: 'legend', x: 0, y: 0, itemWidth: 50, itemHeight: 10, columns: 2, items: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] }]);
    // 3 条 2 列 → 2 行：A(0,0) B(0,10) C(1,0)；文字竖直居中在格子里
    expect(textOf(specs, 'legend:item:0:label').x).toBe(0);
    expect(textOf(specs, 'legend:item:1:label').y).toBe(15);
    expect(textOf(specs, 'legend:item:2:label').x).toBe(50);
    expect(textOf(specs, 'legend:item:2:label').y).toBe(5);
  });

  it('重名的 guide 自动加序号，节点 id 不会撞', () => {
    const specs = build([
      { type: 'axis', axis: 'x', tick: { maxLabels: 10 } },
      { type: 'axis', axis: 'x', tick: { maxLabels: 10 } },
    ]);
    expect(specs.some((spec) => spec.id.startsWith('axis-x:line'))).toBe(true);
    expect(specs.some((spec) => spec.id.startsWith('axis-x#2:line'))).toBe(true);
  });
});

describe('guide / 插件集成', () => {
  interface Row {
    m: string;
    v: number;
  }

  const rows: Row[] = ['1月', '2月', '3月'].map((m, i) => ({ m, v: (i + 1) * 10 }));

  function mount(options: { guides?: readonly GuideSpec[] } = {}) {
    const app = new App({ width: 700, height: 300 });
    const chart = chartPlugin<Row>({
      data: rows,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      guides: options.guides,
    });
    app.use(chart);
    return { app, chart };
  }

  const layerOf = (app: App, name: string) => app.getLayer(name) as Layer;
  const childrenOf = (app: App, name: string) => layerOf(app, name).children as Node[];

  it('轴画在 guides / labels 两层：marks 层只放数据节点', () => {
    const { app } = mount({
      guides: [
        { type: 'grid', axis: 'y', tick: { count: 3, maxLabels: 10 } },
        { type: 'axis', axis: 'x', tick: { maxLabels: 10 } },
      ],
    });

    expect(childrenOf(app, CHART_LAYERS.marks).length).toBe(3); // 三根柱子
    expect(childrenOf(app, CHART_LAYERS.labels).length).toBe(3); // 三个类别标签
    expect(childrenOf(app, CHART_LAYERS.guides).length).toBeGreaterThan(0); // 轴线 + 刻度线
    expect(childrenOf(app, CHART_LAYERS.grid).length).toBeGreaterThan(0);
  });

  it('grid 层的 zIndex 比 marks 小：网格永远在柱子下面', () => {
    const { app } = mount({ guides: [{ type: 'grid', axis: 'y' }] });
    expect(layerOf(app, CHART_LAYERS.grid).layerIndex).toBeLessThan(layerOf(app, CHART_LAYERS.marks).layerIndex);
    expect(layerOf(app, CHART_LAYERS.marks).layerIndex).toBeLessThan(layerOf(app, CHART_LAYERS.labels).layerIndex);
    expect(layerOf(app, CHART_LAYERS.labels).layerIndex).toBeLessThan(layerOf(app, CHART_LAYERS.guides).layerIndex);
  });

  it('标签层与坐标轴层不接受指针：命中只会落到 marks', () => {
    const { app } = mount({
      guides: [
        { type: 'axis', axis: 'x' },
        { type: 'axis', axis: 'y' },
      ],
    });
    expect(layerOf(app, CHART_LAYERS.marks).pointerEvents).toBe(true);
    expect(layerOf(app, CHART_LAYERS.labels).pointerEvents).toBe(false);
    expect(layerOf(app, CHART_LAYERS.guides).pointerEvents).toBe(false);
  });

  it('重复 render 复用同一批节点：改选项不该整条轴重建', () => {
    const { chart } = mount({ guides: [{ type: 'axis', axis: 'x', tick: { maxLabels: 10 } }] });
    const before = chart.guideNodes;
    chart.render();
    const after = chart.guideNodes;
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [id, node] of after) expect(node).toBe(before.get(id));
  });

  it('换数据后刻度跟着标度走，节点身份不变', () => {
    const { chart } = mount({ guides: [{ type: 'axis', axis: 'y', tick: { count: 3, maxLabels: 10 } }] });
    const before = chart.guideNodes.get('axis-y:line');
    chart.setData([
      { m: '1月', v: 10 },
      { m: '2月', v: 500 },
    ]);
    chart.render();
    expect(chart.guideNodes.get('axis-y:line')).toBe(before);
    // 域变了，刻度标签文本应该跟着变
    const labels = [...chart.guideNodes.keys()].filter((id) => id.startsWith('axis-y:label:'));
    expect(labels.length).toBeGreaterThan(0);
  });

  it('撤掉 guides 后节点被销毁，层上不留残骸', () => {
    const { app, chart } = mount({
      guides: [
        { type: 'axis', axis: 'x' },
        { type: 'grid', axis: 'y' },
      ],
    });
    expect(childrenOf(app, CHART_LAYERS.guides).length).toBeGreaterThan(0);

    chart.setGuides([]);
    chart.render();
    expect([...chart.guideNodes.keys()]).toEqual([]);
    expect(childrenOf(app, CHART_LAYERS.guides).length).toBe(0);
    expect(childrenOf(app, CHART_LAYERS.labels).length).toBe(0);
  });

  it('标签数量上限由像素定，不由数据量定', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ m: `k${i}`, v: i }));
    const app = new App({ width: 700, height: 300 });
    const chart = chartPlugin<Row>({
      data: many,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', scale: () => linearScale({ domain: [0, 500], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      guides: [{ type: 'axis', axis: 'x' }],
    });
    app.use(chart);

    const labels = (app.getLayer(CHART_LAYERS.labels) as Layer).children.length;
    // 600px 轴、24px 最小间距 → 上限 25，500 根柱子也只画 25 个标签
    expect(labels).toBeLessThanOrEqual(25);
    expect(labels).toBeGreaterThan(0);
  });
});

describe('guide / 双轴：child 与 side', () => {
  const ctx = (extra: Partial<GuideContext> = {}): GuideContext => ({
    coord: cartesian(PLOT),
    plot: PLOT,
    scales: { y: linearY([0, 100]), x: linearScale({ domain: [0, 100], range: [0, PLOT.width] }) },
    ...extra,
  });

  const lineOf = (specs: ReturnType<typeof buildGuides>, id: string) => specOf(specs, id).geometry as GuideLineGeometry;

  it('y 轴 side=right：轴线贴 plot 右边，刻度朝外，标签左对齐', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'y', side: 'right', size: 40, tick: { values: [0, 50, 100] }, title: { text: '量', fontSize: 12 } }], ctx());

    // 轴线、刻度线、标签全朝外：一个 dir 同时管这三样，镜像不会只镜一半
    expect(lineOf(specs, 'axis-y-right:line')).toEqual({ kind: 'line', x1: 600, y1: 0, x2: 600, y2: 200 });
    expect(lineOf(specs, 'axis-y-right:tick:0')).toEqual({ kind: 'line', x1: 600, y1: 200, x2: 604, y2: 200 });
    const label = textOf(specs, 'axis-y-right:label:0');
    expect([label.x, label.y]).toEqual([610, 200]);
    // 右轴的标签必须左对齐：否则文字会从轴上往左长、盖住图
    expect(specOf(specs, 'axis-y-right:label:0').attrs.textAnchor).toBe('start');
    // 标题在轴带外缘，仍然顺时针读：阅读方向不该因为换到右侧就翻过来
    expect([textOf(specs, 'axis-y-right:title').x, textOf(specs, 'axis-y-right:title').rotate]).toEqual([634, -90]);
  });

  it('x 轴 side=top：轴线贴 plot 上边，刻度朝上，标签压在锚点上方', () => {
    const specs = buildGuides([{ type: 'axis', axis: 'x', side: 'top', size: 32, tick: { values: [0, 100] }, title: { text: '月份', fontSize: 12 } }], ctx());

    expect(lineOf(specs, 'axis-x-top:line')).toEqual({ kind: 'line', x1: 0, y1: 0, x2: 600, y2: 0 });
    expect(lineOf(specs, 'axis-x-top:tick:0')).toEqual({ kind: 'line', x1: 0, y1: 0, x2: 0, y2: -4 });
    const label = textOf(specs, 'axis-x-top:label:0');
    expect([label.x, label.y]).toEqual([0, -10]);
    // 上边的字不能沿 hanging（那会往下挂、盖住轴线），要用 alphabetic（'auto'）
    expect(specOf(specs, 'axis-x-top:label:0').attrs.dominantBaseline).toBe('auto');
    expect(textOf(specs, 'axis-x-top:title').y).toBe(-26);
  });

  it('child 决定读哪一套标度：同一个值在两条轴上落到不同位置', () => {
    const rate = { y: linearScale({ domain: [0, 10], range: [PLOT.height, 0] }) };
    const specs = buildGuides(
      [
        { type: 'axis', axis: 'y', tick: { values: [0, 5, 10] } },
        { type: 'axis', axis: 'y', side: 'right', child: 'rate', tick: { values: [0, 5, 10] } },
      ],
      ctx({ scalesFor: (id) => (id === 'rate' ? rate : undefined) }),
    );

    // 图级 y 的域是 [0, 100]：5 只走到 5%
    expect(textOf(specs, 'axis-y:label:1').y).toBeCloseTo(190, 10);
    // rate 子层的 y 域是 [0, 10]：同一个 5 走到中间
    expect(textOf(specs, 'axis-y-right:label:1').y).toBeCloseTo(100, 10);
    // 文字一模一样、位置不同 —— 差别只来自标度，不来自格式化
    expect([textOf(specs, 'axis-y:label:1').text, textOf(specs, 'axis-y-right:label:1').text]).toEqual(['5', '5']);
  });

  it('child 指向不存在的子层：一个节点都不画，也不退回图级标度', () => {
    expect(buildGuides([{ type: 'axis', axis: 'y', child: 'nope' }], ctx())).toEqual([]);
    expect(buildGuides([{ type: 'grid', axis: 'y', child: 'nope' }], ctx())).toEqual([]);
    // 没写 child 的照旧读图级
    expect(buildGuides([{ type: 'axis', axis: 'y' }], ctx()).length).toBeGreaterThan(0);
  });

  it('网格也能指向子层：横线的位置跟着那份标度走', () => {
    const rate = { y: linearScale({ domain: [0, 10], range: [PLOT.height, 0] }) };
    const specs = buildGuides([{ type: 'grid', axis: 'y', child: 'rate', tick: { values: [5] } }], ctx({ scalesFor: () => rate }));
    expect(lineOf(specs, 'grid:line:0')).toEqual({ kind: 'line', x1: 0, y1: 100, x2: 600, y2: 100 });
  });
});

describe('guide / 双轴集成', () => {
  interface Row {
    m: string;
    v: number;
  }

  const rows: Row[] = ['1月', '2月', '3月'].map((m, i) => ({ m, v: (i + 1) * 10 }));

  function mount() {
    const app = new App({ width: 700, height: 300 });
    const chart = chartPlugin<Row>({
      data: rows,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        // 两个子层用两个给定域：同一批数值在左右两侧落在不同高度
        y: { field: 'v', scale: linearScale({ domain: [0, 30], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'line', id: 'rate', channels: { y: { field: 'v', scale: linearScale({ domain: [0, 40], range: [PLOT.height, 0] }) } } },
      ],
      guides: [
        { type: 'axis', axis: 'y', side: 'left', tick: { interval: 10 } },
        { type: 'axis', axis: 'y', side: 'right', child: 'rate', tick: { interval: 10 } },
      ],
    });
    app.use(chart);
    return { app, chart };
  }

  const countOf = (chart: ReturnType<typeof mount>['chart'], prefix: string) => [...chart.guideNodes.keys()].filter((id) => id.startsWith(prefix)).length;

  it('两条 y 轴各读各的子层：左轴 4 个刻度、右轴 5 个', () => {
    const { chart } = mount();
    // 左轴域 [0, 30] → 0/10/20/30；右轴域 [0, 40] → 多一个 40
    expect(countOf(chart, 'axis-y-left:label:')).toBe(4);
    expect(countOf(chart, 'axis-y-right:label:')).toBe(5);
    expect(chart.guideChildMisses).toEqual([]);
  });

  it('子层被摘掉后那条轴消失，并把 id 报出来（不拿左轴的数值顶替）', () => {
    const { chart } = mount();
    chart.removeMark('rate');
    chart.render();

    const ids = [...chart.guideNodes.keys()];
    expect(ids.some((id) => id.startsWith('axis-y-right'))).toBe(false);
    expect(ids.some((id) => id.startsWith('axis-y-left'))).toBe(true);
    expect(chart.guideChildMisses).toEqual(['rate']);
  });

  it('x 轴不属于任何子层：写不写 child 都读同一份标度', () => {
    const app = new App({ width: 700, height: 300 });
    const chart = chartPlugin<Row>({
      data: rows,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', scale: linearScale({ domain: [0, 30], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'line', id: 'rate', channels: { y: { field: 'v', scale: linearScale({ domain: [0, 40], range: [PLOT.height, 0] }) } } },
      ],
      guides: [
        { type: 'axis', axis: 'x' },
        { type: 'axis', axis: 'x', side: 'top', child: 'rate' },
      ],
    });
    app.use(chart);

    // 子层没声明 x，所以两份标度是同一个实例：上下两条轴的刻度必然对齐
    expect(chart.scalesOf('bar').x).toBe(chart.scalesOf('rate').x);
    expect(countOf(chart, 'axis-x-top:label:')).toBe(countOf(chart, 'axis-x:label:'));
    expect(chart.guideChildMisses).toEqual([]);
  });
});
