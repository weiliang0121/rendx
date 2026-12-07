import {describe, expect, it, vi} from 'vitest';

// happy-dom 没有 Canvas2D：给渲染层一个最小桩
const mockCtx = new Proxy(
  {canvas: document.createElement('canvas'), measureText: () => ({width: 0})},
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

import {App, Node} from 'rendx-engine';
import {connectPlugin} from 'rendx-connect-plugin';
import {historyPlugin} from 'rendx-history-plugin';
import {selectionPlugin} from 'rendx-selection-plugin';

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
  const app = new App({width: 600, height: 400});
  app.mount(host);
  return {app, host};
}

function addRect(app: App, x: number, y: number, w: number, h: number) {
  const node = Node.create('rect', {fill: '#4dabf7'});
  node.shape.from(x, y, w, h);
  app.scene.add(node);
  return node;
}

describe('撤销之后，共享层上的常驻节点还在', () => {
  it('selection + connect + history：undo 之后连线预览线仍在 selection 层上', () => {
    const {app} = createApp();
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
    const {app} = createApp();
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
