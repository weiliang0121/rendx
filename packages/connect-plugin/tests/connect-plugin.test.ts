import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock canvas 2d context (happy-dom doesn't support Canvas2D) ──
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
  shadowColor: '',
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  setLineDash: vi.fn(),
  getLineDash: vi.fn(() => []),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).Path2D = class Path2D {
  constructor() {}
};

const origGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx) as any;
  return () => {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  };
});

import { connectPlugin } from '../src/main';
import { App, Node, Group, SimulatedEvent, Graphics, type LineShape } from '@weiliang0121/rendx-engine';
import { graphPlugin, createNode } from '@weiliang0121/rendx-graph-plugin';

import type { ConnectStartEvent, ConnectCompleteEvent, ConnectMoveEvent } from '../src/main';

// ── 测试工具 ──

function createSimEvent(type: string, target: Graphics, opts?: { worldX?: number; worldY?: number; offsetX?: number; offsetY?: number }) {
  const native = new PointerEvent(type);
  const event = new SimulatedEvent(type, target, native);
  event.worldX = opts?.worldX ?? 0;
  event.worldY = opts?.worldY ?? 0;
  event.offsetX = opts?.offsetX ?? event.worldX;
  event.offsetY = opts?.offsetY ?? event.worldY;
  return event;
}

/** 创建带 graph-plugin 的 App（connect-plugin 依赖 graph-plugin） */
function createGraphApp(connectFirst?: ReturnType<typeof connectPlugin>) {
  const container = document.createElement('div');
  const app = new App({ width: 600, height: 400 });
  app.mount(container);

  const graph = graphPlugin();
  if (connectFirst) app.use(connectFirst);
  app.use(graph);

  // connectable: true — element group 本身作为连接端点
  const ConnectableNode = createNode({
    render: (ctx) => {
      const r = Node.create('rect', { fill: '#fff' });
      r.shape.from(0, 0, ctx.width, ctx.height);
      ctx.group.add(r);
    },
    traits: { connectable: true },
  });
  graph.register('node', ConnectableNode);

  // 不可连接节点
  const PlainNode = createNode({
    render: (ctx) => {
      const r = Node.create('rect', { fill: '#eee' });
      r.shape.from(0, 0, ctx.width, ctx.height);
      ctx.group.add(r);
    },
    traits: { connectable: false },
  });
  graph.register('plain', PlainNode);

  // PortResolver 节点 — 通过 data.role 识别端口
  const PortNode = createNode({
    render: (ctx) => {
      const bg = Node.create('rect', { fill: '#fff' });
      bg.shape.from(0, 0, ctx.width, ctx.height);
      ctx.group.add(bg);

      const leftPort = Node.create('circle', { fill: '#333' });
      leftPort.shape.from(0, ctx.height / 2, 5);
      leftPort.data = { role: 'port', side: 'left' };
      ctx.group.add(leftPort);

      const rightPort = Node.create('circle', { fill: '#333' });
      rightPort.shape.from(ctx.width, ctx.height / 2, 5);
      rightPort.data = { role: 'port', side: 'right' };
      ctx.group.add(rightPort);
    },
    traits: {
      connectable: (group: Graphics) => group.children.filter((c: Graphics) => c.data?.role === 'port'),
    },
  });
  graph.register('port-node', PortNode);

  return { app, container, graph };
}

/** 通过 graph.add 添加可连接节点并返回其 element group */
function addConnectableNode(graph: ReturnType<typeof graphPlugin>, id: string, x: number, y: number, w = 50, h = 50) {
  graph.add('node', { id, x, y, width: w, height: h });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = (graph as any).get(id);
  return el.group as Graphics;
}

/** 便捷创建 App（不带 graph-plugin）— 仅用于基础插件属性测试 */
function createApp() {
  const container = document.createElement('div');
  const app = new App({ width: 600, height: 400 });
  app.mount(container);
  return { app, container };
}

// ════════════════════════════════════════════════════════════
//  Plugin 基础
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin basics', () => {
  it('should have correct plugin name', () => {
    const plugin = connectPlugin();
    expect(plugin.name).toBe('connect');
  });

  it('should declare state keys', () => {
    const plugin = connectPlugin();
    expect(plugin.state).toHaveLength(2);
    expect(plugin.state[0].key).toBe('connect:connecting');
    expect(plugin.state[1].key).toBe('connect:source');
  });

  it('should declare selection overlay layer', () => {
    const plugin = connectPlugin();
    expect(plugin.layers).toHaveLength(1);
    expect(plugin.layers[0].name).toBe('selection');
    expect(plugin.layers[0].zIndex).toBe(10);
  });

  it('should install without errors', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);
    expect(plugin.isConnecting()).toBe(false);
  });

  it('单独装时也把 overlay 置成独立变换（锚点是屏幕坐标）', () => {
    // 锚点取 worldBBox 中心，已经包含 scene 的缩放平移；overlay 若不独立变换，
    // 预览线在场景缩放后会被再乘一次矩阵，画到别处去
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);
    expect(app.getLayer('selection')!.independentTransform).toBe(true);
  });

  it('should be idle after install', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);
    expect(plugin.isConnecting()).toBe(false);
    expect(plugin.getSource()).toBe(null);
  });

  it('should dispose without errors', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);
    plugin.dispose();
    expect(plugin.isConnecting()).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  连接交互 — connectable: true
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — connectable:true mode', () => {
  it('should ignore pointerdown on non-connectable targets', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    graph.add('plain', { id: 'p1', x: 0, y: 0, width: 50, height: 50 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const group = (graph as any).get('p1').group as Graphics;
    app.render();

    const child = group.children[0];
    const e = createSimEvent('pointerdown', child, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', e);

    expect(plugin.isConnecting()).toBe(false);
  });

  it('should start connecting on connectable target pointerdown', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const child = group.children[0];
    const e = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', e);

    expect(plugin.isConnecting()).toBe(true);
    expect(plugin.getSource()).toBe(group);
    expect(app.getState('connect:connecting')).toBe(true);
  });

  it('should emit connect:start event', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const handler = vi.fn();
    app.bus.on('connect:start', handler);

    const child = group.children[0];
    const e = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', e);

    expect(handler).toHaveBeenCalledOnce();
    const payload = handler.mock.calls[0][0] as ConnectStartEvent;
    expect(payload.source).toBe(group);
  });

  it('should emit connect:move event on pointermove', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    addConnectableNode(graph, 'n2', 300, 300, 50, 50);
    app.render();

    // Start connect
    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', downE);

    const handler = vi.fn();
    app.bus.on('connect:move', handler);

    // Move
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 200, worldY: 200 });
    app.scene.emit('pointermove', moveE);

    expect(handler).toHaveBeenCalledOnce();
    const payload = handler.mock.calls[0][0] as ConnectMoveEvent;
    expect(payload.source).toBe(src);
  });

  it('预览线常驻 overlay 层：显隐只切 display，不摘层也不重建', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const overlay = app.getLayer('selection')!;
    const preview = overlay.find('connect-preview-line') as Node;
    // 插件装上就挂在层里，默认隐藏
    expect(preview).toBeTruthy();
    expect(preview.parent).toBe(overlay);
    expect(preview.display).toBe(false);

    const srcChild = src.children[0];
    app.scene.emit('pointerdown', createSimEvent('pointerdown', srcChild, { worldX: 125, worldY: 125 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', srcChild, { worldX: 200, worldY: 200 }));
    expect(preview.display).toBe(true);

    // 松手绑在 window 上（与 drag / chart 的刷选同一口径）
    window.dispatchEvent(new Event('pointerup'));
    // 松开在空白处：预览线只是隐藏，下一次连接还是它
    expect(preview.display).toBe(false);
    expect(preview.parent).toBe(overlay);
    expect(overlay.find('connect-preview-line')).toBe(preview);
  });

  it('should cancel on pointerup in empty space', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const cancelHandler = vi.fn();
    app.bus.on('connect:cancel', cancelHandler);

    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', downE);
    expect(plugin.isConnecting()).toBe(true);

    // Release in empty space (no snap target)
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(plugin.isConnecting()).toBe(false);
    expect(cancelHandler).toHaveBeenCalledOnce();
    expect(app.getState('connect:connecting')).toBe(false);
  });

  it('should cancel on Escape key', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const cancelHandler = vi.fn();
    app.bus.on('connect:cancel', cancelHandler);

    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', downE);
    expect(plugin.isConnecting()).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(plugin.isConnecting()).toBe(false);
    expect(cancelHandler).toHaveBeenCalledOnce();
  });

  it('should complete connection via snap and create line in engine mode', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 50 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    const tgt = addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    const completeHandler = vi.fn();
    app.bus.on('connect:complete', completeHandler);

    // Start from src
    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);

    // Move near target (within snap radius of [225, 225] center)
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 220, worldY: 220 });
    app.scene.emit('pointermove', moveE);

    // Release (snap target should be found)
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(plugin.isConnecting()).toBe(false);
    expect(completeHandler).toHaveBeenCalledOnce();
    const payload = completeHandler.mock.calls[0][0] as ConnectCompleteEvent;
    expect(payload.source).toBe(src);
    expect(payload.target).toBe(tgt);
  });

  it('should not allow self-loop by default', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    // Start from node
    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', downE);

    // Move to same node center area
    const moveE = createSimEvent('pointermove', child, { worldX: 126, worldY: 126 });
    app.scene.emit('pointermove', moveE);

    // Release — should cancel, not complete
    const cancelHandler = vi.fn();
    app.bus.on('connect:cancel', cancelHandler);
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(cancelHandler).toHaveBeenCalledOnce();
  });

  it('should allow self-loop when configured', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100, allowSelfLoop: true });
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', downE);

    const moveE = createSimEvent('pointermove', child, { worldX: 126, worldY: 126 });
    app.scene.emit('pointermove', moveE);

    const completeHandler = vi.fn();
    app.bus.on('connect:complete', completeHandler);
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(completeHandler).toHaveBeenCalledOnce();
  });

  it('should remove connection by id', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 50 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    // Create connection
    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 220, worldY: 220 });
    app.scene.emit('pointermove', moveE);
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(plugin.getConnections()).toHaveLength(1);
    const connId = plugin.getConnections()[0].id;

    expect(plugin.removeConnection(connId)).toBe(true);
    expect(plugin.getConnections()).toHaveLength(0);
  });

  it('should return false when removing non-existent connection', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);

    expect(plugin.removeConnection('does-not-exist')).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  canConnect 过滤
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — canConnect filter', () => {
  it('should respect canConnect callback', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({
      snapRadius: 100,
      canConnect: (_src, tgt) => tgt.name !== 'blocked',
    });
    app.use(plugin);

    const src = addConnectableNode(graph, 'src', 0, 0, 50, 50);
    addConnectableNode(graph, 'blocked', 100, 100, 50, 50);
    app.render();

    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);

    // Move near blocked target
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 125, worldY: 125 });
    app.scene.emit('pointermove', moveE);

    // Release — should cancel because target is blocked
    const cancelHandler = vi.fn();
    app.bus.on('connect:cancel', cancelHandler);
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(cancelHandler).toHaveBeenCalledOnce();
  });
});

// ════════════════════════════════════════════════════════════
//  Public API
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — public API', () => {
  it('cancel() should cancel an active connection', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const cancelHandler = vi.fn();
    app.bus.on('connect:cancel', cancelHandler);

    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', downE);

    plugin.cancel();

    expect(plugin.isConnecting()).toBe(false);
    expect(cancelHandler).toHaveBeenCalledOnce();
  });

  it('cancel() should be no-op when idle', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);

    plugin.cancel(); // should not throw
    expect(plugin.isConnecting()).toBe(false);
  });

  it('syncConnections() should update line positions', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 50 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    // Create connection
    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 220, worldY: 220 });
    app.scene.emit('pointermove', moveE);
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(plugin.getConnections()).toHaveLength(1);

    // Move source node
    src.translate(50, 50);

    // Sync should not throw
    plugin.syncConnections();
  });

  // 几何改动只靠 `LineShape.from()` 的标脏就该重画：`setDirty(true)` 唯一多出来的
  // 效果是让 `layer.getQueue()` 重建并重排整层队列，而 `syncConnections()` 每帧对
  // 每条边都调一次，几百条边时就是每帧一次全层排序。
  it('syncConnections() 只改几何就够：包围盒跟上、default 层重画', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 50 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    // 建一条连线：锚点取两端的世界包围盒中心
    const srcChild = src.children[0];
    app.scene.emit('pointerdown', createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', srcChild, { worldX: 220, worldY: 220 }));
    window.dispatchEvent(new PointerEvent('pointerup'));

    const line = plugin.getConnections()[0].line;
    const shape = line.shape as LineShape;
    app.render();
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([25, 25, 225, 225]);
    expect([shape.boundingBox.x, shape.boundingBox.y]).toEqual([25, 25]);

    // 挪源节点 → 锚点变了，syncConnections() 只改几何
    src.translate(50, 50);
    app.render();

    const draw = vi.spyOn(app.getLayer('default')!.renderer, 'draw');
    plugin.syncConnections();
    app.render();

    expect(draw).toHaveBeenCalled();
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([75, 75, 225, 225]);
    expect([shape.boundingBox.x, shape.boundingBox.y]).toEqual([75, 75]);
  });

  it('serialize() should return connection data', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const result = plugin.serialize();
    expect(result).toHaveProperty('connections');
    expect(result.connections).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════
//  Drag 互斥
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — drag interop', () => {
  it.for(['lostpointercapture', 'pointerup'])('触屏连线只响应主触点，%s 回调中可同步卸载', (action, { onTestFinished }) => {
    const { app, graph, container } = createGraphApp();
    document.body.appendChild(container);
    onTestFinished(() => {
      app.dispose();
      container.remove();
    });
    const plugin = connectPlugin();
    app.use(plugin);
    addConnectableNode(graph, 'a', 0, 0);
    addConnectableNode(graph, 'b', 100, 0);
    app.render();
    const finish = vi.fn<(result: string) => void>(() => {
      expect(plugin.isConnecting()).toBe(false);
      expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
      app.unuse(plugin);
    });
    app.bus.on('connect:complete', () => finish('complete'));
    app.bus.on('connect:cancel', () => finish('cancel'));
    const send = (type: string, pointerId: number, clientX: number) => app.observer.renderer.el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: pointerId === 1, pointerId, clientX, clientY: 25 }));
    send('pointerdown', 2, 25);
    expect(plugin.isConnecting()).toBe(false);
    send('pointerdown', 1, 25);
    send('pointermove', 1, 125);
    send('pointermove', 2, 300);
    send('lostpointercapture', 2, 300);
    expect(plugin.isConnecting()).toBe(true);
    send(action, 1, 125);
    send('pointerup', 1, 125);
    expect(finish).toHaveBeenCalledExactlyOnceWith(action === 'pointerup' ? 'complete' : 'cancel');
    expect(app.getPlugin('connect')).toBeUndefined();
  });

  it.each(['acquired', 'snapped'])('连线被抢占后隐藏预览，松手不再建边 (%s)', (stage) => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);
    const source = addConnectableNode(graph, 'a', 0, 0).children[0];
    addConnectableNode(graph, 'b', 100, 100);
    app.render();
    const cancel = vi.fn();
    const complete = vi.fn();
    app.bus.on('connect:cancel', cancel);
    app.bus.on('connect:complete', complete);
    const { interaction } = app;
    interaction.register('chart', { priority: 25 });
    const preempt = () => interaction.acquire('pointer-exclusive', 'chart');
    if (stage === 'acquired') interaction.events.once('interaction:acquired', preempt);
    const move = () => app.scene.emit('pointermove', createSimEvent('pointermove', source, { worldX: 125, worldY: 125 }));
    app.scene.emit('pointerdown', createSimEvent('pointerdown', source, { worldX: 25, worldY: 25 }));
    if (stage === 'snapped') {
      move();
      expect(plugin.isConnecting()).toBe(true);
      preempt();
      expect(cancel).toHaveBeenCalledOnce();
    }
    expect(plugin.isConnecting()).toBe(false);
    expect(app.getState('connect:connecting')).toBe(false);
    expect(app.getLayer('selection')!.find('connect-preview-line')!.display).toBe(false);
    move();
    window.dispatchEvent(new Event('pointerup'));
    expect(plugin.getConnections()).toHaveLength(0);
    expect(complete).not.toHaveBeenCalled();
    expect(interaction.getOwner('pointer-exclusive')).toBe('chart');
    app.dispose();
  });

  it('should not start connecting when drag is active', () => {
    const { app, graph } = createGraphApp();

    // 通过 InteractionManager 模拟 drag 持有 pointer-exclusive 锁
    app.interaction.register('drag', { channels: ['pointer-exclusive'], priority: 10 });
    app.interaction.acquire('pointer-exclusive', 'drag');

    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const child = group.children[0];
    const e = createSimEvent('pointerdown', child, { worldX: 125, worldY: 125 });
    app.scene.emit('pointerdown', e);

    expect(plugin.isConnecting()).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  锚点计算
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — custom anchor', () => {
  it('should use custom anchor function', () => {
    const { app, graph } = createGraphApp();
    const customAnchor = vi.fn(() => [999, 888] as [number, number]);
    const plugin = connectPlugin({
      anchor: customAnchor,
      snapRadius: 50,
    });
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    app.render();

    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);

    // Custom anchor should have been called for the source
    expect(customAnchor).toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════
//  自定义预览路径
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — custom previewPath', () => {
  it('should call previewPath during connecting', () => {
    const { app, graph } = createGraphApp();
    const previewPath = vi.fn((source: [number, number], target: [number, number]) => `M${source[0]} ${source[1]}C${(source[0] + target[0]) / 2} ${source[1]},${(source[0] + target[0]) / 2} ${target[1]},${target[0]} ${target[1]}`);
    const plugin = connectPlugin({ previewPath, snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 200, 0, 50, 50);
    app.render();

    // Start connection
    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    expect(plugin.isConnecting()).toBe(true);

    // Move — should call previewPath
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 100, worldY: 25 });
    app.scene.emit('pointermove', moveE);

    expect(previewPath).toHaveBeenCalled();
    const lastCall = previewPath.mock.calls[previewPath.mock.calls.length - 1];
    expect(lastCall[0]).toBeInstanceOf(Array); // source point
    expect(lastCall[1]).toBeInstanceOf(Array); // target point
  });

  it('should hide preview in layer on cancel', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    app.render();

    // Start connection
    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    expect(plugin.isConnecting()).toBe(true);

    // Move to show preview
    const moveE = createSimEvent('pointermove', child, { worldX: 100, worldY: 100 });
    app.scene.emit('pointermove', moveE);

    // Cancel via pointerup without snap target
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.isConnecting()).toBe(false);

    // Preview line should be hidden (display=false) but still in layer
    const overlayLayer = app.getLayer('selection');
    expect(overlayLayer!.children.length).toBe(1);
    expect(overlayLayer!.children[0].display).toBe(false);
  });

  it('should hide preview in layer on complete', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 200, 0, 50, 50);
    app.render();

    // Start connection
    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);

    // Move to snap target
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 225, worldY: 25 });
    app.scene.emit('pointermove', moveE);

    // Complete
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.isConnecting()).toBe(false);

    // Preview line should be hidden (display=false) but still in layer
    const overlayLayer = app.getLayer('selection');
    expect(overlayLayer!.children.length).toBe(1);
    expect(overlayLayer!.children[0].display).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  Graph 集成 — PortResolver
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — graph integration', () => {
  it.for(['edgeFactory', 'unknownType'])('%s 建边抛错时释放锁并取消一次，保留原始错误', (failure, { onTestFinished }) => {
    const { app, graph } = createGraphApp();
    onTestFinished(() => app.dispose());
    const error = new Error('edge factory failed');
    const plugin = connectPlugin({
      edgeType: 'edge',
      edgeFactory: () => {
        if (failure === 'edgeFactory') throw error;
        return { id: 'ab', source: 'a', target: 'b' };
      },
    });
    // 浏览器把监听器异常报告给窗口，直接调用注册的松手监听器以校验原异常。
    const listen = vi.spyOn(window, 'addEventListener');
    app.use(plugin);
    const release = listen.mock.calls.find(([type]) => type === 'pointerup')?.[1] as EventListener;
    listen.mockRestore();
    const source = addConnectableNode(graph, 'a', 0, 0);
    addConnectableNode(graph, 'b', 100, 0);
    app.render();
    const cancel = vi.fn(() => {
      if (failure === 'edgeFactory') throw new Error('cancel handler failed');
    });
    const complete = vi.fn();
    app.bus.on('connect:cancel', cancel);
    app.bus.on('connect:complete', complete);
    app.scene.emit('pointerdown', createSimEvent('pointerdown', source.children[0], { worldX: 25, worldY: 25 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', source.children[0], { worldX: 125, worldY: 25 }));
    const up = () => release(new PointerEvent('pointerup'));
    expect(up).toThrow(failure === 'edgeFactory' ? error : /Unknown element type/);
    expect(plugin.isConnecting()).toBe(false);
    expect(plugin.getSource()).toBeNull();
    expect(app.getState('connect:connecting')).toBe(false);
    expect(app.getState('connect:source')).toBeNull();
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(app.getLayer('selection')!.find('connect-preview-line')!.display).toBe(false);
    expect(app.container!.style.cursor).toBe('');
    up();
    expect(cancel).toHaveBeenCalledExactlyOnceWith({ source });
    expect(complete).not.toHaveBeenCalled();
  });

  it('should resolve element ID via parent chain and create edge', () => {
    const { app, graph } = createGraphApp();

    // 注册 PortResolver 节点类型
    graph.add('port-node', { id: 'node-1', x: 0, y: 0, width: 50, height: 50 });
    graph.add('port-node', { id: 'node-2', x: 200, y: 200, width: 50, height: 50 });

    const plugin = connectPlugin({
      edgeType: null, // 无 edgeType → 纯引擎模式 line
      snapRadius: 100,
    });
    app.use(plugin);
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el1 = (graph as any).get('node-1');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el2 = (graph as any).get('node-2');
    const port1 = el1.group.children.find((c: Graphics) => c.data?.side === 'right');
    el2.group.children.find((c: Graphics) => c.data?.side === 'left');

    // Start from port (child of node-1 group)
    const downE = createSimEvent('pointerdown', port1, { worldX: 50, worldY: 25 });
    app.scene.emit('pointerdown', downE);

    expect(plugin.isConnecting()).toBe(true);

    // Move near port2
    const moveE = createSimEvent('pointermove', port1, { worldX: 200, worldY: 225 });
    app.scene.emit('pointermove', moveE);

    // Release
    window.dispatchEvent(new PointerEvent('pointerup'));

    // Connection should have been created
    expect(plugin.isConnecting()).toBe(false);
    expect(plugin.getConnections()).toHaveLength(1);
  });

  it('should use custom edgeFactory when provided', () => {
    const { app, graph } = createGraphApp();

    const customFactory = vi.fn(() => ({
      id: 'custom-edge',
      source: 'custom-src',
      target: 'custom-tgt',
      color: '#ff0000',
    }));

    // 注册一个 edge 类型
    const MockEdge = {
      __element_def__: true as const,
      role: 'edge' as const,
      render: () => {},
    };
    graph.register('edge', MockEdge);

    const plugin = connectPlugin({
      edgeType: 'edge',
      edgeFactory: customFactory,
      snapRadius: 100,
    });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);

    const moveE = createSimEvent('pointermove', srcChild, { worldX: 125, worldY: 125 });
    app.scene.emit('pointermove', moveE);

    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(customFactory).toHaveBeenCalledOnce();
  });

  it('should fall back to engine line when no edgeType is set', () => {
    const { app, graph } = createGraphApp();

    // No edgeType set → should use engine line
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    const srcChild = src.children[0];
    const downE = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    const moveE = createSimEvent('pointermove', srcChild, { worldX: 125, worldY: 125 });
    app.scene.emit('pointermove', moveE);
    window.dispatchEvent(new PointerEvent('pointerup'));

    // Engine line should have been created
    expect(plugin.getConnections()).toHaveLength(1);
  });

  it('should include port data as sourcePort/targetPort in default edge data', () => {
    const { app, graph } = createGraphApp();

    // 注册 edge 类型用于接收 edgeData
    const addSpy = vi.fn();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const origAdd = (graph as any).add.bind(graph);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (graph as any).add = (...args: any[]) => {
      addSpy(...args);
      return origAdd(...args);
    };

    const MockEdge = {
      __element_def__: true as const,
      role: 'edge' as const,
      render: () => {},
    };
    graph.register('edge', MockEdge);

    const plugin = connectPlugin({ edgeType: 'edge', snapRadius: 100 });
    app.use(plugin);

    // 使用 PortResolver 节点 — 端口带 data
    graph.add('port-node', { id: 'node-A', x: 0, y: 0, width: 50, height: 50 });
    graph.add('port-node', { id: 'node-B', x: 200, y: 200, width: 50, height: 50 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elA = (graph as any).get('node-A');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elB = (graph as any).get('node-B');
    const portA = elA.group.children.find((c: Graphics) => c.data?.side === 'right');
    elB.group.children.find((c: Graphics) => c.data?.side === 'left');

    const downE = createSimEvent('pointerdown', portA, { worldX: 50, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    const moveE = createSimEvent('pointermove', portA, { worldX: 200, worldY: 225 });
    app.scene.emit('pointermove', moveE);
    window.dispatchEvent(new PointerEvent('pointerup'));

    // 找到 add('edge', ...) 的调用
    const edgeCall = addSpy.mock.calls.find((c: unknown[]) => c[0] === 'edge');
    expect(edgeCall).toBeDefined();
    const edgeData = edgeCall![1] as Record<string, unknown>;
    expect(edgeData.source).toBe('node-A');
    expect(edgeData.target).toBe('node-B');
    expect(edgeData.sourcePort).toEqual({ role: 'port', side: 'right' });
    expect(edgeData.targetPort).toEqual({ role: 'port', side: 'left' });
  });
});

// ════════════════════════════════════════════════════════════
//  边缘情况
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — edge cases', () => {
  it('should not start second connection while already connecting', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    const other = addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    // Start first connection
    const srcChild = src.children[0];
    const e1 = createSimEvent('pointerdown', srcChild, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', e1);
    expect(plugin.isConnecting()).toBe(true);
    expect(plugin.getSource()).toBe(src);

    // Try second connection — should be ignored
    const otherChild = other.children[0];
    const e2 = createSimEvent('pointerdown', otherChild, { worldX: 225, worldY: 225 });
    app.scene.emit('pointerdown', e2);
    expect(plugin.getSource()).toBe(src); // still first source
  });

  it('should dispose gracefully while connecting', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    app.render();

    const child = group.children[0];
    const downE = createSimEvent('pointerdown', child, { worldX: 25, worldY: 25 });
    app.scene.emit('pointerdown', downE);
    expect(plugin.isConnecting()).toBe(true);

    // Dispose during connection — should not throw
    plugin.dispose();
    expect(plugin.isConnecting()).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  纯引擎模式的连接记录
// ════════════════════════════════════════════════════════════

/** 从 from 拖到 (toX, toY) 并松手 */
function dragConnect(app: App, from: Graphics, fromX: number, fromY: number, toX: number, toY: number) {
  app.scene.emit('pointerdown', createSimEvent('pointerdown', from, { worldX: fromX, worldY: fromY }));
  app.scene.emit('pointermove', createSimEvent('pointermove', from, { worldX: toX, worldY: toY }));
  window.dispatchEvent(new PointerEvent('pointerup'));
}

describe('ConnectPlugin — 纯引擎模式的连接记录', () => {
  it('serialize() 带上已建立的连接，dispose() 把线从场景里摘掉', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    dragConnect(app, src.children[0], 25, 25, 125, 125);

    const [record] = plugin.getConnections();
    expect(plugin.getConnections()).toHaveLength(1);
    // 线是挂在场景里的真实节点，不是只存在于记录里
    expect(record.line.parent).not.toBeNull();

    // uid 兼容旧调用方，元素标识在重建后仍可用。
    expect(plugin.serialize().connections).toEqual([{ id: record.id, sourceUid: record.source.uid, targetUid: record.target.uid, source: { elementId: 'n1' }, target: { elementId: 'n2' } }]);

    plugin.dispose();
    expect(record.line.parent).toBeNull();
    expect(plugin.getConnections()).toHaveLength(0);
  });

  it('syncConnections() 没有连接时一次也不请求重绘', () => {
    const { app } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const spy = vi.spyOn(app, 'requestRender');
    plugin.syncConnections();

    expect(spy).not.toHaveBeenCalled();
  });
});

describe('ConnectPlugin — 连接恢复', () => {
  it('非单位图层变换只应用一次，不可逆时保留原几何并取消新连线', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);
    const a = addConnectableNode(graph, 'a', 0, 0);
    addConnectableNode(graph, 'b', 100, 100);
    const layer = app.getLayer('default')!;
    layer.translate(10, 30);
    layer.scale(2, 1);
    app.render();
    dragConnect(app, a.children[0], 60, 55, 260, 155);
    const shape = plugin.getConnections()[0].line.shape as LineShape;
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([25, 25, 125, 125]);

    layer.scale(0, 1);
    app.render();
    plugin.syncConnections();
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([25, 25, 125, 125]);
    const cancel = vi.fn();
    app.bus.on('connect:cancel', cancel);
    dragConnect(app, a.children[0], 10, 55, 10, 155);
    expect(cancel).toHaveBeenCalledOnce();
    expect(plugin.getConnections()).toHaveLength(1);
    expect(app.interaction.isLockedByOther('pointer-exclusive', 'drag')).toBe(false);
    app.dispose();
  });

  it.each([true, false])('JSON 往返后重绑端口，Graph 先安装 = %s', (graphFirst) => {
    const plugin = connectPlugin();
    const { app, graph } = createGraphApp(graphFirst ? undefined : plugin);
    if (graphFirst) app.use(plugin);
    const a = graph.add('port-node', { id: 'a', x: 0, y: 0, width: 50, height: 50 });
    graph.add('port-node', { id: 'b', x: 200, y: 100, width: 50, height: 50 });
    app.render();
    dragConnect(app, a.group.children[2], 50, 25, 200, 125);
    const [old] = plugin.getConnections();
    const json = JSON.parse(JSON.stringify(app.toJSON()));
    app.clear();
    app.restoreFromJSON(json);
    app.render();
    const [record] = plugin.getConnections();
    expect(record.id).toBe(old.id);
    expect(record.line).not.toBe(old.line);
    expect(record.line.parent).toBe(app.getLayer('default'));
    expect(record.source).toBe(graph.get('a')!.group.children[2]);
    expect(record.target).toBe(graph.get('b')!.group.children[1]);
    graph.get('a')!.update({ width: 70 });
    app.render();
    plugin.syncConnections();
    expect(record.source).toBe(graph.get('a')!.group.children[2]);
    expect((record.line.shape as LineShape).x1).toBe(70);
    expect(plugin.removeConnection(old.id)).toBe(true);
    expect(record.line.parent).toBeNull();
    app.dispose();
  });

  it('具名端口与其他元素重名、端口顺序发生变化，仍指向正确元素的原端口', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);
    let reverse = false;
    graph.register(
      'named',
      createNode({
        render: ({ group }) => {
          for (const name of reverse ? ['b', 'other'] : ['other', 'b']) {
            const port = Node.create('circle');
            port.setName(name);
            port.shape.from(name === 'b' ? 50 : 0, 25, 5);
            group.add(port);
          }
        },
        traits: { connectable: (group) => group.children },
      }),
    );
    const a = graph.add('named', { id: 'a', x: 0, y: 0 });
    addConnectableNode(graph, 'b', 200, 100);
    app.render();
    dragConnect(app, a.group.children[1], 50, 25, 225, 125);
    const snapshot = app.toJSON();
    reverse = true;
    app.restoreFromJSON(snapshot);
    expect(plugin.getConnections()[0].source).toBe(graph.get('a')!.group.find('b'));
    app.dispose();
  });

  it('旧快照没有稳定标识，保留静态线，不能误绑或删除普通线', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);
    const a = addConnectableNode(graph, 'a', 0, 0);
    addConnectableNode(graph, 'b', 100, 100);
    app.render();
    dragConnect(app, a.children[0], 25, 25, 125, 125);
    const [old] = plugin.getConnections();
    old.line.setName('');
    const snapshot = app.toJSON();
    snapshot.plugins!.connect = { connections: [{ id: old.id, sourceUid: old.source.uid, targetUid: old.target.uid }] };
    app.restoreFromJSON(snapshot);
    expect(plugin.getConnections()).toHaveLength(0);
    expect(plugin.removeConnection(old.id)).toBe(false);
    expect(
      app
        .getLayer('default')!
        .getQueue()
        .filter((n) => n.shapeType === 'line'),
    ).toHaveLength(1);
    app.dispose();
  });

  it.each(['pointercancel', 'blur', 'restore'])('%s 时放弃预览，松开指针不会向新场景连线', (action) => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);
    const a = addConnectableNode(graph, 'a', 0, 0);
    addConnectableNode(graph, 'b', 100, 100);
    app.render();
    app.scene.emit('pointerdown', createSimEvent('pointerdown', a.children[0], { worldX: 25, worldY: 25 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', a.children[0], { worldX: 125, worldY: 125 }));
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 42 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 42 }));
    expect(plugin.isConnecting()).toBe(true);
    if (action === 'restore') app.restoreFromJSON(app.toJSON());
    else window.dispatchEvent(action === 'blur' ? new FocusEvent(action) : new PointerEvent(action));
    expect(plugin.isConnecting()).toBe(false);
    expect(app.interaction.isLockedByOther('pointer-exclusive', 'drag')).toBe(false);
    expect(app.getLayer('selection')!.find('connect-preview-line')!.display).toBe(false);
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getConnections()).toHaveLength(0);
    app.dispose();
  });
});

// ════════════════════════════════════════════════════════════
//  idle 悬停光标
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — idle 悬停光标', () => {
  it('悬停到可连接端口 → crosshair；移到空白 → 还原；重复移动不重复设', () => {
    const { app, graph, container } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    const wrapper = container.firstElementChild as HTMLDivElement;
    const child = group.children[0];
    const setCursor = vi.spyOn(app, 'setCursor');

    // 1) 悬停到可连接节点 → 换成 crosshair
    app.scene.emit('pointermove', createSimEvent('pointermove', child, { worldX: 125, worldY: 125 }));
    expect(wrapper.style.cursor).toBe('crosshair');
    expect(setCursor).toHaveBeenCalledOnce();

    // 2) 还在同一个端口上移动 → 不重复设光标（否则每次 mousemove 都写一次 style）
    app.scene.emit('pointermove', createSimEvent('pointermove', child, { worldX: 126, worldY: 126 }));
    expect(setCursor).toHaveBeenCalledOnce();

    // 3) 移到空白（target = scene）→ 还原
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { worldX: 400, worldY: 300 }));
    expect(wrapper.style.cursor).toBe('');

    // 4) 空白区域重复移动 → 不重复 reset
    const reset = vi.spyOn(app, 'resetCursor');
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { worldX: 401, worldY: 301 }));
    expect(reset).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════
//  解析不到端点
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — 解析不到端点', () => {
  it('pointerdown 落在 scene 本身上 → 不开始连线', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);
    addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { worldX: 400, worldY: 300 }));

    expect(plugin.isConnecting()).toBe(false);
    // 也没白占通道锁
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
  });

  it('没装 graph-plugin → 不开始连线', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const rect = Node.create('rect', { fill: '#fff' });
    rect.shape.from(0, 0, 50, 50);
    app.scene.add(rect);
    app.render();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', rect, { worldX: 25, worldY: 25 }));

    expect(plugin.isConnecting()).toBe(false);
  });

  it('普通节点（不在 graph 里）→ 不开始连线', () => {
    const { app } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const rect = Node.create('rect', { fill: '#fff' });
    rect.shape.from(0, 0, 50, 50);
    app.scene.add(rect);
    app.render();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', rect, { worldX: 25, worldY: 25 }));

    expect(plugin.isConnecting()).toBe(false);
  });

  it('PortResolver 节点上按到端口以外的子节点 → 不开始连线', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    graph.add('port-node', { id: 'p1', x: 0, y: 0, width: 50, height: 50 });
    app.render();

    // children[0] 是背景矩形，两个端口在它之后；按背景属于「节点可连但这里不是端口」
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const group = (graph as any).get('p1').group as Graphics;
    const background = group.children[0];

    app.scene.emit('pointerdown', createSimEvent('pointerdown', background, { worldX: 25, worldY: 25 }));

    expect(plugin.isConnecting()).toBe(false);
  });

  it('trait 查询期间通道被更高优先级插件占走 → acquire 失败，不进入连线', () => {
    // isLockedByOther() 只是早退优化；真正的判定是 acquire()。这里让 trait 提供者
    // 在查询期间把通道占走，验证 acquire 失败时不会带着「没有锁的连线状态」往下跑
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    app.interaction.register('grabby', { channels: ['pointer-exclusive'], priority: 99 });
    app.interaction.registerTraitProvider('grabby', () => {
      app.interaction.acquire('pointer-exclusive', 'grabby');
      return {};
    });

    app.scene.emit('pointerdown', createSimEvent('pointerdown', group.children[0], { worldX: 125, worldY: 125 }));

    expect(plugin.isConnecting()).toBe(false);
    expect(plugin.getSource()).toBeNull();
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('grabby');
  });
});

// ════════════════════════════════════════════════════════════
//  锚点兜底
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — 锚点兜底', () => {
  it('元素没有 Node 子节点时，用世界矩阵的平移当锚点', () => {
    const { app, graph } = createGraphApp();

    // 只有子 Group、没有 Node：合并 bbox 那条路走不下去，必须能退到世界矩阵
    const EmptyNode = createNode({
      render: (ctx) => {
        const inner = new Group();
        inner.setName('inner');
        ctx.group.add(inner);
      },
      traits: { connectable: true },
    });
    graph.register('empty', EmptyNode);

    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    graph.add('empty', { id: 'e1', x: 300, y: 200, width: 40, height: 40 });
    graph.add('empty', { id: 'e2', x: 420, y: 200, width: 40, height: 40 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const group = (graph as any).get('e1').group as Graphics;
    const [ax, ay] = [group.worldMatrix[4], group.worldMatrix[5]];
    expect(Number.isFinite(ax)).toBe(true);

    app.scene.emit('pointerdown', createSimEvent('pointerdown', group, { worldX: ax, worldY: ay }));
    expect(plugin.isConnecting()).toBe(true);

    app.scene.emit('pointermove', createSimEvent('pointermove', group, { worldX: 420, worldY: 200 }));
    window.dispatchEvent(new PointerEvent('pointerup'));

    // 锚点取自 worldMatrix：两端都是元素的位置（300, 200）→（420, 200），而不是 (0, 0)
    const [record] = plugin.getConnections();
    expect(record).toBeDefined();
    const shape = record.line.shape as LineShape;
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([300, 200, 420, 200]);
  });
});

// ════════════════════════════════════════════════════════════
//  重复边
// ════════════════════════════════════════════════════════════

const MockEdge = {
  __element_def__: true as const,
  role: 'edge' as const,
  render: () => {},
};

describe('ConnectPlugin — 重复边', () => {
  it('同一对端口再连一次：不新增边，也不残留 connecting 状态', () => {
    const { app, graph } = createGraphApp();
    graph.register('edge', MockEdge);
    const plugin = connectPlugin({ edgeType: 'edge', snapRadius: 100 });
    app.use(plugin);

    graph.add('port-node', { id: 'node-A', x: 0, y: 0, width: 50, height: 50 });
    graph.add('port-node', { id: 'node-B', x: 200, y: 200, width: 50, height: 50 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elA = (graph as any).get('node-A');
    const portA = elA.group.children.find((c: Graphics) => c.data?.side === 'right') as Graphics;

    dragConnect(app, portA, 50, 25, 200, 225);
    expect(graph.getEdges()).toHaveLength(1);

    // 同样的两端再连一次：端口 data 一致，视为重复
    const cancel = vi.fn();
    const complete = vi.fn();
    app.bus.on('connect:cancel', cancel);
    app.bus.on('connect:complete', complete);
    dragConnect(app, portA, 50, 25, 200, 225);
    expect(cancel).toHaveBeenCalledExactlyOnceWith({ source: portA });
    expect(complete).not.toHaveBeenCalled();
    expect(graph.getEdges()).toHaveLength(1);
    expect(plugin.isConnecting()).toBe(false);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
  });

  it('反向连接不算重复（边是有向的）', () => {
    const { app, graph } = createGraphApp();
    graph.register('edge', MockEdge);
    const plugin = connectPlugin({ edgeType: 'edge', snapRadius: 100 });
    app.use(plugin);

    graph.add('port-node', { id: 'node-A', x: 0, y: 0, width: 50, height: 50 });
    graph.add('port-node', { id: 'node-B', x: 200, y: 200, width: 50, height: 50 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elA = (graph as any).get('node-A');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elB = (graph as any).get('node-B');
    const rightOfA = elA.group.children.find((c: Graphics) => c.data?.side === 'right') as Graphics;
    const leftOfB = elB.group.children.find((c: Graphics) => c.data?.side === 'left') as Graphics;

    dragConnect(app, rightOfA, 50, 25, 200, 225);
    expect(graph.getEdges()).toHaveLength(1);

    dragConnect(app, leftOfB, 200, 225, 50, 25);
    expect(graph.getEdges()).toHaveLength(2);
  });

  it('两端都没有端口信息时按节点 ID 判重', () => {
    const { app, graph } = createGraphApp();
    graph.register('edge', MockEdge);
    const plugin = connectPlugin({ edgeType: 'edge', snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    dragConnect(app, src.children[0], 25, 25, 125, 125);
    expect(graph.getEdges()).toHaveLength(1);

    dragConnect(app, src.children[0], 25, 25, 125, 125);
    expect(graph.getEdges()).toHaveLength(1);
  });

  it('扫描可连接元素时跳过不可连接与 Display 关掉的', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    // 不可连接的节点也在场景里，扫描时必须整过来
    graph.add('plain', { id: 'p1', x: 300, y: 300, width: 50, height: 50 });
    // 可连接但隐藏的节点：不参与吸附
    const hidden = addConnectableNode(graph, 'n3', 20, 20, 10, 10);
    hidden.setDisplay(false);
    app.render();

    dragConnect(app, src.children[0], 25, 25, 125, 125);

    // 吸附到的仍然只有 n2
    expect(plugin.getConnections()).toHaveLength(1);
    expect(plugin.getConnections()[0].target).not.toBe(hidden);
  });

  it('端口按有效可见性吸附，允许子节点覆盖父组的 visible', ({ onTestFinished }) => {
    const { app, graph } = createGraphApp();
    onTestFinished(() => app.dispose());
    const plugin = connectPlugin();
    app.use(plugin);
    const src = addConnectableNode(graph, 'a', 0, 0);
    const { group } = graph.add('port-node', { id: 'b', x: 200, y: 0, width: 50, height: 50 });
    const left = group.children.find((child) => child.data.side === 'left')!;
    app.render();
    group.setVisible(false);
    dragConnect(app, src.children[0], 25, 25, 200, 25);
    expect(plugin.getConnections()).toHaveLength(0);
    left.setVisible(true);
    dragConnect(app, src.children[0], 25, 25, 200, 25);
    expect(plugin.getConnections()[0].target).toBe(left);
  });

  it('隐藏的端口不参与吸附', () => {
    const { app, graph } = createGraphApp();
    // 半径只够到左端口（50px）：右边那个端口在 50 以外，不会把结论揎尖
    const plugin = connectPlugin({ snapRadius: 40 });
    app.use(plugin);

    graph.add('port-node', { id: 'node-A', x: 0, y: 0, width: 50, height: 50 });
    graph.add('port-node', { id: 'node-B', x: 200, y: 200, width: 50, height: 50 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elA = (graph as any).get('node-A');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elB = (graph as any).get('node-B');
    const portA = elA.group.children.find((c: Graphics) => c.data?.side === 'right') as Graphics;
    const leftOfB = elB.group.children.find((c: Graphics) => c.data?.side === 'left') as Graphics;
    leftOfB.setDisplay(false);

    // 目标端口隐藏 → 扫不到可吸附目标，松手就是取消
    dragConnect(app, portA, 50, 25, 200, 225);
    expect(plugin.getConnections()).toHaveLength(0);

    // 端口重新显出来 → 同一个动作就能连上，而且吸到的正是它
    leftOfB.setDisplay(true);
    dragConnect(app, portA, 50, 25, 200, 225);
    expect(plugin.getConnections()).toHaveLength(1);
    expect(plugin.getConnections()[0].target).toBe(leftOfB);
  });

  it('只有一端带端口 data 时，边的 data 也只带那一端', () => {
    const { app, graph } = createGraphApp();
    graph.register('edge', MockEdge);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const addSpy = vi.spyOn(graph as any, 'add');

    const plugin = connectPlugin({ edgeType: 'edge', snapRadius: 100 });
    app.use(plugin);

    graph.add('port-node', { id: 'node-A', x: 0, y: 0, width: 50, height: 50 });
    addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elA = (graph as any).get('node-A');
    const portA = elA.group.children.find((c: Graphics) => c.data?.side === 'right') as Graphics;

    dragConnect(app, portA, 50, 25, 225, 225);

    const edgeCall = addSpy.mock.calls.find((c: unknown[]) => c[0] === 'edge');
    expect(edgeCall).toBeDefined();
    const data = edgeCall![1] as Record<string, unknown>;
    expect(data.source).toBe('node-A');
    expect(data.target).toBe('n2');
    expect(data.sourcePort).toEqual({ role: 'port', side: 'right' });
    // 目标端是 connectable:true 的整个元素，没有端口 data，就不该凭空写一个 {} 进去
    expect('targetPort' in data).toBe(false);

    // 再来一次：源有端口、目标没端口，也是重复
    dragConnect(app, portA, 50, 25, 225, 225);
    expect(graph.getEdges()).toHaveLength(1);
  });

  it('只有目标端带端口 data 时，反向重复也能判出来', () => {
    // 与上一条镜像：源是 connectable:true 的元素（无端口 data），目标是端口。
    // 判重时两侧的「没有端口信息」都得当成 null 比，而不是各自什么都不比
    const { app, graph } = createGraphApp();
    graph.register('edge', MockEdge);
    const plugin = connectPlugin({ edgeType: 'edge', snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    graph.add('port-node', { id: 'node-B', x: 200, y: 200, width: 50, height: 50 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const elB = (graph as any).get('node-B');
    const leftOfB = elB.group.children.find((c: Graphics) => c.data?.side === 'left') as Graphics;

    dragConnect(app, src.children[0], 25, 25, 200, 225);
    expect(graph.getEdges()).toHaveLength(1);
    expect(graph.getEdges()[0].data.source).toBe('n1');
    expect(graph.getEdges()[0].data.target).toBe('node-B');
    expect('sourcePort' in graph.getEdges()[0].data).toBe(false);
    expect((graph.getEdges()[0].data as unknown as Record<string, unknown>).targetPort).toEqual({ role: 'port', side: 'left' });

    dragConnect(app, src.children[0], 25, 25, 200, 225);
    expect(graph.getEdges()).toHaveLength(1);
    expect(leftOfB).toBeDefined();
  });
});

// ════════════════════════════════════════════════════════════
//  锚点：合并子节点 / 无子节点
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — 锚点几何', () => {
  it('多个子节点时取并集中心', () => {
    const { app, graph } = createGraphApp();

    // 三个矩形错开：第二个拉大右边与下边，第三个落在并集内部（不改变边界）；
    // 再塞一根竖线（宽 0）——包围盒为空的子节点不该把锚点拉到无穷远
    const MultiNode = createNode({
      render: (ctx) => {
        const a = Node.create('rect');
        a.shape.from(0, 0, 10, 10);
        ctx.group.add(a);
        const b = Node.create('rect');
        b.shape.from(50, 50, 10, 10);
        ctx.group.add(b);
        const c = Node.create('rect');
        c.shape.from(20, 20, 5, 5);
        ctx.group.add(c);
        const divider = Node.create('line');
        divider.shape.from(100, 0, 100, 100);
        ctx.group.add(divider);
      },
      traits: { connectable: true },
    });
    graph.register('multi', MultiNode);

    const plugin = connectPlugin({ snapRadius: 200 });
    app.use(plugin);

    graph.add('multi', { id: 'm1', x: 200, y: 100, width: 60, height: 60 });
    graph.add('multi', { id: 'm2', x: 400, y: 100, width: 60, height: 60 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m1 = (graph as any).get('m1').group as Graphics;

    // 并集是 200,100 – 260,160，中心 (230, 130)
    app.scene.emit('pointerdown', createSimEvent('pointerdown', m1, { worldX: 230, worldY: 130 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', m1, { worldX: 430, worldY: 130 }));
    window.dispatchEvent(new PointerEvent('pointerup'));

    const [record] = plugin.getConnections();
    const shape = record.line.shape as LineShape;
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([230, 130, 430, 130]);
  });

  it('一个子节点都没有时用世界矩阵的平移', () => {
    const { app, graph } = createGraphApp();

    const BlankNode = createNode({ render: () => {}, traits: { connectable: true } });
    graph.register('blank', BlankNode);

    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    graph.add('blank', { id: 'b1', x: 300, y: 200, width: 40, height: 40 });
    graph.add('blank', { id: 'b2', x: 420, y: 200, width: 40, height: 40 });
    app.render();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b1 = (graph as any).get('b1').group as Graphics;
    app.scene.emit('pointerdown', createSimEvent('pointerdown', b1, { worldX: 300, worldY: 200 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', b1, { worldX: 420, worldY: 200 }));
    window.dispatchEvent(new PointerEvent('pointerup'));

    const [record] = plugin.getConnections();
    const shape = record.line.shape as LineShape;
    expect([shape.x1, shape.y1, shape.x2, shape.y2]).toEqual([300, 200, 420, 200]);
  });
});

// ════════════════════════════════════════════════════════════
//  键位、光标与幂等
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — 键位、光标与幂等', () => {
  it('非 Escape 键不取消连线', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin();
    app.use(plugin);

    const group = addConnectableNode(graph, 'n1', 100, 100, 50, 50);
    app.render();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', group.children[0], { worldX: 125, worldY: 125 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(plugin.isConnecting()).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(plugin.isConnecting()).toBe(false);
  });

  it('吸附目标丢掉后光标回到 crosshair', () => {
    const { app, graph, container } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 50 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 200, 200, 50, 50);
    app.render();

    const wrapper = container.firstElementChild as HTMLDivElement;

    // 拖到目标附近 → 吸附，光标变 cell
    app.scene.emit('pointerdown', createSimEvent('pointerdown', src.children[0], { worldX: 25, worldY: 25 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', src.children[0], { worldX: 220, worldY: 220 }));
    expect(wrapper.style.cursor).toBe('cell');

    // 拖回空白 → 没吸附目标，光标回到插件自己的形状
    app.scene.emit('pointermove', createSimEvent('pointermove', src.children[0], { worldX: 120, worldY: 120 }));
    expect(wrapper.style.cursor).toBe('crosshair');
  });

  it('resize() 是空实现（重绘不需要重算任何东西）', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);

    expect(() => plugin.resize?.(1200, 800)).not.toThrow();
  });

  it('dispose() 可重复调用', () => {
    const { app } = createApp();
    const plugin = connectPlugin();
    app.use(plugin);

    plugin.dispose();
    expect(() => plugin.dispose()).not.toThrow();
  });

  it('dispose() 时线已被外部摘掉也不报错', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    dragConnect(app, src.children[0], 25, 25, 125, 125);
    const [record] = plugin.getConnections();

    // 外部把线拿走了（如调了 scene.clear()），dispose 不能再 parent.remove 一次
    record.line.parent!.remove(record.line);
    expect(() => plugin.dispose()).not.toThrow();
  });

  it('removeConnection() 在线已被外部摘掉时只删记录', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    dragConnect(app, src.children[0], 25, 25, 125, 125);
    const [record] = plugin.getConnections();
    record.line.parent!.remove(record.line);

    const spy = vi.spyOn(app, 'requestRender');
    expect(plugin.removeConnection(record.id)).toBe(true);
    expect(plugin.getConnections()).toHaveLength(0);
    expect(spy).toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════
//  覆盖层被清空后的自愈
// ════════════════════════════════════════════════════════════

describe('ConnectPlugin — 覆盖层被清空之后', () => {
  it('app.clear() 之后下一次连接把预览线重新挂回层上', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const layer = app.getLayer('selection')!;
    expect(layer.find('connect-preview-line')).toBeTruthy();

    app.clear();
    // 清空之后预览线没了——它只在 install 时挂一次，之后只改 shape / display
    expect(layer.find('connect-preview-line')).toBeFalsy();

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', src.children[0], { worldX: 25, worldY: 25 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', src.children[0], { worldX: 60, worldY: 60 }));

    const line = layer.find('connect-preview-line') as Node | undefined;
    // 不自愈的话这里会是 undefined：手在动、屏幕上什么都没有，也不报错
    expect(line).toBeTruthy();
    expect(line!.parent).toBe(layer);
    expect(line!.display).toBe(true);
  });

  it('app.clear() 之后纯引擎模式的连接记录一并清掉', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    addConnectableNode(graph, 'n2', 100, 100, 50, 50);
    app.render();
    dragConnect(app, src.children[0], 25, 25, 125, 125);

    const [record] = plugin.getConnections();
    expect(record).toBeTruthy();

    app.clear();

    // 线指向的元素已经不在场景里了，记录留着只会是一条指向空处的线
    expect(plugin.getConnections()).toHaveLength(0);
    expect(record.line.parent).toBeNull();
  });

  it('别的插件把这一层清空时，下一次连接同样能自愈', () => {
    const { app, graph } = createGraphApp();
    const plugin = connectPlugin({ snapRadius: 100 });
    app.use(plugin);

    const layer = app.getLayer('selection')!;
    // 模拟「同层里有人 removeChildren()」：不走 App.clear()，插件收不到任何回调
    layer.removeChildren();

    const src = addConnectableNode(graph, 'n1', 0, 0, 50, 50);
    app.render();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', src.children[0], { worldX: 25, worldY: 25 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', src.children[0], { worldX: 60, worldY: 60 }));

    const line = layer.find('connect-preview-line') as Node | undefined;
    expect(line).toBeTruthy();
    expect(line!.display).toBe(true);
  });
});
