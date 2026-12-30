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

import { selectionPlugin, SelectionPlugin, getWorldBBox } from '../src/main';
import { connectPlugin } from '@weiliang0121/rendx-connect-plugin';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import { App, Node, Group, SimulatedEvent, Graphics, type RectShape } from '@weiliang0121/rendx-engine';

// ── 测试工具 ──

function createApp() {
  const container = document.createElement('div');
  const app = new App({ width: 600, height: 400 });
  app.mount(container);
  return { app, container };
}

function createSimEvent(type: string, target: Graphics, opts?: { offsetX?: number; offsetY?: number; shiftKey?: boolean; metaKey?: boolean }) {
  const native = new PointerEvent(type, {
    shiftKey: opts?.shiftKey ?? false,
    metaKey: opts?.metaKey ?? false,
  });
  const e = new SimulatedEvent(type, target, native);
  e.offsetX = opts?.offsetX ?? 0;
  e.offsetY = opts?.offsetY ?? 0;
  return e;
}

function addRect(app: App, x: number, y: number, w: number, h: number): Node {
  const rect = Node.create('rect', { fill: '#4dabf7', stroke: '#1c7ed6', strokeWidth: 2 });
  rect.shape.from(x, y, w, h);
  app.scene.add(rect);
  return rect;
}

function addCircle(app: App, cx: number, cy: number, r: number): Node {
  const circle = Node.create('circle', { fill: '#ff6b6b', stroke: '#c92a2a', strokeWidth: 2 });
  circle.shape.from(cx, cy, r);
  app.scene.add(circle);
  return circle;
}
void addCircle; // 保留工具函数备用

// ════════════════════════════════════════════════════════════
//  Tests
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin', () => {
  // ── 工厂 + 构造 ──────────────────────────────────────────

  describe('factory & construction', () => {
    it('selectionPlugin() 创建实例', () => {
      const plugin = selectionPlugin();
      expect(plugin).toBeInstanceOf(SelectionPlugin);
      expect(plugin.name).toBe('selection');
    });

    it('默认 enableHover = false', () => {
      const plugin = selectionPlugin();
      expect(plugin.getHovering()).toBeNull();
    });

    it('默认 enableMarquee = false（不绑定 pointerdown）', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      // 无 pointerdown → window 上无 pointerup 监听（难以直接测试，用行为间接验证）
      expect(plugin.getSelected()).toEqual([]);
    });

    it('声明 selection 层', () => {
      const plugin = selectionPlugin();
      expect(plugin.layers).toEqual([{ name: 'selection', zIndex: 10 }]);
    });

    it('自定义 zIndex', () => {
      const plugin = selectionPlugin({ zIndex: 5 });
      expect(plugin.layers).toEqual([{ name: 'selection', zIndex: 5 }]);
    });

    it('state 声明包含 selected 和 hovering', () => {
      const plugin = selectionPlugin();
      const keys = plugin.state.map((s) => s.key);
      expect(keys).toContain('selection:selected');
      expect(keys).toContain('selection:hovering');
    });
  });

  // ── 安装 ────────────────────────────────────────────────

  describe('install', () => {
    it('安装后创建 selection 层', () => {
      const { app } = createApp();
      app.use(selectionPlugin());
      expect(app.getLayer('selection')).toBeDefined();
    });

    it('selection 层 pointerEvents = false', () => {
      const { app } = createApp();
      app.use(selectionPlugin());
      const layer = app.getLayer('selection')!;
      expect(layer.pointerEvents).toBe(false);
    });

    it('selection 层 culling = false', () => {
      const { app } = createApp();
      app.use(selectionPlugin());
      const layer = app.getLayer('selection')!;
      expect(layer.culling).toBe(false);
    });

    it('安装后有 __sel_boxes__ 和 __sel_hover__ 子 group', () => {
      const { app } = createApp();
      app.use(selectionPlugin());
      const layer = app.getLayer('selection')!;
      const boxes = layer.find('__sel_boxes__');
      const hover = layer.find('__sel_hover__');
      expect(boxes).toBeDefined();
      expect(hover).toBeDefined();
    });
  });

  // ── 点击选中 ────────────────────────────────────────────

  describe('click selection', () => {
    it('点击节点 → 选中该节点', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      // 模拟 click
      app.scene.emit('click', createSimEvent('click', rect));

      expect(plugin.getSelected()).toEqual([rect]);
    });

    it('点击空白 → 清空选中', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      // 先选中
      app.scene.emit('click', createSimEvent('click', rect));
      expect(plugin.getSelected()).toHaveLength(1);

      // 点击空白（target = scene）
      app.scene.emit('click', createSimEvent('click', app.scene));
      expect(plugin.getSelected()).toHaveLength(0);
    });

    it('重复点击同一节点不触发变更', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      const changeFn = vi.fn();
      app.bus.on('selection:change', changeFn);

      // 第一次点击
      app.scene.emit('click', createSimEvent('click', rect));
      expect(changeFn).toHaveBeenCalledTimes(1);

      // 第二次点击同一节点（单选模式下不变）
      app.scene.emit('click', createSimEvent('click', rect));
      expect(changeFn).toHaveBeenCalledTimes(1); // 不应再次触发
    });

    it('点击不同节点 → 替换选中', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      app.scene.emit('click', createSimEvent('click', r1));
      expect(plugin.getSelected()).toEqual([r1]);

      app.scene.emit('click', createSimEvent('click', r2));
      expect(plugin.getSelected()).toEqual([r2]);
    });
  });

  // ── 多选 ──────────────────────────────────────────────

  describe('multi-select', () => {
    it('Shift+点击 → 加选', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableMultiSelect: true });
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      app.scene.emit('click', createSimEvent('click', r1));
      app.scene.emit('click', createSimEvent('click', r2, { shiftKey: true }));

      expect(plugin.getSelected()).toEqual([r1, r2]);
    });

    it('Shift+点击已选中节点 → 取消选中', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableMultiSelect: true });
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      app.scene.emit('click', createSimEvent('click', r1));
      app.scene.emit('click', createSimEvent('click', r2, { shiftKey: true }));
      app.scene.emit('click', createSimEvent('click', r1, { shiftKey: true }));

      expect(plugin.getSelected()).toEqual([r2]);
    });

    it('Meta+点击 等同 Shift+点击', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableMultiSelect: true });
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      app.scene.emit('click', createSimEvent('click', r1));
      app.scene.emit('click', createSimEvent('click', r2, { metaKey: true }));

      expect(plugin.getSelected()).toEqual([r1, r2]);
    });

    it('enableMultiSelect=false → Shift+点击无效，仍为单选', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableMultiSelect: false });
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      app.scene.emit('click', createSimEvent('click', r1));
      app.scene.emit('click', createSimEvent('click', r2, { shiftKey: true }));

      expect(plugin.getSelected()).toEqual([r2]); // 替换而非加选
    });
  });

  // ── 事件总线 ────────────────────────────────────────────

  describe('events', () => {
    it('selection:change 事件包含 added / removed / selected', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      const changeFn = vi.fn();
      app.bus.on('selection:change', changeFn);

      app.scene.emit('click', createSimEvent('click', rect));

      expect(changeFn).toHaveBeenCalledWith(
        expect.objectContaining({
          selected: [rect],
          added: [rect],
          removed: [],
        }),
      );
    });

    it('清空选中时 removed 包含之前的节点', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      app.scene.emit('click', createSimEvent('click', rect));

      const changeFn = vi.fn();
      app.bus.on('selection:change', changeFn);

      app.scene.emit('click', createSimEvent('click', app.scene));

      expect(changeFn).toHaveBeenCalledWith(
        expect.objectContaining({
          selected: [],
          added: [],
          removed: [rect],
        }),
      );
    });

    it('selection:hover-change 事件（需开启 enableHover）', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      const hoverFn = vi.fn();
      app.bus.on('selection:hover-change', hoverFn);

      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 125, offsetY: 125 }));

      expect(hoverFn).toHaveBeenCalledWith(
        expect.objectContaining({
          current: rect,
          previous: null,
        }),
      );
    });
  });

  // ── hitDelegate ──────────────────────────────────────────

  describe('hitDelegate', () => {
    it('hitDelegate 将叶子节点映射到祖先 Group', () => {
      const { app } = createApp();

      const group = new Group();
      group.addClassName('selectable');
      const childRect = Node.create('rect', { fill: '#f00' });
      childRect.shape.from(100, 100, 50, 50);
      group.add(childRect);
      app.scene.add(group);
      app.render();

      const plugin = selectionPlugin({
        hitDelegate: (target: Graphics) => {
          let node: Graphics | null = target;
          while (node && node.type !== 4) {
            if (node.hasClassName('selectable')) return node;
            node = node.parent;
          }
          return null;
        },
      });
      app.use(plugin);

      // 点击叶子节点 → 选中的应该是 group
      app.scene.emit('click', createSimEvent('click', childRect));
      expect(plugin.getSelected()).toEqual([group]);
    });

    it('hitDelegate 返回 null → 忽略命中', () => {
      const { app } = createApp();
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      const plugin = selectionPlugin({
        hitDelegate: () => null,
      });
      app.use(plugin);

      app.scene.emit('click', createSimEvent('click', rect));
      expect(plugin.getSelected()).toHaveLength(0);
    });
  });

  // ── filter ────────────────────────────────────────────

  describe('filter', () => {
    it('filter 返回 false → 节点不可选中', () => {
      const { app } = createApp();
      const r1 = addRect(app, 100, 100, 50, 50);
      r1.addClassName('no-select');
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      const plugin = selectionPlugin({
        filter: (t) => !t.hasClassName('no-select'),
      });
      app.use(plugin);

      app.scene.emit('click', createSimEvent('click', r1));
      expect(plugin.getSelected()).toHaveLength(0);

      app.scene.emit('click', createSimEvent('click', r2));
      expect(plugin.getSelected()).toEqual([r2]);
    });
  });

  // ── 编程式 API ─────────────────────────────────────────

  describe('programmatic API', () => {
    it('select() 编程式设置选中', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      plugin.select([r1, r2]);
      expect(plugin.getSelected()).toEqual([r1, r2]);
    });

    it('select() 触发 selection:change 事件', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      const changeFn = vi.fn();
      app.bus.on('selection:change', changeFn);

      plugin.select([rect]);
      expect(changeFn).toHaveBeenCalledOnce();
    });

    it('clearSelection() 清空', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      plugin.clearSelection();
      expect(plugin.getSelected()).toHaveLength(0);
    });

    it('clearSelection() 空列表时不触发事件', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);

      const changeFn = vi.fn();
      app.bus.on('selection:change', changeFn);

      plugin.clearSelection();
      expect(changeFn).not.toHaveBeenCalled();
    });
  });

  // ── Overlay 生成 ──────────────────────────────────────

  describe('overlay generation', () => {
    it('选中后 __sel_boxes__ group 中有子节点', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const layer = app.getLayer('selection')!;
      const boxes = layer.find('__sel_boxes__')!;
      expect(boxes.children.length).toBe(1);
    });

    it('选中多个节点 → 对应数量的 overlay rect', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();

      plugin.select([r1, r2]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      expect(boxes.children.length).toBe(2);
    });

    it('清空选中后 overlay rect 隐藏（节点留在池里复用）', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const box = boxes.children[0] as Node;
      plugin.clearSelection();
      expect(boxes.children).toContain(box);
      expect(box.display).toBe(false);
    });

    it('overlay rect 的位置和大小正确（worldBBox + padding）', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ selectionStyle: { padding: 2 } });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      // 需要先调用 update 计算 worldMatrix
      const layer = app.getLayer('default')!;
      layer.update();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const overlayNode = boxes.children[0] as Node;

      // rect shape: x=100, y=100, w=50, h=50
      // worldBBox with identity matrix = (100, 100, 50, 50)
      // padding=2 → overlay at (98, 98, 54, 54)
      const shape = overlayNode.shape as RectShape;
      expect(shape.x).toBe(98);
      expect(shape.y).toBe(98);
      expect(shape.width).toBe(54);
      expect(shape.height).toBe(54);
    });

    it('overlay rect 不参与命中检测 (pointerEvents=false)', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const overlayNode = boxes.children[0] as Node;

      expect(overlayNode.pointerEvents).toBe(false);
    });

    it('overlay rect 有正确的 strokeDasharray 属性', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({
        selectionStyle: { strokeDasharray: '8, 4' },
      });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const overlayNode = boxes.children[0] as Node;

      expect(overlayNode.attrs.values.strokeDasharray).toBe('8, 4');
    });

    it('renderOverlay 自定义选中 overlay', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({
        renderOverlay: (_target, type) => {
          if (type === 'selection') {
            const overlay = Node.create('rect', { stroke: '#ff0000', strokeWidth: 4, fill: 'none' });
            overlay.shape.from(0, 0, 10, 10);
            return overlay;
          }
          return null;
        },
      });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      expect(boxes.children.length).toBe(1);
      const overlayNode = boxes.children[0] as Node;
      expect(overlayNode.attrs.values.stroke).toBe('#ff0000');
      expect(overlayNode.attrs.values.strokeWidth).toBe(4);
    });

    it('renderOverlay 返回 null 回退到默认矩形', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({
        renderOverlay: () => null,
      });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      expect(boxes.children.length).toBe(1);
      // 默认矩形的 strokeWidth 应为 2
      const overlayNode = boxes.children[0] as Node;
      expect(overlayNode.attrs.values.strokeWidth).toBe(2);
    });

    it('renderOverlay 对 hover 也生效', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({
        enableHover: true,
        renderOverlay: (_target, type) => {
          if (type === 'hover') {
            const overlay = Node.create('rect', { stroke: '#00ff00', strokeWidth: 3, fill: 'none' });
            overlay.shape.from(0, 0, 5, 5);
            return overlay;
          }
          return null;
        },
      });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();
      app.getLayer('default')!.update();

      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 125, offsetY: 125 }));
      const hoverGroup = app.getLayer('selection')!.find('__sel_hover__')!;
      expect(hoverGroup.children.length).toBe(1);
      const overlayNode = hoverGroup.children[0] as Node;
      expect(overlayNode.attrs.values.stroke).toBe('#00ff00');
    });
  });

  // ── Hover ────────────────────────────────────────────

  describe('hover', () => {
    it('enableHover=false 时 pointermove 不产生 hover overlay', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: false });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      app.scene.emit('pointermove', createSimEvent('pointermove', rect));
      expect(plugin.getHovering()).toBeNull();
    });

    it('enableHover=true 时 hover 创建 overlay', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      // 需要先 update 计算 worldMatrix
      app.getLayer('default')!.update();

      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 125, offsetY: 125 }));

      expect(plugin.getHovering()).toBe(rect);
      const hoverGroup = app.getLayer('selection')!.find('__sel_hover__')!;
      expect(hoverGroup.children.length).toBe(1);
    });

    it('hover 同一节点不重复触发', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      const hoverFn = vi.fn();
      app.bus.on('selection:hover-change', hoverFn);

      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 110, offsetY: 110 }));
      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 120, offsetY: 120 }));

      expect(hoverFn).toHaveBeenCalledTimes(1); // 只触发一次
    });

    it('已选中的节点不显示 hover overlay', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      // 先选中
      plugin.select([rect]);
      // 再 hover
      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 125, offsetY: 125 }));

      const hoverGroup = app.getLayer('selection')!.find('__sel_hover__')!;
      expect(hoverGroup.children.length).toBe(0); // 不显示 hover
    });

    it('hover 空白区域 → 清除 hover overlay', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();
      app.getLayer('default')!.update();

      // hover 节点
      app.scene.emit('pointermove', createSimEvent('pointermove', rect));
      expect(plugin.getHovering()).toBe(rect);
      const hoverGroup = app.getLayer('selection')!.find('__sel_hover__')!;
      const hoverBox = hoverGroup.children[0] as Node;

      // hover 空白：隐藏而不是摘层，节点留着复用
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene));
      expect(plugin.getHovering()).toBeNull();
      expect(hoverGroup.children).toContain(hoverBox);
      expect(hoverBox.display).toBe(false);
    });
  });

  // ── 覆盖层节点池 ──────────────────────────────────────

  describe('overlay node pool', () => {
    it('复用同一个自定义覆盖节点时更新矩阵和裁剪范围', ({ onTestFinished }) => {
      const { app } = createApp();
      onTestFinished(() => app.dispose());
      const overlay = Node.create('rect', { stroke: 'blue' });
      overlay.shape.from(0, 0, 10, 10);
      const plugin = selectionPlugin({ renderOverlay: () => overlay });
      app.use(plugin);
      const rect = addRect(app, 0, 0, 10, 10);
      rect.translate(800, 0);
      app.render();
      plugin.select([rect]);
      app.render();
      expect(overlay.inViewport(600, 400)).toBe(false);
      rect.translate(20, 0);
      app.render();
      plugin.refreshOverlay();
      app.render();
      expect(overlay.inViewport(600, 400)).toBe(true);
      expect(overlay.getWorldBBox()?.x).toBe(20);
    });

    it('反复刷新（拖动时每帧都调）不会新建节点：还是同一个矩形', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ selectionStyle: { padding: 2 } });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();
      const layer = app.getLayer('default')!;
      layer.update();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const box = boxes.children[0] as Node;

      for (let i = 1; i <= 20; i += 1) {
        rect.translate(i, i);
        layer.update();
        plugin.refreshOverlay();
      }

      expect(boxes.children).toHaveLength(1);
      expect(boxes.children[0]).toBe(box);
      expect(box.display).toBe(true);
      const shape = box.shape as unknown as { x: number; y: number };
      expect([shape.x, shape.y]).toEqual([100 + 20 - 2, 100 + 20 - 2]);
    });

    it('选中数变小时多余的框隐藏而不是摘层，再变多时复用', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();
      app.getLayer('default')!.update();

      plugin.select([r1, r2]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const first = boxes.children[0] as Node;
      const second = boxes.children[1] as Node;

      plugin.select([r1]);
      expect(boxes.children).toHaveLength(2);
      expect(first.display).toBe(true);
      expect(second.display).toBe(false);

      plugin.select([r1, r2]);
      expect(boxes.children[0]).toBe(first);
      expect(boxes.children[1]).toBe(second);
      expect(second.display).toBe(true);
    });

    it('自定义 overlay 不进池：不再返回时被摘掉，默认矩形照旧复用', () => {
      const { app } = createApp();
      const custom = Node.create('rect', { stroke: '#00ff00' });
      let customFor: unknown = null;
      const plugin = selectionPlugin({ renderOverlay: (target) => (target === customFor ? custom : null) });
      app.use(plugin);
      const r1 = addRect(app, 100, 100, 50, 50);
      const r2 = addRect(app, 200, 200, 50, 50);
      app.render();
      app.getLayer('default')!.update();

      customFor = r1;
      plugin.select([r1]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      expect(boxes.children).toContain(custom);

      // 不再返回自定义节点：它被摘掉，默认矩形接上
      customFor = null;
      plugin.select([r2]);
      expect(boxes.children).not.toContain(custom);
      expect(boxes.children).toHaveLength(1);
      expect((boxes.children[0] as Node).display).toBe(true);
    });
  });

  // ── 默认样式 ──────────────────────────────────────────

  describe('default styles', () => {
    it('选中框默认 2px 虚线', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
      const overlayNode = boxes.children[0] as Node;

      expect(overlayNode.attrs.values.strokeWidth).toBe(2);
      expect(overlayNode.attrs.values.strokeDasharray).toBe('6, 3');
    });

    it('hover 框默认 1px 虚线', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();
      app.getLayer('default')!.update();

      app.scene.emit('pointermove', createSimEvent('pointermove', rect));
      const hoverGroup = app.getLayer('selection')!.find('__sel_hover__')!;
      const overlayNode = hoverGroup.children[0] as Node;

      expect(overlayNode.attrs.values.strokeWidth).toBe(1);
      expect(overlayNode.attrs.values.strokeDasharray).toBe('4, 2');
    });
  });

  // ── State 同步 ──────────────────────────────────────────

  describe('state sync', () => {
    it('选中后 app.getState 包含选中列表', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      const state = app.getState<Graphics[]>('selection:selected');
      expect(state).toBeDefined();
      expect(state).toHaveLength(1);
    });
  });

  // ── Dispose ──────────────────────────────────────────

  describe('dispose', () => {
    it('与 Connect 共用图层时可反复卸载和重装，保留预览线和用户节点', ({ onTestFinished }) => {
      const { app } = createApp();
      onTestFinished(() => app.dispose());
      const selection = selectionPlugin({ enableHover: true, enableMarquee: true });
      const connect = connectPlugin();
      const graph = graphPlugin();
      app.use(graph).use(selection).use(connect);
      graph.register('port', createNode({ render: () => {}, traits: { connectable: true } }));
      const port = graph.add('port', { id: 'source', x: 0, y: 0 }).group;
      const layer = app.getLayer('selection')!;
      const preview = layer.find('connect-preview-line')!;
      const custom = new Group();
      layer.add(custom);
      const target = addRect(app, 10, 10, 30, 30);
      for (const current of [selection, selection, selectionPlugin()]) {
        if (!app.getPlugin('selection')) app.use(current);
        app.render();
        app.scene.emit('click', createSimEvent('click', target));
        expect(current.getSelected()).toEqual([target]);
        expect(layer.find('__sel_boxes__')!.children).toHaveLength(1);
        app.scene.emit('pointerdown', createSimEvent('pointerdown', port));
        expect(connect.isConnecting()).toBe(true);
        app.render();
        app.unuse(current);
        app.render();
        expect(layer.children).toEqual([preview, custom]);
        expect(layer.getQueue()).toEqual([preview]);
        expect(preview.display).toBe(true);
        expect(app.interaction.getOwner('pointer-exclusive')).toBe('connect');
        expect(app.container!.style.cursor).toBe('crosshair');
        connect.cancel();
        expect(preview.display).toBe(false);
        expect(app.getState('selection:selected')).toBeUndefined();
      }
    });

    it('dispose 清理选中和 overlay', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);
      const rect = addRect(app, 100, 100, 50, 50);
      app.render();

      plugin.select([rect]);
      plugin.dispose();

      expect(plugin.getSelected()).toHaveLength(0);
      expect(plugin.getHovering()).toBeNull();
    });

    it('dispose 不抛错', () => {
      const { app } = createApp();
      const plugin = selectionPlugin();
      app.use(plugin);

      expect(() => plugin.dispose()).not.toThrow();
    });
  });

  // ── getWorldBBox ────────────────────────────────────────

  describe('getWorldBBox', () => {
    it('Node 节点返回 worldBBox', () => {
      const { app } = createApp();
      const rect = addRect(app, 50, 50, 100, 80);
      app.render();
      app.getLayer('default')!.update();

      const bbox = getWorldBBox(rect);
      expect(bbox).not.toBeNull();
      expect(bbox!.x).toBeCloseTo(50, 0);
      expect(bbox!.y).toBeCloseTo(50, 0);
      expect(bbox!.width).toBeCloseTo(100, 0);
      expect(bbox!.height).toBeCloseTo(80, 0);
    });

    it('Group 节点返回所有子 Node 的并集 worldBBox', () => {
      const { app } = createApp();
      const group = new Group();
      const r1 = Node.create('rect', { fill: '#f00' });
      r1.shape.from(10, 10, 20, 20);
      const r2 = Node.create('rect', { fill: '#0f0' });
      r2.shape.from(50, 50, 30, 30);
      group.add(r1);
      group.add(r2);
      app.scene.add(group);
      app.render();
      app.getLayer('default')!.update();

      const bbox = getWorldBBox(group);
      expect(bbox).not.toBeNull();
      expect(bbox!.x).toBeCloseTo(10, 0);
      expect(bbox!.y).toBeCloseTo(10, 0);
      // Union: min(10,50)=10, min(10,50)=10, max(30,80)=80, max(30,80)=80 → w=70, h=70
      expect(bbox!.width).toBeCloseTo(70, 0);
      expect(bbox!.height).toBeCloseTo(70, 0);
    });

    it('空 Group 返回 null', () => {
      const group = new Group();
      const bbox = getWorldBBox(group);
      expect(bbox).toBeNull();
    });
  });

  // ── 光标样式 ──────────────────────────────────────────────

  describe('marquee invalidation', () => {
    it('拖动只改几何就够：包围盒跟上、selection 层重画', () => {
      const { app } = createApp();
      const plugin = selectionPlugin({ enableMarquee: true });
      app.use(plugin);
      app.render();

      const layer = app.getLayer('selection')!;
      // marquee 是层里唯一的 Node，另两个子节点是 __sel_boxes__ / __sel_hover__ 组
      const marquee = layer.children.find((child) => child.type === 3) as Node;
      const shape = marquee.shape as RectShape;

      app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 10, offsetY: 10 }));
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 100, offsetY: 100 }));
      app.render();
      expect([shape.x, shape.y, shape.width, shape.height]).toEqual([10, 10, 90, 90]);
      expect([shape.boundingBox.x, shape.boundingBox.width]).toEqual([10, 90]);

      // 第二段拖动：节点本身没变脏，只有形状参数变了
      const draw = vi.spyOn(layer.renderer, 'draw');
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 200, offsetY: 160 }));
      app.render();

      expect(draw).toHaveBeenCalled();
      expect([shape.width, shape.height]).toEqual([190, 150]);
      expect([shape.boundingBox.x, shape.boundingBox.y, shape.boundingBox.width, shape.boundingBox.height]).toEqual([10, 10, 190, 150]);
    });
  });

  describe('cursor styles', () => {
    it('悬停到可选节点时设置 pointer 光标', () => {
      const { app, container } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 50, 50, 100, 80);
      app.render();
      app.getLayer('default')!.update();

      // 移到节点上
      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 80, offsetY: 80 }));
      // 容器的 wrapper div
      const wrapperDiv = container.firstElementChild as HTMLDivElement;
      expect(wrapperDiv.style.cursor).toBe('pointer');
    });

    it('离开可选节点时重置光标', () => {
      const { app, container } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 50, 50, 100, 80);
      app.render();
      app.getLayer('default')!.update();

      // 先移到节点上
      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 80, offsetY: 80 }));
      const wrapperDiv = container.firstElementChild as HTMLDivElement;
      expect(wrapperDiv.style.cursor).toBe('pointer');

      // 移到空白区域（target = scene）
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 300, offsetY: 300 }));
      expect(wrapperDiv.style.cursor).toBe('');
    });

    it('框选拖拽开始时设置 crosshair 光标', () => {
      const { app, container } = createApp();
      const plugin = selectionPlugin({ enableMarquee: true });
      app.use(plugin);
      app.render();

      const wrapperDiv = container.firstElementChild as HTMLDivElement;

      // pointerdown 在空白区域
      app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 10, offsetY: 10 }));
      // 拖拽超过阈值
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 100, offsetY: 100 }));

      expect(wrapperDiv.style.cursor).toBe('crosshair');
    });

    it('框选结束时重置光标', () => {
      const { app, container } = createApp();
      const plugin = selectionPlugin({ enableMarquee: true });
      app.use(plugin);
      app.render();

      const wrapperDiv = container.firstElementChild as HTMLDivElement;

      // 开始框选
      app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 10, offsetY: 10 }));
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 100, offsetY: 100 }));
      expect(wrapperDiv.style.cursor).toBe('crosshair');

      // pointerup 结束框选
      window.dispatchEvent(new PointerEvent('pointerup'));
      expect(wrapperDiv.style.cursor).toBe('');
    });

    it('dispose 时重置光标', () => {
      const { app, container } = createApp();
      const plugin = selectionPlugin({ enableHover: true });
      app.use(plugin);
      const rect = addRect(app, 50, 50, 100, 80);
      app.render();
      app.getLayer('default')!.update();

      // 设置 pointer 光标
      app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 80, offsetY: 80 }));
      const wrapperDiv = container.firstElementChild as HTMLDivElement;
      expect(wrapperDiv.style.cursor).toBe('pointer');

      // dispose
      plugin.dispose();
      expect(wrapperDiv.style.cursor).toBe('');
    });
  });
});

// ════════════════════════════════════════════════════════════
//  安装 / 序列化 / 公开 API
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin — 安装与快照', () => {
  it('绕过 app.use 直接 install → 报清楚的错，而不是空指针', () => {
    const { app } = createApp();
    const plugin = new SelectionPlugin();

    // use() 负责按 plugin.layers 建层；直接 install 时层还不存在
    expect(() => plugin.install(app)).toThrow(/Layer "selection" not acquired/);
  });

  it('serialize() 返回空对象：选中是临时交互态，不进快照', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    addRect(app, 10, 10, 50, 50);

    expect(plugin.serialize()).toEqual({});
    expect(Object.keys(plugin.serialize())).toHaveLength(0);
  });

  it('deserialize() 清空交互状态并重建 overlay 容器', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableHover: true });
    app.use(plugin);
    const rect = addRect(app, 50, 50, 100, 80);
    app.render();
    app.getLayer('default')!.update();

    plugin.select([rect]);
    expect(plugin.getSelected()).toHaveLength(1);

    const changes: unknown[] = [];
    app.bus.on('selection:change', (e) => changes.push(e));

    plugin.deserialize({});

    expect(plugin.getSelected()).toHaveLength(0);
    expect(plugin.getHovering()).toBeNull();
    // 通知外部（info-panel 这类）选中已被清空
    expect(changes).toHaveLength(1);
    expect(app.getState('selection:selected')).toEqual([]);

    // overlay 容器重建过：旧的被移除、新的挂上，选框还是隐藏的
    const layer = app.getLayer('selection')!;
    expect(layer.find('__sel_boxes__')).not.toBeNull();
    expect(layer.find('__sel_hover__')).not.toBeNull();
    const marquee = layer.children.find((child) => child.type === 3) as Node;
    expect(marquee.display).toBe(false);

    // 重建之后还能正常用
    plugin.select([rect]);
    expect(layer.find('__sel_boxes__')!.children.length).toBe(1);
  });

  it('dispose 之后再 deserialize 不报错（没 app 就直接返回）', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);

    plugin.dispose();
    expect(() => plugin.deserialize({})).not.toThrow();
  });

  it('select() 同一批目标不重复发事件', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const rect = addRect(app, 10, 10, 50, 50);

    plugin.select([rect]);

    const handler = vi.fn();
    app.bus.on('selection:change', handler);
    plugin.select([rect]);

    expect(handler).not.toHaveBeenCalled();
    expect(plugin.getSelected()).toEqual([rect]);
  });

  it('select() 先过 filter：被挡掉的不进选中集', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ filter: (t: Graphics) => t === allowed });
    app.use(plugin);
    const allowed = addRect(app, 10, 10, 50, 50);
    const blocked = addRect(app, 100, 100, 50, 50);

    plugin.select([allowed, blocked]);

    expect(plugin.getSelected()).toEqual([allowed]);
  });

  it('refreshOverlay() 按目标当前位置重建选框', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const rect = addRect(app, 10, 10, 50, 50);
    app.render();
    app.getLayer('default')!.update();

    plugin.select([rect]);
    rect.translate(100, 100);
    app.getLayer('default')!.update();

    plugin.refreshOverlay();

    const boxes = app.getLayer('selection')!.find('__sel_boxes__')!;
    const box = boxes.children[0] as Node;
    const shape = box.shape as RectShape;
    // 默认 padding 2：worldBBox 从 110 起，选框从 108 起
    expect([shape.x, shape.y]).toEqual([108, 108]);
  });

  it('位移和回滚后立即刷新分组选框，下一次渲染仍绘制目标', ({ onTestFinished }) => {
    const { app } = createApp();
    onTestFinished(() => app.dispose());
    const plugin = selectionPlugin();
    app.use(plugin);
    const group = new Group();
    const rect = addRect(app, 10, 10, 50, 50);
    group.add(rect);
    app.scene.add(group);
    app.render();
    plugin.select([group]);
    app.render();
    const layer = app.getLayer('default')!;
    const draw = vi.spyOn(layer, 'draw');
    const box = app.getLayer('selection')!.find('__sel_boxes__')!.children[0] as Node<RectShape>;
    for (const x of [100, 0]) {
      group.translate(x, 0);
      plugin.refreshOverlay();
      app.render();
      expect(box.shape.x).toBe(x + 8);
      expect(rect.getWorldBBox()?.x).toBe(x + 10);
    }
    expect(draw).toHaveBeenCalledTimes(2);
  });
});

// ════════════════════════════════════════════════════════════
//  hover 与框选的门禁
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin — 事件门禁', () => {
  it('开了框选但没开 hover：pointermove 不产生 hover', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true, enableHover: false });
    app.use(plugin);
    const rect = addRect(app, 50, 50, 100, 80);
    app.render();
    app.getLayer('default')!.update();

    app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 80, offsetY: 80 }));

    expect(plugin.getHovering()).toBeNull();
  });

  it('hover 到空包围盒的组：不画 hover 框', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableHover: true });
    app.use(plugin);

    const empty = new Group();
    empty.setName('empty');
    app.scene.add(empty);
    app.render();
    app.getLayer('default')!.update();

    app.scene.emit('pointermove', createSimEvent('pointermove', empty, { offsetX: 5, offsetY: 5 }));

    expect(plugin.getHovering()).toBe(empty);
    const hoverGroup = app.getLayer('selection')!.find('__sel_hover__')!;
    expect(hoverGroup.children).toHaveLength(0);
  });

  it('pointerdown 落在节点上不开始框选', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    const rect = addRect(app, 10, 10, 100, 100);
    app.render();
    app.getLayer('default')!.update();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', rect, { offsetX: 50, offsetY: 50 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', rect, { offsetX: 200, offsetY: 200 }));

    const marquee = app.getLayer('selection')!.children.find((child) => child.type === 3) as Node;
    expect(marquee.display).toBe(false);
  });

  it('通道被别的插件占着：pointerdown 与 pointermove 都让路', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    addRect(app, 10, 10, 100, 100);
    app.render();

    app.interaction.register('grabby', { channels: ['pointer-exclusive'], priority: 99 });
    app.interaction.acquire('pointer-exclusive', 'grabby');

    app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 10, offsetY: 10 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 300, offsetY: 300 }));

    const marquee = app.getLayer('selection')!.children.find((child) => child.type === 3) as Node;
    expect(marquee.display).toBe(false);
    expect(plugin.getSelected()).toHaveLength(0);
  });

  it('位移小于阈值不算框选，松手也不结算', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    addRect(app, 10, 10, 100, 100);
    app.render();
    app.getLayer('default')!.update();

    app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 200, offsetY: 200 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 202, offsetY: 202 }));
    window.dispatchEvent(new PointerEvent('pointerup'));

    expect(plugin.getSelected()).toHaveLength(0);
    const marquee = app.getLayer('selection')!.children.find((child) => child.type === 3) as Node;
    expect(marquee.display).toBe(false);
  });

  it('没有 pointerdown 的 pointerup 是空操作', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    app.render();

    expect(() => window.dispatchEvent(new PointerEvent('pointerup'))).not.toThrow();
    expect(plugin.getSelected()).toHaveLength(0);
  });

  it('框选之后的第一次 click 不会把选区清掉', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    const rect = addRect(app, 10, 10, 100, 100);
    app.render();
    app.getLayer('default')!.update();

    // 框选把它圈进来
    app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 0, offsetY: 0 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 200, offsetY: 200 }));
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getSelected()).toEqual([rect]);

    // 松手后浏览器跟着发的那次 click 落在空白处：不能因此清空
    app.scene.emit('click', createSimEvent('click', app.scene, { offsetX: 500, offsetY: 380 }));
    expect(plugin.getSelected()).toEqual([rect]);

    // 再下一次 click 照常生效
    app.scene.emit('click', createSimEvent('click', app.scene, { offsetX: 500, offsetY: 380 }));
    expect(plugin.getSelected()).toHaveLength(0);
  });

  it('通道被别人占着时 click 不改选中', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const rect = addRect(app, 10, 10, 100, 100);
    app.render();
    app.getLayer('default')!.update();

    app.interaction.register('grabby', { channels: ['pointer-exclusive'], priority: 99 });
    app.interaction.acquire('pointer-exclusive', 'grabby');

    app.scene.emit('click', createSimEvent('click', rect, { offsetX: 50, offsetY: 50 }));

    expect(plugin.getSelected()).toHaveLength(0);
  });

  it('声明 selectable:false 的元素点不中', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const rect = addRect(app, 10, 10, 100, 100);
    app.render();
    app.getLayer('default')!.update();

    app.interaction.registerTraitProvider('guard', (target) => (target === rect ? { selectable: false } : null));
    app.scene.emit('click', createSimEvent('click', rect, { offsetX: 50, offsetY: 50 }));

    expect(plugin.getSelected()).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════
//  框选结算
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin — 框选中断', () => {
  function setup() {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    const inside = addRect(app, 20, 20, 40, 40);
    const outside = addRect(app, 200, 200, 40, 40);
    app.render();
    plugin.select([outside]);
    const start = () => app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene));
    const move = () => app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 100, offsetY: 100 }));
    const marquee = () => app.getLayer('selection')!.children.find((child) => child.type === 3)!;
    return { app, plugin, inside, outside, start, move, marquee };
  }

  it('框选跳过隐藏和禁用指针的叶子，保留显式恢复可见性的子节点', ({ onTestFinished }) => {
    const { app, plugin, start, move, inside } = setup();
    onTestFinished(() => app.dispose());
    const group = new Group().setVisible(false);
    app.scene.add(group);
    group.add(inside);
    group.add(addRect(app, 10, 10, 20, 20).setVisible(true).setDisplay(false));
    group.add(addRect(app, 10, 10, 20, 20).setVisible(true).setPointerEvents(false));
    const shown = addRect(app, 10, 10, 20, 20).setVisible(true);
    group.add(shown);
    app.render();
    start();
    move();
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getSelected()).toHaveLength(1);
    expect(plugin.getSelected()[0]).toBe(shown);
  });

  it('触屏框选忽略次触点，主触点丢失捕获后保留原选区', ({ onTestFinished }) => {
    const { app, plugin, outside, marquee } = setup();
    const host = app.container!.parentElement!;
    document.body.appendChild(host);
    onTestFinished(() => {
      app.dispose();
      host.remove();
    });
    const send = (type: string, pointerId: number, clientX: number) => app.observer.renderer.el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: pointerId === 1, pointerId, clientX, clientY: clientX }));
    send('pointerdown', 2, 0);
    send('pointermove', 2, 100);
    expect(marquee().display).toBe(false);
    send('pointerdown', 1, 0);
    send('pointermove', 1, 100);
    send('lostpointercapture', 2, 100);
    expect(marquee().display).toBe(true);
    send('lostpointercapture', 1, 100);
    send('pointerup', 1, 100);
    expect(marquee().display).toBe(false);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(plugin.getSelected()).toEqual([outside]);
  });

  it.for(['blur', 'pointercancel'])('%s 不结算选区，不吞掉下一次点击', (event, { onTestFinished }) => {
    const { app, plugin, inside, outside, start, move, marquee } = setup();
    onTestFinished(() => app.dispose());
    start();
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    move();
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('selection');
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 99 }));
    expect(marquee().display).toBe(true);
    window.dispatchEvent(event === 'blur' ? new Event('blur') : new PointerEvent('pointercancel'));
    expect(marquee().display).toBe(false);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(app.container!.style.cursor).toBe('');
    move();
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getSelected()).toEqual([outside]);
    app.scene.emit('click', createSimEvent('click', inside));
    expect(plugin.getSelected()).toEqual([inside]);
  });

  it('忽略其他指针的松手，兼容无 pointerId 的合成移动和松手', ({ onTestFinished }) => {
    const { app, plugin, inside, start, marquee } = setup();
    onTestFinished(() => app.dispose());
    start();
    const move = new SimulatedEvent('pointermove', app.scene, new Event('pointermove'));
    move.offsetX = move.offsetY = 100;
    app.scene.emit('pointermove', move);
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 42 }));
    expect(marquee().display).toBe(true);
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('selection');
    window.dispatchEvent(new Event('pointerup'));
    expect(plugin.getSelected()).toEqual([inside]);
    expect(marquee().display).toBe(false);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
  });

  it('取得锁的通知中立刻被抢占，不再启动框选', ({ onTestFinished }) => {
    const { app, plugin, start, move, marquee, outside } = setup();
    onTestFinished(() => app.dispose());
    app.interaction.register('drag', { priority: 10 });
    app.interaction.events.once('interaction:acquired', () => app.interaction.acquire('pointer-exclusive', 'drag'));
    start();
    move();
    expect(marquee().display).toBe(false);
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('drag');
    window.dispatchEvent(new Event('pointerup'));
    expect(plugin.getSelected()).toEqual([outside]);
  });

  it.for(['clear', 'restore', 'restoreWithoutPlugins'])('%s 后旧指针不能框选新场景', (action, { onTestFinished }) => {
    const { app, plugin, start, move, marquee } = setup();
    onTestFinished(() => app.dispose());
    const saved = app.toJSON();
    start();
    move();
    if (action === 'clear') {
      app.clear();
      addRect(app, 20, 20, 40, 40);
    } else {
      if (action === 'restoreWithoutPlugins') delete saved.plugins;
      app.restoreFromJSON(saved);
    }
    app.render();
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(app.container!.style.cursor).toBe('');
    expect(marquee().display).toBe(false);
    move();
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getSelected()).toEqual([]);
    start();
    move();
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getSelected()).toHaveLength(1);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
  });

  it('低于阈值时取消、框选被抢占、释放插件都不会遗留锁或框选', ({ onTestFinished }) => {
    const { app, plugin, outside, start, move, marquee } = setup();
    onTestFinished(() => app.dispose());
    start();
    window.dispatchEvent(new PointerEvent('pointercancel'));
    move();
    expect(marquee().display).toBe(false);
    start();
    move();
    app.interaction.register('drag', { priority: 10 });
    app.interaction.acquire('pointer-exclusive', 'drag');
    expect(marquee().display).toBe(false);
    window.dispatchEvent(new PointerEvent('pointerup'));
    expect(plugin.getSelected()).toEqual([outside]);
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('drag');
    app.interaction.release('pointer-exclusive', 'drag');
    start();
    move();
    const active = marquee();
    plugin.dispose();
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(active.display).toBe(false);
    expect(active.parent).toBeNull();
  });
});

describe('SelectionPlugin — 框选结算', () => {
  function marquee(app: App, x1: number, y1: number, x2: number, y2: number) {
    app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: x1, offsetY: y1 }));
    app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: x2, offsetY: y2 }));
    window.dispatchEvent(new PointerEvent('pointerup'));
  }

  it('跳过组、空包围盒、不相交的；同一结果不发事件', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);

    const inside = addRect(app, 60, 60, 20, 20);
    addRect(app, 400, 400, 20, 20); // 不相交
    const zero = Node.create('rect');
    zero.shape.from(70, 70, 0, 0); // 宽高为 0 → 包围盒为空
    app.scene.add(zero);
    // 组不是节点（type !== 3），即使落在框里也不进选中集
    const group = new Group();
    group.setName('plain-group');
    group.translate(80, 80);
    app.scene.add(group);
    app.render();
    app.getLayer('default')!.update();

    const handler = vi.fn();
    app.bus.on('selection:change', handler);

    marquee(app, 0, 0, 200, 200);

    expect(plugin.getSelected()).toEqual([inside]);
    expect(handler).toHaveBeenCalledTimes(1);

    // 再框同一片区域：结果不变 → 不发事件
    marquee(app, 0, 0, 200, 200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('框选到空处会把已有选中移除（removed 非空）', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    const rect = addRect(app, 10, 10, 20, 20);
    app.render();
    app.getLayer('default')!.update();

    marquee(app, 0, 0, 100, 100);
    expect(plugin.getSelected()).toEqual([rect]);

    const changes: { added: Graphics[]; removed: Graphics[] }[] = [];
    app.bus.on('selection:change', (e: { added: Graphics[]; removed: Graphics[] }) => changes.push(e));

    marquee(app, 300, 300, 400, 400);
    expect(plugin.getSelected()).toHaveLength(0);
    expect(changes[0].removed).toEqual([rect]);
  });

  it('hitDelegate 把多个子节点映射到同一个组时只留一份', () => {
    const { app } = createApp();
    const group = new Group();
    group.setName('g');

    const plugin = selectionPlugin({ enableMarquee: true, hitDelegate: () => group });
    app.use(plugin);

    // 两个节点都落在框里，但都映射到同一个组
    addRect(app, 10, 10, 20, 20);
    addRect(app, 40, 40, 20, 20);
    app.render();
    app.getLayer('default')!.update();

    marquee(app, 0, 0, 200, 200);

    expect(plugin.getSelected()).toEqual([group]);
  });
});

// ════════════════════════════════════════════════════════════
//  zoom 之后 overlay 跟随
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin — zoom:change', () => {
  it('场景变换后按新的 worldBBox 重建选框', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const rect = addRect(app, 10, 10, 50, 50);
    app.render();
    app.getLayer('default')!.update();

    plugin.select([rect]);

    app.scene.scale(2, 2);
    // 场景变换要经过 render() 才会传播到各层的 worldMatrix（zoom-plugin 走的也是这条路）
    app.render();
    app.bus.emit('zoom:change', {});

    const box = app.getLayer('selection')!.find('__sel_boxes__')!.children[0] as Node;
    const shape = box.shape as RectShape;
    // 缩放 2 之后 worldBBox 是 20..120（宽 100），padding 2 → 18 / 104
    expect([shape.x, shape.y, shape.width, shape.height]).toEqual([18, 18, 104, 104]);
  });

  it('没有选中也没有 hover 时不做任何事', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    app.render();

    expect(() => app.bus.emit('zoom:change', {})).not.toThrow();
    expect(app.getLayer('selection')!.find('__sel_boxes__')!.children).toHaveLength(0);
    expect(plugin.getSelected()).toHaveLength(0);
  });
});

// ════════════════════════════════════════════════════════════
//  其余生命周期细节
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin — 生命周期细节', () => {
  it('resize() 是空实现：层的尺寸由 App 统一处理', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);

    expect(() => plugin.resize(1200, 800)).not.toThrow();
  });

  it('开了框选后 dispose：pointerdown / pointerup 监听都被摘掉', () => {
    const { app } = createApp();
    const plugin = selectionPlugin({ enableMarquee: true });
    app.use(plugin);
    addRect(app, 10, 10, 100, 100);
    app.render();

    plugin.dispose();

    // 摘干净了：再派发事件不会有任何反应（也不会抛）
    expect(() => {
      app.scene.emit('pointerdown', createSimEvent('pointerdown', app.scene, { offsetX: 0, offsetY: 0 }));
      app.scene.emit('pointermove', createSimEvent('pointermove', app.scene, { offsetX: 200, offsetY: 200 }));
      window.dispatchEvent(new PointerEvent('pointerup'));
    }).not.toThrow();
    expect(plugin.getSelected()).toHaveLength(0);
  });

  it('getWorldBBox(组)：只有空包围盒的子节点时返回 null', () => {
    const { app } = createApp();
    const group = new Group();
    const zero = Node.create('rect');
    zero.shape.from(10, 10, 0, 0);
    group.add(zero);
    app.scene.add(group);
    app.render();
    app.getLayer('default')!.update();

    expect(getWorldBBox(group)).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════
//  与别人共用同一层：clear / deserialize 的边界
// ════════════════════════════════════════════════════════════

describe('SelectionPlugin — 共享层上的生命周期', () => {
  it('deserialize() 只摘自己的节点，同层里别人的节点留在原地', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);

    const layer = app.getLayer('selection')!;
    const foreign = Node.create('path', { stroke: '#000' });
    foreign.setName('other-plugin-line');
    layer.add(foreign);

    plugin.deserialize({});

    // 这一层与 connect-plugin 共用：整层清空会把别人的常驻节点一起删掉，
    // 而对方不一定会重建（预览线只在 install 时挂一次）
    expect(layer.find('other-plugin-line')).toBe(foreign);
    expect(layer.find('__sel_boxes__')).toBeTruthy();
    expect(layer.find('__sel_hover__')).toBeTruthy();
  });

  it('deserialize() 换掉旧的容器与池，选中状态归零', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const rect = addRect(app, 10, 10, 50, 50);
    const layer = app.getLayer('selection')!;
    app.render();

    plugin.select([rect]);
    const before = layer.find('__sel_boxes__');
    expect((before as Group).children.length).toBeGreaterThan(0);

    plugin.deserialize({});

    const after = layer.find('__sel_boxes__');
    expect(after).not.toBe(before);
    expect((after as Group).children).toHaveLength(0);
    expect(plugin.getSelected()).toEqual([]);
  });

  it('app.clear() 之后重建容器：再选仍然画得出来', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const first = addRect(app, 10, 10, 50, 50);
    app.render();
    plugin.select([first]);

    app.clear();

    const layer = app.getLayer('selection')!;
    // 层被清空过，但容器必须重新挂上——否则后续选框加进一个离层的组里，
    // 不报错、也永远画不出来
    expect(layer.find('__sel_boxes__')).toBeTruthy();
    expect(plugin.getSelected()).toEqual([]);

    const second = addRect(app, 20, 20, 30, 30);
    app.render();
    plugin.select([second]);

    const box = layer.find('__sel_boxes__') as Group;
    const boxed = box.children[0] as Node;
    expect(boxed.parent).toBe(box);
    expect(boxed.display).toBe(true);
    expect(box.parent).toBe(layer);
  });

  it('app.clear() 广播一次 selection:change，removed 是清空前的选中集', () => {
    const { app } = createApp();
    const plugin = selectionPlugin();
    app.use(plugin);
    const node = addRect(app, 10, 10, 50, 50);
    app.render();
    plugin.select([node]);

    const spy = vi.fn();
    app.bus.on('selection:change', spy);
    app.clear();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual({ selected: [], added: [], removed: [node] });
    expect(plugin.getSelected()).toEqual([]);
  });
});
