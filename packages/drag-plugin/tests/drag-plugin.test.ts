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

import { dragPlugin, DragPlugin, applyConstraint, constrainDelta, snapToGrid, clampToBounds } from '../src/main';
import { App, Node, Group, SimulatedEvent, Graphics } from '@weiliang0121/rendx-engine';
import { graphPlugin, createNode, createEdge } from '@weiliang0121/rendx-graph-plugin';

import type { DragStartEvent, DragMoveEvent, DragEndEvent } from '../src/main';

// ── 测试工具 ──

function createApp() {
  const container = document.createElement('div');
  const app = new App({ width: 600, height: 400 });
  app.mount(container);
  return { app, container };
}

function createSimEvent(type: string, target: Graphics, opts?: { worldX?: number; worldY?: number; offsetX?: number; offsetY?: number }) {
  const native = new PointerEvent(type);
  const event = new SimulatedEvent(type, target, native);
  event.worldX = opts?.worldX ?? 0;
  event.worldY = opts?.worldY ?? 0;
  event.offsetX = opts?.offsetX ?? event.worldX;
  event.offsetY = opts?.offsetY ?? event.worldY;
  return event;
}

// ════════════════════════════════════════════════════════════
//  Constraint 工具函数测试
// ════════════════════════════════════════════════════════════

describe('constraint utilities', () => {
  describe('constrainDelta', () => {
    it('should return original delta when no constraint', () => {
      expect(constrainDelta(10, 20, undefined)).toEqual([10, 20]);
    });

    it('should lock y axis when axis=x', () => {
      expect(constrainDelta(10, 20, { axis: 'x' })).toEqual([10, 0]);
    });

    it('should lock x axis when axis=y', () => {
      expect(constrainDelta(10, 20, { axis: 'y' })).toEqual([0, 20]);
    });

    it('should allow both axes when axis=both', () => {
      expect(constrainDelta(10, 20, { axis: 'both' })).toEqual([10, 20]);
    });
  });

  describe('snapToGrid', () => {
    it('should return original position when no grid', () => {
      expect(snapToGrid(13, 17, undefined)).toEqual([13, 17]);
    });

    it('should snap to uniform grid', () => {
      expect(snapToGrid(13, 17, { grid: 10 })).toEqual([10, 20]);
    });

    it('should snap to asymmetric grid', () => {
      expect(snapToGrid(13, 17, { grid: [5, 10] })).toEqual([15, 20]);
    });
  });

  describe('clampToBounds', () => {
    it('should return original position when no bounds', () => {
      expect(clampToBounds(-10, 500, undefined)).toEqual([-10, 500]);
    });

    it('should clamp to min bounds', () => {
      expect(clampToBounds(-10, -20, { bounds: { minX: 0, minY: 0 } })).toEqual([0, 0]);
    });

    it('should clamp to max bounds', () => {
      expect(clampToBounds(900, 500, { bounds: { maxX: 800, maxY: 400 } })).toEqual([800, 400]);
    });
  });

  describe('applyConstraint (composite)', () => {
    it('should apply axis + grid + bounds in order', () => {
      const [x, y] = applyConstraint(
        100, // startX
        100, // startY
        55, // totalDx
        30, // totalDy
        {
          axis: 'x', // lock Y → dy=0
          grid: 20, // snap → round(155/20)*20 = 160
          bounds: { maxX: 150 }, // clamp → 150
        },
      );
      expect(x).toBe(150);
      expect(y).toBe(100); // locked to start Y, grid(100/20)=100, no clamp needed
    });
  });
});

// ════════════════════════════════════════════════════════════
//  DragPlugin 基础测试
// ════════════════════════════════════════════════════════════

describe('DragPlugin', () => {
  it('should create with factory function', () => {
    const plugin = dragPlugin();
    expect(plugin).toBeInstanceOf(DragPlugin);
    expect(plugin.name).toBe('drag');
  });

  it('should install and register state', () => {
    const { app } = createApp();
    const plugin = dragPlugin();
    app.use(plugin);

    expect(app.getState('drag:dragging')).toBe(false);
    expect(app.getState('drag:targets')).toEqual([]);
  });

  it('should not duplicate install', () => {
    const { app } = createApp();
    const p1 = dragPlugin();
    const p2 = dragPlugin();
    app.use(p1);
    // second install should be ignored (same name)
    app.use(p2);
    expect(app.getPlugin('drag')).toBe(p1);
  });

  it('should report isDragging false initially', () => {
    const { app } = createApp();
    const plugin = dragPlugin();
    app.use(plugin);
    expect(plugin.isDragging()).toBe(false);
    expect(plugin.getTargets()).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════
//  拖拽流程测试（纯 engine 场景）
// ════════════════════════════════════════════════════════════

describe('drag flow — pure engine', () => {
  let app: App;
  let plugin: DragPlugin;
  let node: Node;

  beforeEach(() => {
    const res = createApp();
    app = res.app;

    node = Node.create('rect', { fill: '#f00' });
    node.shape.from(100, 100, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    plugin = dragPlugin();
    app.use(plugin);
  });

  it('should not start drag if move below threshold', () => {
    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    // pointerdown
    const down = createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 });
    app.scene.emit('pointerdown', down);

    // small move (< 3px)
    const move = createSimEvent('pointermove', node, { worldX: 121, worldY: 121 });
    app.scene.emit('pointermove', move);

    expect(startSpy).not.toHaveBeenCalled();
    expect(plugin.isDragging()).toBe(false);
  });

  it('should start drag when move exceeds threshold', () => {
    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 130, worldY: 130 });
    app.scene.emit('pointermove', move);

    expect(startSpy).toHaveBeenCalled();
    expect(plugin.isDragging()).toBe(true);

    const payload = startSpy.mock.calls[0][0] as DragStartEvent;
    expect(payload.targets).toHaveLength(1);
    expect(payload.origin).toEqual([120, 120]);
  });

  it('should move node during drag (translate)', () => {
    const down = createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 });
    app.scene.emit('pointerdown', down);

    // exceed threshold
    const move1 = createSimEvent('pointermove', node, { worldX: 130, worldY: 130 });
    app.scene.emit('pointermove', move1);

    // drag to new position
    const move2 = createSimEvent('pointermove', node, { worldX: 150, worldY: 160 });
    app.scene.emit('pointermove', move2);

    // node should have moved by totalDelta (30, 40) from initial (100, 100)
    expect(node.translation[0]).toBe(130);
    expect(node.translation[1]).toBe(140);
  });

  it('should emit drag:move events', () => {
    const moveSpy = vi.fn();
    app.bus.on('drag:move', moveSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move1 = createSimEvent('pointermove', node, { worldX: 110, worldY: 110 });
    app.scene.emit('pointermove', move1);

    const move2 = createSimEvent('pointermove', node, { worldX: 120, worldY: 130 });
    app.scene.emit('pointermove', move2);

    // First call is from the threshold-crossing move, second from move2
    expect(moveSpy).toHaveBeenCalledTimes(2);

    const lastPayload = moveSpy.mock.calls[1][0] as DragMoveEvent;
    expect(lastPayload.totalDelta).toEqual([20, 30]);
  });

  it('should emit drag:end on pointerup', () => {
    const endSpy = vi.fn();
    app.bus.on('drag:end', endSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 120, worldY: 130 });
    app.scene.emit('pointermove', move);

    // pointerup on window
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(endSpy).toHaveBeenCalled();
    expect(plugin.isDragging()).toBe(false);

    const payload = endSpy.mock.calls[0][0] as DragEndEvent;
    expect(payload.startPositions).toHaveLength(1);
    expect(payload.endPositions).toHaveLength(1);
    expect(payload.startPositions[0].x).toBe(100);
    expect(payload.startPositions[0].y).toBe(100);
  });

  it('should cancel drag and rollback on Escape', () => {
    const cancelSpy = vi.fn();
    app.bus.on('drag:cancel', cancelSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 150, worldY: 150 });
    app.scene.emit('pointermove', move);

    expect(plugin.isDragging()).toBe(true);

    // Escape
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(cancelSpy).toHaveBeenCalled();
    expect(plugin.isDragging()).toBe(false);

    // Position should be rolled back
    expect(node.translation[0]).toBe(100);
    expect(node.translation[1]).toBe(100);
  });

  it.each(['pointercancel', 'blur'])('%s 回滚拖拽并释放互斥锁，也能丢弃尚未达到阈值的手势', (type) => {
    const interrupt = () => window.dispatchEvent(type === 'blur' ? new FocusEvent(type) : new PointerEvent(type));
    const move = () => app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 30 }));
    app.scene.emit('pointerdown', createSimEvent('pointerdown', node));
    interrupt();
    move();
    expect(plugin.getTargets()).toHaveLength(0);

    app.scene.emit('pointerdown', createSimEvent('pointerdown', node));
    move();
    expect(node.translation[0]).toBe(130);
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 42 }));
    expect(plugin.isDragging()).toBe(true);
    interrupt();
    expect(node.translation[0]).toBe(100);
    expect(app.getState('drag:dragging')).toBe(false);
    expect(app.getState('drag:targets')).toEqual([]);
    expect(app.interaction.isLockedByOther('pointer-exclusive', 'selection')).toBe(false);
    app.dispose();
  });

  it('should cancel programmatically via cancel()', () => {
    const cancelSpy = vi.fn();
    app.bus.on('drag:cancel', cancelSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 150, worldY: 150 });
    app.scene.emit('pointermove', move);

    plugin.cancel();

    expect(cancelSpy).toHaveBeenCalled();
    expect(node.translation[0]).toBe(100);
    expect(node.translation[1]).toBe(100);
  });

  it('should not drag scene itself', () => {
    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    const down = createSimEvent('pointerdown', app.scene, { worldX: 10, worldY: 10 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', app.scene, { worldX: 50, worldY: 50 });
    app.scene.emit('pointermove', move);

    expect(startSpy).not.toHaveBeenCalled();
  });

  it('should reset state on pointerup without exceeding threshold', () => {
    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    // pointerup without moving enough
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(plugin.isDragging()).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  hitDelegate + filter
// ════════════════════════════════════════════════════════════

describe('hitDelegate and filter', () => {
  it('should use hitDelegate to resolve drag target', () => {
    const { app } = createApp();
    const group = new Group();
    group.setName('my-group');
    const child = Node.create('rect', { fill: '#f00' });
    child.shape.from(0, 0, 50, 50);
    group.add(child);
    group.translate(100, 100);
    app.scene.add(group);

    const plugin = dragPlugin({
      hitDelegate: (target) => {
        // Map child → parent group
        if (target.parent && target.parent.type === 2) return target.parent;
        return target;
      },
    });
    app.use(plugin);

    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    // pointerdown on child
    const down = createSimEvent('pointerdown', child, { worldX: 110, worldY: 110 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', child, { worldX: 130, worldY: 130 });
    app.scene.emit('pointermove', move);

    expect(startSpy).toHaveBeenCalled();
    const payload = startSpy.mock.calls[0][0] as DragStartEvent;
    // Drag target should be the group, not the child
    expect(payload.targets[0]).toBe(group);
  });

  it('should reject drag when filter returns false', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    node.setClassName('no-drag');
    app.scene.add(node);

    const plugin = dragPlugin({
      filter: (target) => !target.hasClassName('no-drag'),
    });
    app.use(plugin);

    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 110, worldY: 110 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 130, worldY: 130 });
    app.scene.emit('pointermove', move);

    expect(startSpy).not.toHaveBeenCalled();
  });

  it('should reject drag when hitDelegate returns null', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const plugin = dragPlugin({
      hitDelegate: () => null, // reject all
    });
    app.use(plugin);

    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    const down = createSimEvent('pointerdown', node, { worldX: 110, worldY: 110 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 130, worldY: 130 });
    app.scene.emit('pointermove', move);

    expect(startSpy).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════
//  约束测试
// ════════════════════════════════════════════════════════════

describe('drag with constraints', () => {
  it('should lock axis=x (only horizontal)', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const plugin = dragPlugin({ constraint: { axis: 'x' } });
    app.use(plugin);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 150, worldY: 180 });
    app.scene.emit('pointermove', move);

    // X should move, Y should stay
    expect(node.translation[0]).toBe(150);
    expect(node.translation[1]).toBe(100);
  });

  it('should lock axis=y (only vertical)', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const plugin = dragPlugin({ constraint: { axis: 'y' } });
    app.use(plugin);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 150, worldY: 180 });
    app.scene.emit('pointermove', move);

    expect(node.translation[0]).toBe(100);
    expect(node.translation[1]).toBe(180);
  });

  it('should snap to grid', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const plugin = dragPlugin({ constraint: { grid: 20 } });
    app.use(plugin);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 113, worldY: 127 });
    app.scene.emit('pointermove', move);

    // 100 + 13 = 113, snap to 120; 100 + 27 = 127, snap to 120
    expect(node.translation[0]).toBe(120);
    expect(node.translation[1]).toBe(120);
  });

  it('should clamp to bounds', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const plugin = dragPlugin({ constraint: { bounds: { minX: 50, maxX: 200, minY: 50, maxY: 200 } } });
    app.use(plugin);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    // Try to drag beyond maxX/maxY
    const move = createSimEvent('pointermove', node, { worldX: 400, worldY: 400 });
    app.scene.emit('pointermove', move);

    expect(node.translation[0]).toBe(200);
    expect(node.translation[1]).toBe(200);
  });
});

// ════════════════════════════════════════════════════════════
//  applyPosition 自定义
// ════════════════════════════════════════════════════════════

describe('custom applyPosition', () => {
  it('should use custom applyPosition callback', () => {
    const { app } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const applyFn = vi.fn();
    const plugin = dragPlugin({ applyPosition: applyFn });
    app.use(plugin);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);

    const move = createSimEvent('pointermove', node, { worldX: 120, worldY: 130 });
    app.scene.emit('pointermove', move);

    expect(applyFn).toHaveBeenCalledWith(node, 120, 130, expect.any(Array));
  });
});

// ════════════════════════════════════════════════════════════
//  dispose
// ════════════════════════════════════════════════════════════

describe('dispose', () => {
  it('should clean up on dispose', () => {
    const { app } = createApp();
    const plugin = dragPlugin();
    app.use(plugin);

    // Start a drag
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);

    const down = createSimEvent('pointerdown', node, { worldX: 100, worldY: 100 });
    app.scene.emit('pointerdown', down);
    const move = createSimEvent('pointermove', node, { worldX: 120, worldY: 120 });
    app.scene.emit('pointermove', move);

    expect(plugin.isDragging()).toBe(true);

    plugin.dispose();

    expect(plugin.isDragging()).toBe(false);
  });

  it('resize() 是空实现（拖拽不缓存任何尺寸）', () => {
    const { app } = createApp();
    const plugin = dragPlugin();
    app.use(plugin);

    expect(() => plugin.resize(1200, 800)).not.toThrow();
  });
});

// ════════════════════════════════════════════════════════════
//  进入拖拽前的门禁
// ════════════════════════════════════════════════════════════

describe('drag — 进入拖拽前的门禁', () => {
  function setup() {
    const { app, container } = createApp();
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(100, 100, 50, 50);
    node.translate(100, 100);
    app.scene.add(node);
    const plugin = dragPlugin();
    app.use(plugin);
    return { app, container, node, plugin };
  }

  it('已在 pending 时再按一次不会改起点', () => {
    const { app, node, plugin } = setup();
    const startSpy = vi.fn();
    app.bus.on('drag:start', startSpy);

    app.scene.emit('pointerdown', createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 }));
    // 第二个 pointerdown 顶上来（多指 / 误触）：拖动集合与起点必须是第一次的
    app.scene.emit('pointerdown', createSimEvent('pointerdown', node, { worldX: 200, worldY: 200 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 130, worldY: 130 }));

    expect(plugin.isDragging()).toBe(true);
    expect((startSpy.mock.calls[0][0] as DragStartEvent).origin).toEqual([120, 120]);
  });

  it.each(['acquired', 'moving'])('拖拽被抢占时恢复起点，旧手势不再写入 (%s)', (stage) => {
    const { app, node, plugin } = setup();
    const cancel = vi.fn();
    const end = vi.fn();
    app.bus.on('drag:cancel', cancel);
    app.bus.on('drag:end', end);
    const { interaction } = app;
    interaction.register('chart', { priority: 25 });
    const preempt = () => interaction.acquire('pointer-exclusive', 'chart');
    if (stage === 'acquired') interaction.events.once('interaction:acquired', preempt);
    app.scene.emit('pointerdown', createSimEvent('pointerdown', node));
    app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 30 }));
    if (stage === 'moving') {
      expect(node.translation[0]).toBe(130);
      preempt();
      expect(cancel).toHaveBeenCalledOnce();
    }
    expect(plugin.isDragging()).toBe(false);
    expect(app.getState('drag:dragging')).toBe(false);
    expect(node.translation[0]).toBe(100);
    app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 60 }));
    window.dispatchEvent(new Event('pointerup'));
    expect(node.translation[0]).toBe(100);
    expect(end).not.toHaveBeenCalled();
    expect(interaction.getOwner('pointer-exclusive')).toBe('chart');
    app.dispose();
  });

  it('通道被更高优先级插件占着 → 不进入拖拽', () => {
    const { app, node, plugin } = setup();
    app.interaction.register('grabby', { channels: ['pointer-exclusive'], priority: 50 });
    app.interaction.acquire('pointer-exclusive', 'grabby');

    app.scene.emit('pointerdown', createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 150, worldY: 150 }));

    expect(plugin.isDragging()).toBe(false);
    expect(Array.from(node.translation)).toEqual([100, 100]);
  });

  it('起手后通道被抢走 → 放弃拖拽并回空闲（不能带着半截状态往下跑）', () => {
    const { app, container, node, plugin } = setup();

    // 先起手：此时通道还空着，插件进 pending
    app.scene.emit('pointerdown', createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 }));

    // 超过阈值之前，另一个更高优先级的插件抢了通道
    app.interaction.register('grabby', { channels: ['pointer-exclusive'], priority: 50 });
    app.interaction.acquire('pointer-exclusive', 'grabby');

    app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 150, worldY: 150 }));

    expect(plugin.isDragging()).toBe(false);
    expect(Array.from(node.translation)).toEqual([100, 100]);
    // 光标不能停在 grabbing 上
    const wrapper = container.firstElementChild as HTMLDivElement;
    expect(wrapper.style.cursor).not.toBe('grabbing');
  });

  it('元素声明 draggable:false → 拖不动', () => {
    const { app, node, plugin } = setup();
    app.interaction.registerTraitProvider('guard', (target) => (target === node ? { draggable: false } : null));

    app.scene.emit('pointerdown', createSimEvent('pointerdown', node, { worldX: 120, worldY: 120 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', node, { worldX: 150, worldY: 150 }));

    expect(plugin.isDragging()).toBe(false);
    expect(Array.from(node.translation)).toEqual([100, 100]);
  });
});

// ════════════════════════════════════════════════════════════
//  多选拖拽（selection 在场）
// ════════════════════════════════════════════════════════════

/** selection-plugin 的最小替身：只声明 state 与 refreshOverlay，不画 overlay */
function fakeSelection(refreshOverlay: () => void) {
  return {
    name: 'selection',
    state: [{ key: 'selection:selected', description: '选中列表', initial: [] as Graphics[] }],
    install() {},
    refreshOverlay,
  };
}

describe('drag — 多选拖拽', () => {
  function setup(filter?: (t: Graphics) => boolean) {
    const { app } = createApp();
    const refreshOverlay = vi.fn();
    app.use(fakeSelection(refreshOverlay));

    const a = Node.create('rect');
    a.shape.from(0, 0, 10, 10);
    a.translate(100, 100);
    app.scene.add(a);

    const b = Node.create('rect');
    b.shape.from(0, 0, 10, 10);
    b.translate(200, 200);
    app.scene.add(b);

    // 代表「选中集里不可拖的那类东西」（如 edge group）
    const locked = Node.create('rect');
    locked.shape.from(0, 0, 10, 10);
    locked.translate(300, 300);
    app.scene.add(locked);

    app.interaction.registerTraitProvider('graph', (target) => (target === locked ? { draggable: false } : null));

    const plugin = dragPlugin({ enableGroupDrag: true, filter });
    app.use(plugin);
    app.setState('selection:selected', [a, b, locked]);

    return { app, a, b, locked, plugin, refreshOverlay };
  }

  it('命中在选中集里 → 整组一起动，不可拖的成员被筛掉', () => {
    const { app, a, b, locked, refreshOverlay } = setup();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', a, { worldX: 105, worldY: 105 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', a, { worldX: 125, worldY: 115 }));

    // 两个可拖的一起走同样的增量
    expect(Array.from(a.translation)).toEqual([120, 110]);
    expect(Array.from(b.translation)).toEqual([220, 210]);
    // draggable:false 的那个原地不动
    expect(Array.from(locked.translation)).toEqual([300, 300]);
    // 拖动过程中要让 selection 的 overlay 跟上
    expect(refreshOverlay).toHaveBeenCalled();
  });

  it('filter 挡掉的成员不跟着动', () => {
    const { app, a, b } = setup((t) => t !== b);

    app.scene.emit('pointerdown', createSimEvent('pointerdown', a, { worldX: 105, worldY: 105 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', a, { worldX: 125, worldY: 115 }));

    expect(Array.from(a.translation)).toEqual([120, 110]);
    expect(Array.from(b.translation)).toEqual([200, 200]);
  });

  it('没装 selection（state 未声明）时只拖当前节点', () => {
    const { app } = createApp();
    const a = Node.create('rect');
    a.shape.from(0, 0, 10, 10);
    a.translate(100, 100);
    app.scene.add(a);

    const plugin = dragPlugin({ enableGroupDrag: true });
    app.use(plugin);

    expect(() => {
      app.scene.emit('pointerdown', createSimEvent('pointerdown', a, { worldX: 105, worldY: 105 }));
      app.scene.emit('pointermove', createSimEvent('pointermove', a, { worldX: 125, worldY: 115 }));
    }).not.toThrow();

    expect(Array.from(a.translation)).toEqual([120, 110]);
  });
});

// ════════════════════════════════════════════════════════════
//  graph 模式：位置优先读写 element data
// ════════════════════════════════════════════════════════════

describe('drag — graph 模式', () => {
  function setup() {
    const { app } = createApp();
    const graph = graphPlugin();
    app.use(graph);

    const Box = createNode({
      render: (ctx) => {
        const r = Node.create('rect');
        r.shape.from(0, 0, ctx.width, ctx.height);
        ctx.group.add(r);
      },
      traits: { draggable: true },
    });
    graph.register('node', Box);

    const refreshOverlay = vi.fn();
    app.use(fakeSelection(refreshOverlay));

    const plugin = dragPlugin();
    app.use(plugin);

    graph.add('node', { id: 'n1', x: 100, y: 100, width: 50, height: 50 });
    app.render();

    return { app, graph, plugin, refreshOverlay };
  }

  it.each(['clear', 'restore', 'replace'])('%s 同名节点后，旧手势不能移动或回滚新节点', (operation) => {
    const { app, graph, plugin } = setup();
    const snapshot = app.toJSON();
    const group = graph.get('n1')!.group;
    app.scene.emit('pointerdown', createSimEvent('pointerdown', group));
    app.scene.emit('pointermove', createSimEvent('pointermove', group, { worldX: 30 }));
    expect(graph.get('n1')!.data.x).toBe(130);
    if (operation === 'restore') {
      app.restoreFromJSON(snapshot);
      graph.get('n1')!.update({ x: 200 });
    } else {
      if (operation === 'clear') app.clear();
      else graph.remove('n1');
      graph.add('node', { id: 'n1', x: 200, y: 100, width: 50, height: 50 });
    }
    if (operation !== 'replace') expect(plugin.getTargets()).toHaveLength(0);
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { worldX: 40 }));
    expect(graph.get('n1')!.data.x).toBe(200);
    expect(app.getState('drag:dragging')).toBe(false);
    expect(app.interaction.isLockedByOther('pointer-exclusive', 'selection')).toBe(false);
    plugin.cancel();
    expect(graph.get('n1')!.data.x).toBe(200);
    app.dispose();
  });

  it('拖元素组：快照与写回都走 element data', () => {
    const { app, graph, refreshOverlay } = setup();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = (graph as any).get('n1');
    const group = el.group as Graphics;

    app.scene.emit('pointerdown', createSimEvent('pointerdown', group, { worldX: 125, worldY: 125 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', group, { worldX: 140, worldY: 130 }));

    // 写回的是 element data（不是只改 group.translate），依赖它的边才会跟着重算
    expect(el.data.x).toBe(115);
    expect(el.data.y).toBe(105);
    expect(refreshOverlay).toHaveBeenCalled();
  });

  it('拖无名叶子节点：找不到 element，退回 translation', () => {
    const { app, graph } = setup();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const leaf = (graph as any).get('n1').group.children[0] as Graphics;

    app.scene.emit('pointerdown', createSimEvent('pointerdown', leaf, { worldX: 125, worldY: 125 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', leaf, { worldX: 145, worldY: 135 }));

    expect(Array.from(leaf.translation)).toEqual([20, 10]);
  });

  it('元素 data 没有 x/y：退回 translation', () => {
    const { app, graph, plugin } = setup();
    graph.add('node', { id: 'n2', x: 10, y: 10 });
    app.render();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = (graph as any).get('n2');
    // 图形已经摆好（translate 是 10,10），但业务坐标没了：不能因此拖不动
    delete el.data.x;
    delete el.data.y;

    app.scene.emit('pointerdown', createSimEvent('pointerdown', el.group, { worldX: 10, worldY: 10 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', el.group, { worldX: 30, worldY: 20 }));

    expect(plugin.isDragging()).toBe(true);
    // 快照退回 translation（10,10）→ 加上增量 (20,10)；写回仍走 element.update，把 x/y 补上
    expect(el.data.x).toBe(30);
    expect(el.data.y).toBe(20);
    expect(Array.from(el.group.translation)).toEqual([30, 20]);
  });

  it('graph 把 edge 声明为 draggable:false → 拖不动', () => {
    const { app, graph, plugin } = setup();
    graph.register('edge', createEdge({ render: () => {} }));
    graph.add('edge', { id: 'e1', source: 'n1', target: 'n1' });
    app.render();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const edgeGroup = (graph as any).get('e1').group as Graphics;

    // 边的位置由 source/target 派生（positionDerived），拖它只会把线拖离两端
    app.scene.emit('pointerdown', createSimEvent('pointerdown', edgeGroup, { worldX: 10, worldY: 10 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', edgeGroup, { worldX: 30, worldY: 20 }));

    expect(plugin.isDragging()).toBe(false);
    expect(Array.from(edgeGroup.translation)).toEqual([0, 0]);
  });

  it('自定义的 edge 角色元素可以拖，但依旧不往 data 写 x/y', () => {
    const { app, graph, plugin } = setup();
    // 自定义类型：role 是 edge（位置由 source/target 派生）、但自己声明可拖
    graph.register('custom', createEdge({ render: () => {}, traits: { draggable: true } }));
    graph.add('custom', { id: 'c1', source: 'n1', target: 'n1' });
    app.render();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = (graph as any).get('c1');

    app.scene.emit('pointerdown', createSimEvent('pointerdown', el.group, { worldX: 10, worldY: 10 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', el.group, { worldX: 30, worldY: 20 }));

    expect(plugin.isDragging()).toBe(true);
    // 不是 node 角色：不往 data 里写 x/y，只动图形
    expect(el.data.x).toBeUndefined();
    expect(Array.from(el.group.translation)).toEqual([20, 10]);
  });
});

// ════════════════════════════════════════════════════════════
//  空闲状态下调 API / 网格单轴关闭
// ════════════════════════════════════════════════════════════

describe('drag — 空闲状态与单轴网格', () => {
  it('空闲时 dispose / cancel / Escape 都是安全的空操作', () => {
    const { app } = createApp();
    const plugin = dragPlugin();
    app.use(plugin);

    expect(() => plugin.cancel()).not.toThrow();
    expect(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))).not.toThrow();
    expect(() => plugin.dispose()).not.toThrow();
    expect(plugin.isDragging()).toBe(false);
  });

  it('grid 的某一轴给 0 表示那一轴不吸附', () => {
    // [10, 0]：横向按 10 对齐，纵向保持原值（0 = 关闭该轴，不是「每 0 像素」）
    expect(snapToGrid(13, 17, { grid: [10, 0] })).toEqual([10, 17]);
    expect(snapToGrid(13, 17, { grid: [0, 5] })).toEqual([13, 15]);
    expect(snapToGrid(13, 17, { grid: [10, 5] })).toEqual([10, 15]);
  });
});

// ════════════════════════════════════════════════════════════
//  多选拖拽的三种退路
// ════════════════════════════════════════════════════════════

describe('drag — 多选拖拽的退路', () => {
  function setup(options: { enableGroupDrag?: boolean; filter?: (t: Graphics) => boolean }, selected: 'all' | 'other' | 'none') {
    const { app } = createApp();
    app.use(fakeSelection(vi.fn()));

    const a = Node.create('rect');
    a.shape.from(0, 0, 10, 10);
    a.translate(100, 100);
    app.scene.add(a);

    const b = Node.create('rect');
    b.shape.from(0, 0, 10, 10);
    b.translate(200, 200);
    app.scene.add(b);

    const plugin = dragPlugin(options);
    app.use(plugin);
    app.setState('selection:selected', selected === 'all' ? [a, b] : selected === 'other' ? [b] : []);

    return { app, a, b };
  }

  it('enableGroupDrag: false → 即使选中了别的，也只拖当前', () => {
    const { app, a, b } = setup({ enableGroupDrag: false }, 'all');

    app.scene.emit('pointerdown', createSimEvent('pointerdown', a, { worldX: 105, worldY: 105 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', a, { worldX: 125, worldY: 115 }));

    expect(Array.from(a.translation)).toEqual([120, 110]);
    expect(Array.from(b.translation)).toEqual([200, 200]);
  });

  it('命中不在选中集里 → 只拖当前（不整组动）', () => {
    const { app, a, b } = setup({}, 'other');

    app.scene.emit('pointerdown', createSimEvent('pointerdown', a, { worldX: 105, worldY: 105 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', a, { worldX: 125, worldY: 115 }));

    expect(Array.from(a.translation)).toEqual([120, 110]);
    expect(Array.from(b.translation)).toEqual([200, 200]);
  });
});
