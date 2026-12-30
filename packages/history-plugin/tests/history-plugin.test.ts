import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock canvas 2d context since happy-dom doesn't support it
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

// happy-dom 没有 Path2D：给渲染器一个最小桩（这些用例只关心它不抛）
Object.assign(globalThis, { Path2D: class Path2DStub {} });

const origGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  return () => {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  };
});

import { historyPlugin } from '../src/main';
import { App, Node } from '@weiliang0121/rendx-engine';

describe('historyPlugin', () => {
  describe('factory', () => {
    it('creates a plugin instance', () => {
      const plugin = historyPlugin();
      expect(plugin).toBeDefined();
      expect(typeof plugin.install).toBe('function');
      expect(typeof plugin.push).toBe('function');
      expect(typeof plugin.undo).toBe('function');
      expect(typeof plugin.redo).toBe('function');
      expect(typeof plugin.reset).toBe('function');
      expect(typeof plugin.dispose).toBe('function');
    });

    it('accepts custom maxSteps', () => {
      const plugin = historyPlugin({ maxSteps: 100 });
      expect(plugin).toBeDefined();
    });
  });

  describe('with App', () => {
    let app: App;
    let plugin: ReturnType<typeof historyPlugin>;

    beforeEach(() => {
      const container = document.createElement('div');
      app = new App({ width: 400, height: 300 });
      app.mount(container);

      plugin = historyPlugin();
      app.use(plugin);
    });

    it('initially cannot undo or redo', () => {
      expect(plugin.canUndo).toBe(false);
      expect(plugin.canRedo).toBe(false);
      expect(plugin.undoCount).toBe(0);
      expect(plugin.redoCount).toBe(0);
    });

    it('push creates an undo entry', () => {
      plugin.push();
      expect(plugin.canUndo).toBe(true);
      expect(plugin.undoCount).toBe(1);
    });

    it('undo returns false when no history', () => {
      expect(plugin.undo()).toBe(false);
    });

    it('undo works after push', () => {
      plugin.push();
      const result = plugin.undo();
      expect(result).toBe(true);
      expect(plugin.canRedo).toBe(true);
    });

    it('redo returns false when no redo history', () => {
      expect(plugin.redo()).toBe(false);
    });

    it('redo works after undo', () => {
      plugin.push();
      plugin.undo();
      const result = plugin.redo();
      expect(result).toBe(true);
    });

    it('push clears redo stack', () => {
      plugin.push();
      plugin.undo();
      expect(plugin.canRedo).toBe(true);
      plugin.push(); // new action clears redo
      expect(plugin.canRedo).toBe(false);
    });

    function addNode(name: string) {
      const node = Node.create('rect', { fill: 'red' });
      node.setName(name);
      node.shape.from(0, 0, 10, 10);
      app.scene.add(node);
    }

    it('取消暂存保留两条栈，重做仍恢复原操作', () => {
      plugin.push();
      addNode('A');
      plugin.push();
      addNode('B');
      plugin.undo();
      const step = plugin.begin()!;
      expect([plugin.undoCount, plugin.redoCount]).toEqual([1, 1]);
      expect(step.cancel()).toBe(true);
      expect(step.commit()).toBe(false);
      expect([plugin.undoCount, plugin.redoCount]).toEqual([1, 1]);
      expect(plugin.redo()).toBe(true);
      expect(app.getLayer('default')!.find('B')).toBeTruthy();
    });

    it('仅提交一次操作前快照，提交才清空重做栈并应用步数上限', () => {
      app.unuse(plugin);
      plugin = historyPlugin({ maxSteps: 1 });
      app.use(plugin);
      plugin.push();
      addNode('A');
      plugin.undo();
      const first = plugin.begin()!;
      addNode('B');
      expect(first.commit()).toBe(true);
      expect(first.commit()).toBe(false);
      expect(plugin.canRedo).toBe(false);
      const second = plugin.begin()!;
      addNode('C');
      expect(second.commit()).toBe(true);
      expect(plugin.undoCount).toBe(1);
      plugin.undo();
      expect(app.getLayer('default')!.find('B')).toBeTruthy();
      expect(app.getLayer('default')!.find('C')).toBeNull();
    });

    it('新手势取代旧暂存，迟到的取消或提交不影响新手势', () => {
      const old = plugin.begin()!;
      const next = plugin.begin()!;
      expect(old.cancel()).toBe(false);
      expect(old.commit()).toBe(false);
      expect(next.commit()).toBe(true);
      expect(plugin.undoCount).toBe(1);
    });

    it.each(['undo', 'redo'] as const)('手势中 %s 不把中间画面写入另一条栈', (action) => {
      plugin.push();
      addNode('A');
      if (action === 'redo') plugin.undo();
      const step = plugin.begin()!;
      addNode('temporary');
      expect(plugin[action]()).toBe(true);
      expect(step.commit()).toBe(false);
      expect(plugin[action === 'undo' ? 'redo' : 'undo']()).toBe(true);
      expect(app.getLayer('default')!.find('temporary')).toBeNull();
    });

    it.each(['restore', 'clear', 'reset', 'push', 'unuse'])('%s 丢弃未提交快照', (action) => {
      const step = plugin.begin()!;
      if (action === 'restore') app.restoreFromJSON(app.toJSON());
      if (action === 'clear') app.clear();
      if (action === 'reset') plugin.reset();
      if (action === 'push') plugin.push();
      if (action === 'unuse') {
        app.unuse(plugin);
        expect(plugin.begin()).toBeUndefined();
        app.use(plugin);
      }
      expect(step.commit()).toBe(false);
      expect(plugin.undoCount).toBe(action === 'push' ? 1 : 0);
    });

    it('reset clears all history', () => {
      plugin.push();
      plugin.push();
      plugin.reset();
      expect(plugin.canUndo).toBe(false);
      expect(plugin.canRedo).toBe(false);
    });

    it('respects maxSteps limit', () => {
      const limitedPlugin = historyPlugin({ maxSteps: 3 });
      app.use(limitedPlugin);

      limitedPlugin.push();
      limitedPlugin.push();
      limitedPlugin.push();
      limitedPlugin.push(); // exceeds limit

      expect(limitedPlugin.undoCount).toBeLessThanOrEqual(3);
    });

    it('dispose cleans up', () => {
      plugin.push();
      plugin.dispose();
      expect(plugin.canUndo).toBe(false);
    });
  });
});
