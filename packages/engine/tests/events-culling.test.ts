import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulatedEvent } from '../src/events/event';

vi.mock('@weiliang0121/rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    viewMatrix = [1, 0, 0, 1, 0, 0];
    resize() {}
    dispose() {}
    clear() {}
  },
}));
vi.mock('@weiliang0121/rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    viewMatrix = [1, 0, 0, 1, 0, 0];
    resize() {}
    dispose() {}
    clear() {}
  },
}));

const { App } = await import('../src/main');
const { Layer } = await import('../src/scene/layer');
const { Node } = await import('../src/scene');
const { EventObserver } = await import('../src/events/observer');
const { EventDispatcher } = await import('../src/events/dispatcher');
const { Graphics } = await import('../src/core/graphics');

/**
 * 事件链路与视口裁剪里「只走另一条分支」的路径。
 *
 * 指针事件的四对 enter/leave、over/out 由 dispatcher 从 pointermove 模拟出来，
 * 每一对都有「上一次命中是谁」的判断；这些判断错了不会抛，只会让悬停态卡住。
 * 裁剪那边同理：只有图形被镜像/旋转时，四个角点的走向才会反过来。
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

const makePointer = (type: string, x: number, y: number) => {
  const evt = new Event(type) as Event & { clientX: number; clientY: number };
  Object.defineProperty(evt, 'clientX', { value: x });
  Object.defineProperty(evt, 'clientY', { value: y });
  return evt;
};

describe('EventObserver：绑定与转发', () => {
  it.each(['clear', 'restore', 'clear-in-handler'])('%s 后指针不再向已移除的旧节点发送离开事件', (action) => {
    const app = new App({ width: 100, height: 100 });
    app.mount(document.createElement('div'));
    const rect = Node.create('rect', { fill: 'red' });
    rect.shape.from(0, 0, 30, 30);
    app.scene.add(rect);
    app.scene.update();
    const surface = app.scene.layers.find((l) => l.isEventLayer)!.renderer.el;
    const leave = vi.fn();
    const move = vi.fn();
    rect.on('pointerleave', leave);
    rect.on('pointermove', move);
    if (action === 'clear-in-handler') rect.on('pointermove', () => app.clear());
    surface.dispatchEvent(makePointer('pointermove', 10, 10));
    expect(move).toHaveBeenCalledOnce();
    if (action === 'clear') app.clear();
    if (action === 'restore') app.restoreFromJSON(app.toJSON());
    expect(app.observer.dispatcher.last).toBeNull();
    surface.dispatchEvent(makePointer('pointermove', 50, 50));
    expect(leave).not.toHaveBeenCalled();
    app.dispose();
  });

  it('不可逆的场景不派发错误坐标，恢复矩阵后继续派发', () => {
    const app = new App({ width: 100, height: 100 });
    app.mount(document.createElement('div'));
    const el = app.scene.layers.find((l) => l.isEventLayer)!.renderer.el;
    const move = vi.fn();
    app.scene.on('pointermove', move);
    app.scene.scale(0, 0);
    app.render();
    expect(app.scene.position([12, 12])).toBeNull();
    el.dispatchEvent(makePointer('pointermove', 12, 12));
    expect(move).not.toHaveBeenCalled();
    app.scene.scale(2, 2);
    app.render();
    el.dispatchEvent(makePointer('pointermove', 12, 12));
    expect(move).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ worldX: 6, worldY: 6 }));
    app.dispose();
  });

  it('mount 之后原生事件会走 scene.pick → dispatchEvent', () => {
    const app = new App({ width: 100, height: 100 });
    app.mount(document.createElement('div'));

    const hits: string[] = [];
    app.scene.on('pointermove', () => hits.push('move'));

    const el = app.scene.layers.find((l) => l.isEventLayer)!.renderer.el;
    el.dispatchEvent(makePointer('pointermove', 10, 10));

    expect(hits).toEqual(['move']);

    app.dispose();
  });

  it('bindEvents 幂等；unbind 之后再派发就没有监听器了', () => {
    const app = new App({ width: 100, height: 100 });
    const entry = app.scene.layers.find((l) => l.isEventLayer)!;
    const observer = new EventObserver(app.scene, entry.renderer);
    let calls = 0;
    app.scene.on('pointermove', () => (calls += 1));

    observer.bindEvents();
    observer.bindEvents(); // 第二次不应重复注册

    entry.renderer.el.dispatchEvent(makePointer('pointermove', 1, 1));
    expect(calls).toBe(1);

    observer.unbindEvents();
    entry.renderer.el.dispatchEvent(makePointer('pointermove', 1, 1));
    expect(calls).toBe(1);

    app.dispose();
  });

  it('feats 关掉某个特性后不再监听对应原生事件', () => {
    const app = new App({ width: 100, height: 100 });
    const entry = app.scene.layers.find((l) => l.isEventLayer)!;
    const observer = new EventObserver(app.scene, entry.renderer);
    observer.feats = { move: false, click: false, wheel: false };
    let calls = 0;
    app.scene.on('pointermove', () => (calls += 1));

    observer.bindEvents();
    entry.renderer.el.dispatchEvent(makePointer('pointermove', 1, 1));

    expect(calls).toBe(0);

    observer.dispose();
    app.dispose();
  });
});

describe('EventDispatcher：没有专门处理器的类型走 normal()', () => {
  it('自定义事件类型落到注册的监听器上', () => {
    const dispatcher = new EventDispatcher();
    const target = new Graphics();
    let seen = 0;
    target.on('custom', () => (seen += 1));
    target.on('custom', () => (seen += 10));

    const evt = new SimulatedEvent('custom', target, new Event('custom'));
    target.setDispatcher(dispatcher);
    target.dispatchEvent(evt);

    expect(seen).toBe(11);
    // 冒泡走完，事件相位停在 3
    expect(evt.eventPhase).toBe(3);

    dispatcher.dispose();
  });

  it('移入与移出事件沿用本次移动的坐标和时间戳，各自独立传播', () => {
    const dispatcher = new EventDispatcher();
    const target = new Graphics();
    const seen: SimulatedEvent[] = [];
    for (const name of ['pointerenter', 'pointerleave', 'pointerover', 'pointerout']) {
      target.on(name, (event: SimulatedEvent) => {
        seen.push(event);
        event.stopPropagation();
      });
    }
    for (const [i, node] of [target, new Graphics()].entries()) {
      const coords = { offsetX: 10 + i, offsetY: 20, worldX: 5 + i, worldY: 7, timestamp: 42 + i };
      const move = Object.assign(new SimulatedEvent('pointermove', node, new Event('pointermove')), coords);
      dispatcher.process(move);
      expect(move.propagationStopped).toBe(false);
      for (const event of seen.slice(i * 2)) expect(event).toMatchObject({ ...coords, truth: false });
    }
    expect(seen.map((event) => event.type)).toEqual(['pointerover', 'pointerenter', 'pointerout', 'pointerleave']);
    dispatcher.dispose();
  });
});

describe('Renderer.position：扣掉画布偏移', () => {
  it('clientX/Y 减去元素的矩形左/上边界', () => {
    const layer = new Layer('t', 0, { width: 100, height: 100 });
    vi.spyOn(layer.renderer.el, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 30,
      width: 100,
      height: 100,
      right: 120,
      bottom: 130,
      x: 20,
      y: 30,
      toJSON: () => ({}),
    } as DOMRect);

    expect(layer.renderer.position([50, 60])).toEqual([30, 30]);
  });
});

describe('Layer 裁剪：镜像与旋转后的角点', () => {
  const createRect = (x: number, y: number, w: number, h: number) => {
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(x, y, w, h);
    return node;
  };

  it('层被水平镜像后，视口外的节点仍被剔除', () => {
    const layer = new Layer('mirror', 0, { width: 100, height: 100 });
    // 镜像之后必须补一个平移，否则整层跑到负坐标上去
    layer.scale(-1, 1);
    layer.translate(100, 0);
    const inside = createRect(10, 10, 20, 20);
    const outside = createRect(500, 10, 20, 20);
    layer.add(outside).add(inside);

    layer.updateMatrix();
    // 只关心排进队列的是谁，绘制本身交空实现（mock 渲染器没有 2D 上下文）
    const drawSpy = vi.spyOn(layer.renderer, 'draw').mockImplementation(() => {});
    layer.draw();

    const queue = drawSpy.mock.calls[0][0];
    expect(queue).toContain(inside);
    expect(queue).not.toContain(outside);
  });

  it('层旋转 180° 后坐标翻转，视口判定仍成立', () => {
    const layer = new Layer('rot', 0, { width: 100, height: 100 });
    layer.rotate(Math.PI);
    layer.translate(100, 100);
    const inside = createRect(10, 10, 20, 20);
    layer.add(inside);

    layer.updateMatrix();
    const drawSpy = vi.spyOn(layer.renderer, 'draw').mockImplementation(() => {});
    layer.draw();

    expect(drawSpy.mock.calls[0][0]).toContain(inside);
  });
});
