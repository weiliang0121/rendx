import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { gridPlugin } from '../src/main';

const makeCtx = () => {
  const arcs: [number, number, number][] = [];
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
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    arc(x: number, y: number, r: number) {
      arcs.push([x, y, r]);
    },
    fill: vi.fn(),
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
    arcs,
    scales,
    clearRect: ctx.clearRect,
    beginPath: ctx.beginPath,
    fill: ctx.fill,
    get fillStyle() {
      return ctx.fillStyle;
    },
    reset() {
      arcs.length = 0;
      scales.length = 0;
      vi.clearAllMocks();
    },
  };
};

const origGetContext = HTMLCanvasElement.prototype.getContext;

let rec: ReturnType<typeof makeCtx>;

/** 网格 canvas 恒定插在容器第一个子元素上（不管 zIndex 被 update 改成多少） */
const gridCanvasOf = (el: HTMLElement): HTMLCanvasElement | undefined => el.querySelector('div')?.firstElementChild as HTMLCanvasElement | undefined;

const mountApp = (width: number, height: number) => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const app = new App({ width, height });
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

describe('点阵网格的绘制', () => {
  it.each([0, -1, NaN, Infinity, -Infinity])('拒绝间距 %s，更新失败保留原画布与配置', (spacing) => {
    expect(() => gridPlugin({ spacing })).toThrow(/spacing/);
    const { app, el } = mountApp(60, 60);
    const plugin = gridPlugin();
    app.use(plugin);
    rec.reset();
    rec.ctx.arc = () => {
      throw new Error('invalid update attempted to draw');
    };
    expect(() => plugin.update({ spacing, color: 'red', zIndex: 3 })).toThrow(/spacing/);
    expect(rec.clearRect).not.toHaveBeenCalled();
    expect(gridCanvasOf(el)!.style.zIndex).toBe('-1');
    rec.ctx.arc = (x, y, r) => rec.arcs.push([x, y, r]);
    plugin.draw();
    expect(rec.arcs).toHaveLength(4);
    expect(rec.fillStyle).toBe('#d0d0d0');
    app.dispose();
  });

  it('极小的合法间距按预算抽样，缩小画布后恢复原间距', () => {
    const { app } = mountApp(600, 400);
    const plugin = gridPlugin({ spacing: Number.MIN_VALUE });
    let count = 0;
    rec.ctx.arc = () => {
      if (++count > 65536) throw new Error('grid exceeded its drawing budget');
    };
    app.use(plugin);
    expect(count).toBeGreaterThan(0);
    count = 0;
    plugin.update({ spacing: 1 });
    expect(count).toBeGreaterThan(0);
    count = 0;
    plugin.resize(20, 20);
    expect(count).toBe(19 * 19);
    app.dispose();
  });

  it('按 spacing 铺满画布：100×100 上是 4×4 个点，坐标从 spacing 起', () => {
    const { app } = mountApp(100, 100);
    const plugin = gridPlugin();
    app.use(plugin);

    rec.reset();
    plugin.draw();

    expect(rec.arcs).toHaveLength(16);
    expect(rec.arcs[0]).toEqual([20, 20, 1]);
    expect(rec.arcs.at(-1)).toEqual([80, 80, 1]);
    // 每个点各自 beginPath + fill，不能合成一条路径
    expect(rec.beginPath).toHaveBeenCalledTimes(16);
    expect(rec.fill).toHaveBeenCalledTimes(16);
    expect(rec.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
  });

  it('spacing / dotRadius / color 都落到画布上', () => {
    const { app } = mountApp(65, 65);
    const plugin = gridPlugin({ spacing: 30, dotRadius: 2.5, color: '#ccc' });
    app.use(plugin);

    rec.reset();
    plugin.draw();

    expect(rec.arcs).toEqual([
      [30, 30, 2.5],
      [30, 60, 2.5],
      [60, 30, 2.5],
      [60, 60, 2.5],
    ]);
    expect(rec.fillStyle).toBe('#ccc');
  });

  it('间距大于画布时一个点都不画，也不报错', () => {
    const { app } = mountApp(50, 50);
    const plugin = gridPlugin({ spacing: 100 });
    app.use(plugin);

    rec.reset();
    plugin.draw();

    expect(rec.arcs).toHaveLength(0);
    expect(rec.clearRect).toHaveBeenCalledWith(0, 0, 50, 50);
  });
});

describe('网格 canvas 的尺寸与层级', () => {
  it('位图按 devicePixelRatio 放大，dpr 为 0 时退回 1', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    try {
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
      const first = mountApp(100, 100);
      first.app.use(gridPlugin());
      const hd = gridCanvasOf(first.el)!;
      expect(hd.width).toBe(200);
      expect(hd.height).toBe(200);
      expect(rec.scales[0]).toEqual([2, 2]);
      document.body.innerHTML = '';

      // 没有 dpr 的环境（或 dpr 被写成 0）：按 1 建图，否则位图尺寸会是 0
      Object.defineProperty(window, 'devicePixelRatio', { value: 0, configurable: true });
      const second = mountApp(100, 100);
      second.app.use(gridPlugin());
      const plain = gridCanvasOf(second.el)!;
      expect(plain.width).toBe(100);
      expect(plain.height).toBe(100);

      // App.resize 会先把 cfg 改掉再通知插件：点阵按新尺寸铺，不是按旧尺寸
      rec.reset();
      second.app.resize(120, 90);
      expect(plain.width).toBe(120);
      expect(plain.height).toBe(90);
      expect(rec.arcs).toHaveLength(5 * 4);
      expect(rec.arcs.at(-1)).toEqual([100, 80, 1]);
    } finally {
      if (original) Object.defineProperty(window, 'devicePixelRatio', original);
    }
  });
  it('canvas 铺在容器里、默认 zIndex -1、不吃指针事件', () => {
    const { app, el } = mountApp(400, 300);
    app.use(gridPlugin());

    const canvas = gridCanvasOf(el)!;
    expect(canvas).toBeDefined();
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(300);
    expect(canvas.style.position).toBe('absolute');
    expect(canvas.style.pointerEvents).toBe('none');
    // 插在第一个子元素：所有渲染层在它上面
    expect(el.querySelector('div')!.firstElementChild).toBe(canvas);
  });

  it('resize 重建位图并按新尺寸重画', () => {
    const { app, el } = mountApp(100, 100);
    const plugin = gridPlugin();
    app.use(plugin);

    rec.reset();
    plugin.resize(200, 200);

    const canvas = gridCanvasOf(el)!;
    expect(canvas.width).toBe(200);
    expect(canvas.height).toBe(200);
    expect(canvas.style.width).toBe('200px');
    expect(canvas.style.height).toBe('200px');
    // 200/20 → 9×9 个点
    expect(rec.arcs).toHaveLength(81);
    expect(rec.arcs.at(-1)).toEqual([180, 180, 1]);
    expect(rec.scales.at(-1)).toEqual([1, 1]);
  });

  it('update 改 zIndex 会写到 canvas 上，其余选项下一帧生效', () => {
    const { app, el } = mountApp(100, 60);
    const plugin = gridPlugin();
    app.use(plugin);

    rec.reset();
    plugin.update({ zIndex: 5, spacing: 50 });

    expect(gridCanvasOf(el)!.style.zIndex).toBe('5');
    expect(rec.arcs.map((a) => a[0])).toEqual([50]);
    expect(rec.arcs.map((a) => a[1])).toEqual([50]);
  });
});

describe('网格插件的生命周期', () => {
  it('App 未挂载就 use() 时给出可读的报错', () => {
    const app = new App({ width: 400, height: 300 });
    expect(() => app.use(gridPlugin())).toThrow(/must be mounted/);
  });

  it('拿不到 2d 上下文时抛错', () => {
    const { app } = mountApp(400, 300);
    const childCount = app.container!.childElementCount;
    // 网格 canvas 在 getContext 之前就把 zIndex 写好了，按它区分
    HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
      return this.style.zIndex === '-1' ? null : rec.ctx;
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    expect(() => app.use(gridPlugin())).toThrow(/Could not get 2d context/);
    expect(app.container!.childElementCount).toBe(childCount);
  });

  it('未安装时 draw() / resize() 什么也不做', () => {
    const plugin = gridPlugin();
    rec.reset();
    expect(() => plugin.draw()).not.toThrow();
    expect(() => plugin.resize(400, 300)).not.toThrow();
    expect(rec.arcs).toHaveLength(0);
    expect(rec.clearRect).not.toHaveBeenCalled();
  });

  it('dispose 移除 canvas 且之后 draw 不再画，重复 dispose 不抛', () => {
    const { app, el } = mountApp(100, 100);
    const plugin = gridPlugin();
    app.use(plugin);

    const canvas = gridCanvasOf(el)!;
    expect(canvas.isConnected).toBe(true);

    plugin.dispose();
    expect(canvas.isConnected).toBe(false);

    rec.reset();
    plugin.draw();
    expect(rec.arcs).toHaveLength(0);
    expect(() => plugin.dispose()).not.toThrow();
  });
});
