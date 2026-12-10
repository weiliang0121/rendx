import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, linearScale, CHART_LAYERS } from '../src/main';

import type { Layer, Node, RectShape } from '@weiliang0121/rendx-engine';

// ── happy-dom 没有 Canvas2D，Layer 构造时会建 renderer，所以要给个假 ctx ──
const mockCtx = {
  save: vi.fn(),
  restore: vi.fn(),
  scale: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  transform: vi.fn(),
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  closePath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  rect: vi.fn(),
  fillRect: vi.fn(),
  strokeRect: vi.fn(),
  arc: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  clip: vi.fn(),
  fillText: vi.fn(),
  strokeText: vi.fn(),
  measureText: vi.fn(() => ({ width: 0 })),
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  drawImage: vi.fn(),
  canvas: null as unknown as HTMLCanvasElement,
  globalAlpha: 1,
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  miterLimit: 10,
  lineDashOffset: 0,
  font: '',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  globalCompositeOperation: 'source-over',
  shadowColor: '',
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  setLineDash: vi.fn(),
  getLineDash: vi.fn(() => []),
};

beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx) as any;
});

const ROWS = [
  { month: '一月', value: 40 },
  { month: '二月', value: 80 },
  { month: '三月', value: 20 },
];

const PLOT = { x: 20, y: 10, width: 300, height: 100 };

function setup() {
  const app = new App({ width: 400, height: 200 });
  const chart = chartPlugin({
    data: ROWS,
    key: (datum) => datum.month,
    encoding: { x: 'month', y: 'value' },
    scales: {
      x: bandScale({ domain: ROWS.map((row) => row.month), range: [0, PLOT.width] }),
      y: linearScale({ domain: [0, 100], range: [PLOT.height, 0] }),
    },
    coord: cartesian(PLOT),
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

function rectAt(layer: Layer, index: number) {
  const node = layer.getQueue()[index] as Node;
  return node.shape as RectShape;
}

describe('chart-plugin / P0 骨架', () => {
  it('注册 grid / marks / labels / guides 四层，且与 scene 矩阵解耦', () => {
    const { app } = setup();

    // default 层占着 0，所以 chart 的四个声明从 1 起；相对顺序才是语义
    expect(app.getLayer(CHART_LAYERS.grid)?.layerIndex).toBe(1);
    expect(app.getLayer(CHART_LAYERS.marks)?.layerIndex).toBe(2);
    expect(app.getLayer(CHART_LAYERS.labels)?.layerIndex).toBe(3);
    expect(app.getLayer(CHART_LAYERS.guides)?.layerIndex).toBe(4);

    // 缩放走 scale.domain，不走场景矩阵：四层都不吃 scene 变换
    expect(app.getLayer(CHART_LAYERS.grid)?.independentTransform).toBe(true);
    expect(app.getLayer(CHART_LAYERS.marks)?.independentTransform).toBe(true);
    expect(app.getLayer(CHART_LAYERS.labels)?.independentTransform).toBe(true);
    expect(app.getLayer(CHART_LAYERS.guides)?.independentTransform).toBe(true);

    // 只有 marks 接受指针，标签与坐标轴不参与命中
    expect(app.getLayer(CHART_LAYERS.marks)?.pointerEvents).toBe(true);
    expect(app.getLayer(CHART_LAYERS.labels)?.pointerEvents).toBe(false);
    expect(app.getLayer(CHART_LAYERS.guides)?.pointerEvents).toBe(false);

    // 文本层关掉逐节点视口裁剪：TextShape 默认不测量，没有包围盒可裁
    expect(app.getLayer(CHART_LAYERS.labels)?.culling).toBe(false);
  });

  it('三行数据 → 三个 rect，几何由 scale + coord 推出', () => {
    const { layer } = setup();
    expect(layer.getQueue().length).toBe(3);

    // 类别标度：[0,300] 三等分，无内边距时带宽 100、第一类中心 50
    const first = rectAt(layer, 0);
    expect(first.x).toBe(PLOT.x);
    expect(first.width).toBe(100);

    // value=40，y 标度 [0,100]→[100,0]：顶部落在 plot 内 60px，柱高 40
    expect(first.y).toBeCloseTo(PLOT.y + 60, 10);
    expect(first.height).toBeCloseTo(40, 10);

    // value=80 的柱子更高、顶部更靠上（浮点末位容差，d3 的插值写法同样如此）
    const second = rectAt(layer, 1);
    expect(second.height).toBeCloseTo(80, 10);
    expect(second.y).toBeCloseTo(PLOT.y + 20, 10);
  });

  it('命中走 scene.pick，命中区就是柱子的包围盒', () => {
    const { app, chart } = setup();
    const hit = app.scene.pick([70, 90]);
    expect(hit).toBe(chart.nodes.get('一月'));

    // 柱子之外（plot 左侧留白）不命中
    expect(app.scene.pick([PLOT.x - 5, 90])).toBeUndefined();
  });

  it('数据变化时按 key 复用节点，不重建', () => {
    const { chart } = setup();
    const before = chart.nodes.get('一月');

    chart
      .setData([
        { month: '一月', value: 10 },
        { month: '二月', value: 80 },
        { month: '三月', value: 20 },
      ])
      .render();

    const after = chart.nodes.get('一月');
    expect(after).toBe(before);
    expect((after?.shape as RectShape).height).toBe(10);
  });

  it('数据变少时节点与 key 一起清掉', () => {
    const { layer, chart } = setup();
    chart.setData(ROWS.slice(0, 2)).render();

    expect(layer.getQueue().length).toBe(2);
    expect(chart.nodes.size).toBe(2);
    expect(chart.nodes.has('三月')).toBe(false);
  });

  it('缩放只换 scale.domain，场景矩阵保持单位阵', () => {
    const { chart, layer } = setup();
    const matrixBefore = [...layer.worldMatrix];

    chart
      .setScales({
        x: bandScale({ domain: ROWS.map((row) => row.month), range: [0, PLOT.width] }),
        y: linearScale({ domain: [0, 200], range: [PLOT.height, 0] }),
      })
      .render();

    expect([...layer.worldMatrix]).toEqual(matrixBefore);
    // 同样 value=40，量程翻倍后柱高减半，节点本身没有平移
    expect(rectAt(layer, 0).height).toBe(20);
  });

  it('不参与快照：插件态与插件图层都不进 app.toJSON()', () => {
    const { app } = setup();
    const json = app.toJSON();

    // 没有实现 serialize → 没有插件状态
    expect(json.plugins).toBeUndefined();
    // 插件声明过的层（`Plugin.layers`）被跳过：层里的节点是数据的投影，不入快照
    expect(json.layers.some((layer) => layer.name === CHART_LAYERS.marks)).toBe(false);
  });
});
