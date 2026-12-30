import { describe, expect, it, vi } from 'vitest';

// happy-dom 没有 Canvas2D：给渲染层一个最小桩
const mockCtx = new Proxy(
  { canvas: document.createElement('canvas'), measureText: () => ({ width: 0 }) },
  {
    get(target, prop) {
      if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
      return vi.fn();
    },
    set(target, prop, value) {
      (target as Record<string | symbol, unknown>)[prop] = value;
      return true;
    },
  },
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).Path2D = class Path2DStub {
  constructor() {}
};
HTMLCanvasElement.prototype.getContext = (() => mockCtx) as never;

import { App, Node } from '@weiliang0121/rendx-engine';
import { connectPlugin } from '@weiliang0121/rendx-connect-plugin';
import { graphPlugin, createNode } from '@weiliang0121/rendx-graph-plugin';
import { historyPlugin } from '@weiliang0121/rendx-history-plugin';
import { selectionPlugin } from '@weiliang0121/rendx-selection-plugin';

/**
 * 三个插件同时在场的生命周期：撤销一次之后，共享层上别人的常驻节点还在吗。
 *
 * `selection` 层同时住着选择框和连线的预览线。`restoreFromJSON()` 保留插件层、
 * 只换用户内容层，所以恢复后这一层里的东西应该原样还在——「预览线只在 install()
 * 挂一次」这个前提要是被破坏，症状是撤销一次之后手在动、屏幕上什么都没有，也不报错。
 *
 * 这条只有把 selection + connect + history 装在一起才跑得出来：单看任何一个包，
 * 另一个都像是「不该动我的节点」。
 */

function createApp() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ width: 600, height: 400 });
  app.mount(host);
  return { app, host };
}

function addRect(app: App, x: number, y: number, w: number, h: number) {
  const node = Node.create('rect', { fill: '#4dabf7' });
  node.shape.from(x, y, w, h);
  app.scene.add(node);
  return node;
}

describe('撤销之后，共享层上的常驻节点还在', () => {
  it('selection + connect + history：undo 之后连线预览线仍在 selection 层上', () => {
    const { app } = createApp();
    const selection = selectionPlugin();
    app.use(selection);
    app.use(connectPlugin());
    const history = historyPlugin();
    app.use(history);

    addRect(app, 10, 10, 50, 50);
    app.render();

    const layer = app.getLayer('selection')!;
    expect(layer.find('connect-preview-line')).toBeTruthy();

    history.push();
    history.undo();

    // 这一层是插件层，restoreFromJSON 不拆它；谁在这里 removeChildren()，
    // 预览线就变成离层节点，之后只改 shape / display 再也画不出来
    expect(layer.find('connect-preview-line')).toBeTruthy();
    expect(app.getLayer('selection')).toBe(layer);
  });

  it('undo 之后选中状态归零，覆盖层容器重建', () => {
    const { app } = createApp();
    const selection = selectionPlugin();
    app.use(selection);
    app.use(connectPlugin());
    const history = historyPlugin();
    app.use(history);

    const node = addRect(app, 10, 10, 50, 50);
    app.render();
    selection.select([node]);
    expect(selection.getSelected()).toEqual([node]);

    const layer = app.getLayer('selection')!;
    const before = layer.find('__sel_boxes__');
    expect((before as Node).children.length).toBeGreaterThan(0);

    history.push();
    history.undo();

    expect(selection.getSelected()).toEqual([]);
    const after = layer.find('__sel_boxes__');
    expect(after).not.toBe(before);
    expect(layer.find('__sel_hover__')).toBeTruthy();
    // 重做栈里那一份也是同一张画，别让它把预览线一起带走
    expect(layer.find('connect-preview-line')).toBeTruthy();
  });
});

const Card = createNode<{ id: string; x: number; y: number; width: number; height: number; title: string }>((ctx, data) => {
  const bg = Node.create('rect', { fill: '#1f2430' });
  bg.shape.from(0, 0, ctx.width, ctx.height);
  bg.name = '__bg__';
  ctx.group.add(bg);
  void data;
});

/**
 * `app.clear()` 会清空所有层——包括图插件自己建的那两个分组。分组也是层里的节点，
 * 不重新挂回去的话，之后每一次 `graph.add()` 都往一个不在画上的分组里塞东西：
 * 不报错、不显示、`find()` 也查不到。这是「clear 之后还能继续用」的关键一步。
 */
describe('app.clear() 之后图插件还能继续用', () => {
  it('clear 之后 add 的元素仍挂在场景上', () => {
    const { app } = createApp();
    const graph = graphPlugin();
    app.use(graph);
    graph.register('card', Card);

    graph.add('card', { id: 'a', x: 10, y: 10, width: 100, height: 40, title: 'A' });
    app.render();

    app.clear();

    const el = graph.add('card', { id: 'b', x: 0, y: 0, width: 100, height: 40, title: 'B' });
    app.render();

    expect(graph.nodesGroup.parent).toBe(app.getLayer('default'));
    expect(el.group.parent).toBe(graph.nodesGroup);
    expect(app.getLayer('default')!.find('__graph_nodes__')).toBe(graph.nodesGroup);
  });

  it('graph + history：clear 之后 undo 能把图恢复回来', () => {
    const { app } = createApp();
    const graph = graphPlugin();
    app.use(graph);
    graph.register('card', Card);
    const history = historyPlugin();
    app.use(history);

    graph.add('card', { id: 'a', x: 10, y: 10, width: 100, height: 40, title: 'A' });
    app.render();
    history.push();

    app.clear();
    expect(graph.count).toBe(0);

    // 快照里存的是 JSON，恢复不依赖被 dispose 的那些节点对象
    expect(() => history.undo()).not.toThrow();
    expect(graph.has('a')).toBe(true);
    expect(graph.nodesGroup.parent).not.toBeNull();
  });
});
