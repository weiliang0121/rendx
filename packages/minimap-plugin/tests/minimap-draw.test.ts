import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { minimapPlugin } from '../src/main';

/**
 * 记录型 2d 上下文：fillRect / strokeRect 在**调用那一刻**取快照。
 * 只断言「最后留下的 fillStyle 是什么」会漏掉多节点的情况——颜色是逐个节点写上去的。
 */
interface Recorded {
  style: string;
  alpha: number;
  width: number;
  rect: [number, number, number, number];
}

const makeCtx = () => {
  const fills: Recorded[] = [];
  const strokes: Recorded[] = [];
  const scales: [number, number][] = [];

  const ctx = {
    save() {},
    restore() {},
    scale(a: number, b: number) {
      scales.push([a, b]);
    },
    translate() {},
    rotate() {},
    transform() {},
    setTransform() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    arc() {},
    fill() {},
    stroke() {},
    clip() {},
    fillText() {},
    strokeText() {},
    measureText() {
      return { width: 0 };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    drawImage() {},
    setLineDash() {},
    getLineDash() {
      return [];
    },
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ style: ctx.fillStyle, alpha: ctx.globalAlpha, width: ctx.lineWidth, rect: [x, y, w, h] });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      strokes.push({ style: ctx.strokeStyle, alpha: ctx.globalAlpha, width: ctx.lineWidth, rect: [x, y, w, h] });
    },
    canvas: document.createElement('canvas'),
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
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fills,
    strokes,
    scales,
    reset() {
      fills.length = 0;
      strokes.length = 0;
      scales.length = 0;
    },
  };
};

Object.assign(globalThis, { Path2D: class Path2DStub {} });

const origGetContext = HTMLCanvasElement.prototype.getContext;

let rec: ReturnType<typeof makeCtx>;

/** 小地图的包裹元素是容器里唯一带 zIndex 99998 的 div（install 里写死的） */
const wrapperOf = (el: HTMLElement): HTMLElement | undefined => [...el.querySelectorAll('div')].find((d) => d.style.zIndex === '99998');

const mountApp = (width?: number, height?: number) => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const app = new App(width === undefined ? {} : { width, height });
  app.mount(el);
  return { app, el };
};

beforeEach(() => {
  rec = makeCtx();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => rec.ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = origGetContext;
  document.body.innerHTML = '';
});

describe('minimap 的绘制内容', () => {
  it('隐藏节点不留下缩略矩形，也不再扩大场景范围', ({ onTestFinished }) => {
    const { app } = mountApp(800, 600);
    onTestFinished(() => app.dispose());
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(2000, 0, 100, 100);
    app.scene.add(node);
    app.render();
    const plugin = minimapPlugin();
    app.use(plugin);
    node.setVisible(false);
    rec.reset();
    plugin.draw();
    expect(rec.fills).toHaveLength(0);
    expect(rec.strokes[0].rect[2]).toBeCloseTo(136);
  });

  it('节点按世界包围盒等比缩放到小地图，颜色与半透明取自节点', () => {
    const { app, el } = mountApp(800, 600);
    const node = Node.create('rect', { fill: '#123456' });
    node.shape.from(100, 100, 200, 100);
    app.scene.add(node);
    app.render();

    const plugin = minimapPlugin();
    app.use(plugin);

    rec.reset();
    plugin.draw();

    // 场景范围被扩到包含画布原点：0,0 → 800,600；小地图 150×110、内边距 4
    // scale = min(142/800, 102/600) = 0.17
    expect(rec.fills).toHaveLength(1);
    const [fill] = rec.fills;
    expect(fill.style).toBe('#123456');
    expect(fill.alpha).toBe(0.6);
    expect(fill.rect[0]).toBeCloseTo(24, 3);
    expect(fill.rect[1]).toBeCloseTo(21, 3);
    expect(fill.rect[2]).toBeCloseTo(34, 3);
    expect(fill.rect[3]).toBeCloseTo(17, 3);

    expect(rec.strokes).toHaveLength(1);
    const [stroke] = rec.strokes;
    expect(stroke.style).toBe('rgba(24,144,255,0.8)');
    expect(stroke.width).toBe(1.5);
    expect(stroke.rect[0]).toBeCloseTo(7, 3);
    expect(stroke.rect[1]).toBeCloseTo(4, 3);
    expect(stroke.rect[2]).toBeCloseTo(136, 3);
    expect(stroke.rect[3]).toBeCloseTo(102, 3);

    expect(el).toBeTruthy();
  });

  it('节点没有 fill 时用 nodeFill，多个节点逐个上色而不是只留最后一笔', () => {
    const { app } = mountApp(800, 600);
    const bare = Node.create('rect');
    bare.shape.from(0, 0, 100, 100);
    const red = Node.create('rect', { fill: 'red' });
    red.shape.from(400, 300, 100, 100);
    app.scene.add(bare);
    app.scene.add(red);
    app.render();

    const plugin = minimapPlugin({ nodeFill: '#999999' });
    app.use(plugin);
    rec.reset();
    plugin.draw();

    expect(rec.fills.map((f) => f.style)).toEqual(['#999999', 'red']);
  });

  it('多个节点按包围盒并集定场景范围：小的那个不把范围缩回去', () => {
    const { app } = mountApp(800, 600);
    const big = Node.create('rect', { fill: 'red' });
    big.shape.from(100, 100, 200, 100);
    const small = Node.create('rect', { fill: 'blue' });
    small.shape.from(150, 120, 10, 10);
    app.scene.add(big);
    app.scene.add(small);
    app.render();

    const plugin = minimapPlugin();
    app.use(plugin);
    rec.reset();
    plugin.draw();

    // 两个矩形都画了，视口框仍按整张画布（800×600），不是最后一个节点的范围
    expect(rec.fills).toHaveLength(2);
    const [stroke] = rec.strokes;
    expect(stroke.rect[2]).toBeCloseTo(136, 3);
    expect(stroke.rect[3]).toBeCloseTo(102, 3);
  });

  it('场景里没有节点时仍画出视口框，但不画任何节点矩形', () => {
    const { app } = mountApp(800, 600);
    const plugin = minimapPlugin();
    app.use(plugin);

    rec.reset();
    plugin.draw();

    expect(rec.fills).toHaveLength(0);
    expect(rec.strokes).toHaveLength(1);
  });

  it('拿不到世界包围盒的节点被跳过，不留下空白矩形', () => {
    const { app } = mountApp(800, 600);
    // 文本节点没有字体尺子时包围盒为空：getWorldBBox() 返回 null
    const text = Node.create('text', { fill: '#000', fontSize: 12 });
    text.shape.from('hi', 10, 10);
    app.scene.add(text);
    app.render();

    const plugin = minimapPlugin();
    app.use(plugin);
    rec.reset();
    plugin.draw();

    expect(rec.fills).toHaveLength(0);
  });

  it('App 没给宽高时用 App 自己的默认 800×600（由 Renderer 的 DEFAULT_CONFIG 填进 cfg）', () => {
    const { app } = mountApp();
    // 小地图不再自带 `?? 800` 兜底：宽高是 AppConfig 的必填字段，App 构造时就填满了
    expect(app.cfg.width).toBe(800);
    const plugin = minimapPlugin();
    app.use(plugin);
    rec.reset();
    plugin.draw();

    const [stroke] = rec.strokes;
    expect(stroke.rect[0]).toBeCloseTo(7, 3);
    expect(stroke.rect[2]).toBeCloseTo(136, 3);
    expect(stroke.rect[3]).toBeCloseTo(102, 3);
  });

  it('画布尺寸为 0 时不会除零：场景宽度退到 1，仍画得出视口框', () => {
    const { app } = mountApp(0, 0);
    const plugin = minimapPlugin();
    app.use(plugin);
    rec.reset();
    expect(() => plugin.draw()).not.toThrow();
    expect(rec.strokes).toHaveLength(1);
    expect(Number.isFinite(rec.strokes[0].rect[2])).toBe(true);
  });

  it('事件层不参与小地图：节点只来自渲染层', () => {
    const { app } = mountApp(400, 300);
    const node = Node.create('rect', { fill: 'blue' });
    node.shape.from(10, 10, 20, 20);
    app.scene.add(node);
    app.render();

    const plugin = minimapPlugin();
    app.use(plugin);
    rec.reset();
    plugin.draw();

    expect(rec.fills).toHaveLength(1);
  });
});

describe('minimap 的位置与尺寸', () => {
  it('devicePixelRatio 缺失时退回 1，位图按逻辑尺寸建', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { value: 0, configurable: true });
    try {
      const { app, el } = mountApp(400, 300);
      app.use(minimapPlugin());

      const canvas = wrapperOf(el)!.querySelector('canvas')!;
      expect(canvas.width).toBe(150);
      expect(canvas.height).toBe(110);
    } finally {
      if (original) Object.defineProperty(window, 'devicePixelRatio', original);
    }
  });
  const cases: ['top-left' | 'top-right' | 'bottom-left' | 'bottom-right', Record<string, string>][] = [
    ['top-left', { top: '10px', left: '10px' }],
    ['top-right', { top: '10px', right: '10px' }],
    ['bottom-left', { bottom: '10px', left: '10px' }],
    ['bottom-right', { bottom: '10px', right: '10px' }],
  ];

  for (const [position, expected] of cases) {
    it(`position: '${position}' 只写对应的两个方向`, () => {
      const { app, el } = mountApp(400, 300);
      app.use(minimapPlugin({ position }));

      const wrapper = wrapperOf(el);
      expect(wrapper).toBeDefined();
      expect(wrapper!.style.top).toBe(expected.top ?? '');
      expect(wrapper!.style.right).toBe(expected.right ?? '');
      expect(wrapper!.style.bottom).toBe(expected.bottom ?? '');
      expect(wrapper!.style.left).toBe(expected.left ?? '');
      expect(wrapper!.style.width).toBe('150px');
      expect(wrapper!.style.height).toBe('110px');
    });
  }

  it('update 改宽高会重建位图并按新的宽度重画', () => {
    const { app, el } = mountApp(400, 300);
    const plugin = minimapPlugin();
    app.use(plugin);

    rec.reset();
    plugin.update({ width: 200, height: 120 });

    const wrapper = wrapperOf(el)!;
    expect(wrapper.style.width).toBe('200px');
    expect(wrapper.style.height).toBe('120px');

    const canvas = wrapper.querySelector('canvas')!;
    expect(canvas.width).toBe(200);
    expect(canvas.height).toBe(120);
    expect(canvas.style.width).toBe('200px');
    expect(canvas.style.height).toBe('120px');
    // 换尺寸后重新 scale，否则新位图上会按旧比例画
    expect(rec.scales.at(-1)).toEqual([1, 1]);
  });

  it('update 改背景与边框只动样式，不碰尺寸', () => {
    const { app, el } = mountApp(400, 300);
    const plugin = minimapPlugin();
    app.use(plugin);

    plugin.update({ background: '#eee', borderColor: '#f00' });

    const wrapper = wrapperOf(el)!;
    expect(wrapper.style.background).toBe('#eee');
    expect(wrapper.style.border).toBe('1px solid #f00');
    expect(wrapper.style.width).toBe('150px');
  });

  it('update 改位置会先清掉上一次的方向', () => {
    const { app, el } = mountApp(400, 300);
    const plugin = minimapPlugin();
    app.use(plugin);

    const wrapper = wrapperOf(el)!;
    expect(wrapper.style.bottom).toBe('10px');

    plugin.update({ position: 'top-left', margin: 6 });
    expect(wrapper.style.bottom).toBe('');
    expect(wrapper.style.right).toBe('');
    expect(wrapper.style.top).toBe('6px');
    expect(wrapper.style.left).toBe('6px');

    plugin.update({ position: 'top-right' });
    expect(wrapper.style.left).toBe('');
    expect(wrapper.style.top).toBe('6px');
    expect(wrapper.style.right).toBe('6px');

    plugin.update({ position: 'bottom-left' });
    expect(wrapper.style.top).toBe('');
    expect(wrapper.style.bottom).toBe('6px');
    expect(wrapper.style.left).toBe('6px');
  });
});

describe('minimap 的生命周期', () => {
  it('App 未挂载就 use() 时给出可读的报错', () => {
    const app = new App({ width: 400, height: 300 });
    expect(() => app.use(minimapPlugin())).toThrow(/must be mounted/);
  });

  it('拿不到 2d 上下文时抛错，且不留下半截 DOM', () => {
    const { app, el } = mountApp(400, 300);
    // 只针对小地图那张 canvas：它在 getContext 时已经挂进 zIndex 99998 的包裹里
    HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
      return this.parentElement?.style.zIndex === '99998' ? null : rec.ctx;
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    expect(() => app.use(minimapPlugin())).toThrow(/Could not get 2d context/);
    expect(wrapperOf(el)).toBeUndefined();
  });

  it('未安装时 draw() 什么也不做', () => {
    const plugin = minimapPlugin();
    rec.reset();
    expect(() => plugin.draw()).not.toThrow();
    expect(rec.fills).toHaveLength(0);
    expect(rec.strokes).toHaveLength(0);
  });

  it('未安装时 update() 也不抛（配置先存着，装上后才生效）', () => {
    const plugin = minimapPlugin();
    rec.reset();
    expect(() => plugin.update({ width: 200, position: 'top-left' })).not.toThrow();
    expect(rec.fills).toHaveLength(0);
    expect(rec.strokes).toHaveLength(0);
  });

  it('dispose 之后移除 DOM、再 draw 不画，重复 dispose 不抛', () => {
    const { app, el } = mountApp(400, 300);
    const plugin = minimapPlugin();
    app.use(plugin);
    expect(wrapperOf(el)).toBeDefined();

    plugin.dispose();
    expect(wrapperOf(el)).toBeUndefined();

    rec.reset();
    plugin.draw();
    expect(rec.strokes).toHaveLength(0);

    expect(() => plugin.dispose()).not.toThrow();
  });

  it('app.clear() 之后缩略图跟着空掉：不留下清空前那些节点矩形', () => {
    const { app } = mountApp(800, 600);
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(100, 100, 200, 100);
    app.scene.add(node);
    app.render();

    const plugin = minimapPlugin();
    app.use(plugin);
    rec.reset();
    plugin.draw();
    expect(rec.fills).toHaveLength(1);

    // 小地图画在自己的 canvas 上：层被清空不会把那些像素抹掉，得自己重画
    rec.reset();
    app.clear();

    expect(rec.fills).toHaveLength(0);
    expect(rec.strokes).toHaveLength(1);
  });
});
