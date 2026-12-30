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
  add(18);
  add(240);
  return { app, layer, a, ctx };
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
