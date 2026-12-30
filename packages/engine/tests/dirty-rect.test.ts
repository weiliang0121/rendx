import { afterEach, describe, expect, it, vi } from 'vitest';

import { CanvasRenderer } from '@weiliang0121/rendx-canvas';
import { App, Node } from '../src/main';

function mockCanvas() {
  const ctx = {
    scale: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    transform: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  return ctx;
}

function setup() {
  const ctx = mockCanvas();
  const app = new App({ width: 300, height: 160 });
  const layer = app.getLayer('default')!;
  const add = (x: number) => {
    const rect = Node.create('rect', { fill: 'red' });
    rect.shape.from(x, 10, 10, 10);
    layer.add(rect);
    return rect;
  };
  const a = add(10);
  const b = add(18);
  const c = add(240);
  return { app, layer, a, b, c, ctx, add };
}

afterEach(() => vi.restoreAllMocks());

describe('Layer.dirtyRect', () => {
  it('默认整绘，开启后只重放脏区相交的节点，关闭时重置', () => {
    const { app, layer, a, ctx } = setup();
    expect(layer.dirtyRect).toBe(false);
    app.render();
    expect(ctx.fill).toHaveBeenCalledTimes(3);
    layer.dirtyRect = true;
    layer.spatialIndex = true;
    app.render();
    expect(layer.pick([12, 12])).toBe(a);
    vi.clearAllMocks();
    a.translate(24, 0);
    app.render();
    expect(ctx.clearRect).toHaveBeenCalledWith(9, 9, 36, 12);
    expect(ctx.fill).toHaveBeenCalledTimes(2);
    expect(layer.pick([12, 12])).toBeUndefined();
    expect(app.scene.pick([39, 12])).toBe(a);
    layer.dirtyRect = false;
    vi.clearAllMocks();
    app.render();
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 300, 160);
    expect(ctx.fill).toHaveBeenCalledTimes(3);
    app.dispose();
  });

  it('从画面外移到画面外时不写像素，重新移入时恢复', () => {
    const { app, layer, a, ctx } = setup();
    layer.dirtyRect = true;
    a.translate(-80, 0);
    app.render();
    vi.clearAllMocks();
    a.translate(-60, 0);
    app.render();
    expect(ctx.clearRect).not.toHaveBeenCalled();
    a.translate(0, 0);
    app.render();
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 9, 21, 12);
    expect(ctx.fill).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it('层级或裁剪策略变化、范围未知与大范围变化都回退整绘', () => {
    const { app, layer, a, ctx } = setup();
    layer.dirtyRect = true;
    app.render();
    function full() {
      vi.clearAllMocks();
      app.render();
      expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 300, 160);
    }
    layer.culling = false;
    a.translate(5, 0);
    full();
    a.shape.from(2, 1, 0, 2);
    full();
    a.shape.from(2, 1, 3, 2);
    full();
    a.translate(250, 120);
    full();
    a.setZ(5);
    full();
    layer.clear();
    full();
    expect(ctx.fill).not.toHaveBeenCalled();
    app.dispose();
  });

  it('按节点合并多次更新，保留远处分区，连续多帧复用时不遗漏区域', () => {
    const { app, layer, a, b, c, ctx, add } = setup();
    const d = add(72);
    const e = add(112);
    const f = add(160);
    layer.dirtyRect = true;
    app.render();
    const frame = () => {
      vi.clearAllMocks();
      app.render();
      return ctx.clearRect.mock.calls.map(([x, y, w, h]) => [x, y, w, h]);
    };

    a.translate(4, 0).update();
    a.translate(6, 0);
    c.translate(-4, 0);
    expect(frame()).toEqual([
      [9, 9, 18, 12],
      [235, 9, 16, 12],
    ]);

    // 相交的 a 和 b 要合并；后来的 d 和 e 仍各用一个独立区域。
    for (const node of [a, b, d, e]) node.attrs.set('fill', 'blue');
    expect(frame().sort((x, y) => x[0] - y[0])).toEqual([
      [15, 9, 14, 12],
      [71, 9, 12, 12],
      [111, 9, 12, 12],
    ]);
    for (const node of [a, d, e, f]) node.attrs.set('fill', 'gray');
    expect(frame()).toHaveLength(4);

    // 五处变化统一使用一个合并区域。下次小范围更新仍可重新分区。
    for (const node of [a, c, d, e, f]) node.attrs.set('fill', 'orange');
    expect(frame()).toEqual([[15, 9, 232, 12]]);
    a.translate(-100, 0);
    c.translate(110, 0);
    expect(frame()).toEqual([
      [0, 9, 27, 12],
      [235, 9, 65, 12],
    ]);
    a.translate(-80, 0);
    c.translate(0, 0);
    expect(frame()).toEqual([[239, 9, 61, 12]]);
    app.dispose();
  });

  it('扩张触及邻区后再次合并，后续区域不安全时整帧仅清屏一次', () => {
    const { app, layer, a, c, ctx, add } = setup();
    const d = add(55);
    const bridge = Node.create('circle', { fill: 'blue' });
    bridge.shape.from(37, 15, 21);
    layer.add(bridge);
    layer.dirtyRect = true;
    app.render();
    vi.clearAllMocks();
    a.translate(1, 0);
    d.translate(2, 0);
    c.translate(-1, 0);
    app.render();
    expect(ctx.clearRect).toHaveBeenCalledTimes(2);
    expect(ctx.clearRect).toHaveBeenCalledWith(9, 0, 59, 37);

    vi.clearAllMocks();
    a.translate(3, 0);
    c.attrs.set('globalCompositeOperation', 'copy');
    app.render();
    expect(ctx.clearRect.mock.calls).toEqual([[0, 0, 300, 160]]);
    app.dispose();
  });

  it('合并面积达到一半时整层绘制，不提前写入第一个区域', () => {
    const { app, layer, a, c, ctx } = setup();
    layer.dirtyRect = true;
    app.render();
    vi.clearAllMocks();
    a.shape.from(0, 0, 110, 125);
    c.shape.from(190, 0, 110, 125);
    app.render();
    expect(ctx.clearRect.mock.calls).toEqual([[0, 0, 300, 160]]);
    app.dispose();
  });

  it('SVG 与工厂创建的后端仍按整层清除并提交', () => {
    mockCanvas();
    for (const renderer of ['svg', (size: { width: number; height: number }) => new CanvasRenderer(size)] as const) {
      const app = new App({ renderer });
      const layer = app.getLayer('default')!;
      const a = Node.create('rect', { fill: 'red' });
      a.shape.from(3, 4, 5, 6);
      layer.dirtyRect = true;
      layer.add(a);
      const full = vi.spyOn(layer.renderer, 'draw');
      app.render();
      a.translate(8, 0);
      app.render();
      expect(full).toHaveBeenCalledTimes(2);
      app.dispose();
    }
  });
});
