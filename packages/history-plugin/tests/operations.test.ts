import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';
import { createEdge, createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import { historyPlugin } from '../src/main';

import type { GraphPlugin, NodeBase } from '@weiliang0121/rendx-graph-plugin';
import type { HistoryOperation } from '../src/main';

let app: App;
let history: ReturnType<typeof historyPlugin>;

beforeEach(() => {
  app = new App({ renderer: 'svg' }).mount(document.createElement('div'));
  history = historyPlugin();
  app.use(history);
});

afterEach(() => {
  vi.restoreAllMocks();
  app.dispose();
});

function counts() {
  return [history.undoCount, history.redoCount];
}

function move(id: string, before: number, after: number): HistoryOperation {
  function apply(current: App, x: number) {
    const graph = current.getPlugin('graph') as GraphPlugin | undefined;
    const node = graph?.get<NodeBase>(id);
    if (node?.role !== 'node') return false;
    node.update({ x });
  }
  return { undo: (app) => apply(app, before), redo: (app) => apply(app, after) };
}

it('位移记录只保存回调，撤销和重做同步绘制节点及依赖边，不序列化或重建场景', () => {
  const graph = graphPlugin();
  app.use(graph);
  graph.register(
    'block',
    createNode(({ group }) => {
      const rect = Node.create('rect', { fill: 'red' });
      rect.shape.from(0, 0, 10, 10);
      group.add(rect);
    }),
  );
  graph.register(
    'link',
    createEdge(({ group, source, target }) => {
      const line = Node.create('line', { stroke: 'blue' });
      line.shape.from(source!.data.x, 0, target!.data.x, 0);
      group.add(line);
    }),
  );
  const node = graph.add('block', { id: 'a', x: 0, y: 0 });
  graph.add('block', { id: 'b', x: 100, y: 0 });
  graph.add('link', { id: 'ab', source: 'a', target: 'b' });
  node.update({ x: 30 });
  app.render();

  const save = vi.spyOn(app, 'toJSON');
  const restore = vi.spyOn(app, 'restoreFromJSON');
  const render = vi.spyOn(app, 'render');
  const operation = move('a', 0, 30);
  const undo = vi.spyOn(operation, 'undo');
  const redo = vi.spyOn(operation, 'redo');
  expect(history.record(operation)).toBe(true);
  expect(counts()).toEqual([1, 0]);
  expect(undo).not.toHaveBeenCalled();
  expect(redo).not.toHaveBeenCalled();
  expect(render).not.toHaveBeenCalled();

  expect(history.undo()).toBe(true);
  expect(counts()).toEqual([0, 1]);
  expect(undo).toHaveBeenCalledExactlyOnceWith(app);
  expect(app.scene.pick([5, 5])?.parent).toBe(node.group);
  expect(app.container!.querySelector('line')?.getAttribute('x1')).toBe('0');
  expect(history.redo()).toBe(true);
  expect(counts()).toEqual([1, 0]);
  expect(redo).toHaveBeenCalledExactlyOnceWith(app);
  expect(app.scene.pick([35, 5])?.parent).toBe(node.group);
  expect(app.container!.querySelector('line')?.getAttribute('x1')).toBe('30');
  expect(render).toHaveBeenCalledTimes(2);
  expect(save).not.toHaveBeenCalled();
  expect(restore).not.toHaveBeenCalled();
});

it('新增、移动、清空混合入栈，往返两轮始终按 id 找到当前 Graph 元素', () => {
  const graph = graphPlugin();
  app.use(graph);
  graph.register(
    'block',
    createNode(() => {}),
  );
  const step = history.begin()!;
  const original = graph.add('block', { id: 'a', x: 1, y: 0 });
  step.commit();
  original.update({ x: 2 });
  history.record(move('a', 1, 2));
  history.push();
  app.clear();
  const x = () => graph.get<NodeBase>('a')?.data.x;
  for (let i = 0; i < 2; i++) {
    for (const expected of [2, 1, undefined]) {
      expect(history.undo()).toBe(true);
      expect(x()).toBe(expected);
    }
    expect(counts()).toEqual([0, 3]);
    for (const expected of [1, 2, undefined]) {
      expect(history.redo()).toBe(true);
      expect(x()).toBe(expected);
    }
    expect(counts()).toEqual([3, 0]);
  }
  expect(original.mounted).toBe(false);
});

it.each(['undo', 'redo'] as const)('手势中 %s 操作先恢复起始场景，避免临时改动污染回调和另一条栈', (direction) => {
  const check = vi.fn((app: App) => {
    expect(app.scene.getQueue()).toHaveLength(0);
    return true;
  });
  history.record({ undo: check, redo: check });
  if (direction === 'redo') history.undo();
  const step = history.begin()!;
  app.scene.add(Node.create('rect'));
  const render = vi.spyOn(app, 'render');
  expect(history[direction]()).toBe(true);
  expect(step.commit()).toBe(false);
  expect(render).toHaveBeenCalledOnce();
  expect(history[direction === 'undo' ? 'redo' : 'undo']()).toBe(true);
  expect(check).toHaveBeenCalledTimes(direction === 'undo' ? 2 : 3);
});

it('手势中操作拒绝执行时仍绘制已恢复的场景，未开始执行时保留暂存', () => {
  const step = history.begin()!;
  expect(history.undo()).toBe(false);
  expect(step.cancel()).toBe(true);
  history.record(move('missing', 0, 1));
  const pending = history.begin()!;
  app.scene.add(Node.create('rect'));
  const render = vi.spyOn(app, 'render');
  expect(history.undo()).toBe(false);
  expect(app.scene.getQueue()).toHaveLength(0);
  expect(render).toHaveBeenCalledOnce();
  expect(pending.cancel()).toBe(false);
  expect(counts()).toEqual([1, 0]);
});

it.each(['undo', 'redo'] as const)('%s 返回 false 或抛错不移栈，可修复后重试', (direction) => {
  const run = vi.fn<HistoryOperation['undo']>();
  history.push();
  history.record({ undo: run, redo: run });
  history.push();
  history.undo();
  if (direction === 'redo') history.undo();
  const before = counts();
  const render = vi.spyOn(app, 'render');
  run.mockReturnValueOnce(false).mockImplementationOnce(() => {
    throw new Error('failed');
  });
  expect(history[direction]()).toBe(false);
  expect(counts()).toEqual(before);
  expect(() => history[direction]()).toThrow('failed');
  expect(counts()).toEqual(before);
  expect(render).not.toHaveBeenCalled();
  expect(history[direction]()).toBe(true);
  expect(counts()).toEqual(before.reverse());
  expect(render).toHaveBeenCalledOnce();
});

it('重放期间的事件不能递归修改历史，快照恢复失败后仍可重试', () => {
  const nested = vi.fn(() => {
    history.push();
    expect(history.record(move('x', 0, 1))).toBe(false);
    expect(history.begin()).toBeUndefined();
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
  });
  history.record({ undo: nested, redo: nested });
  history.push();
  app.use({ name: 'watch', install() {}, afterRestore: nested });
  vi.spyOn(app, 'restoreFromJSON').mockImplementationOnce(() => {
    throw new Error('restore');
  });
  expect(() => history.undo()).toThrow('restore');
  expect(counts()).toEqual([2, 0]);
  expect(history.undo()).toBe(true);
  expect(history.undo()).toBe(true);
  expect(counts()).toEqual([0, 2]);
  expect(history.redo()).toBe(true);
  expect(history.redo()).toBe(true);
  expect(counts()).toEqual([2, 0]);
  expect(nested).toHaveBeenCalledTimes(4);
});

it('共用步数上限，取消保留重做，新操作使旧暂存和重做失效', () => {
  app.unuse(history);
  history = historyPlugin({ maxSteps: 2 });
  app.use(history);
  const operation = { undo: vi.fn(), redo: vi.fn() };
  history.push();
  history.record(operation);
  history.begin()!.commit();
  expect(counts()).toEqual([2, 0]);
  history.undo();
  history.undo();
  expect(operation.undo).toHaveBeenCalledOnce();
  expect(history.undo()).toBe(false);
  expect(history.begin()!.cancel()).toBe(true);
  expect(counts()).toEqual([0, 2]);
  expect(history.redo()).toBe(true);
  expect(operation.redo).toHaveBeenCalledOnce();
  const pending = history.begin()!;
  history.record(operation);
  expect(pending.commit()).toBe(false);
  expect(counts()).toEqual([2, 0]);
});

it('未安装、卸载或步数上限为零时不保留操作', () => {
  const disabled = historyPlugin({ maxSteps: 0 });
  const operation = move('x', 0, 1);
  expect(disabled.record(operation)).toBe(false);
  history.record(operation);
  app.unuse(history);
  expect(history.record(operation)).toBe(false);
  expect(counts()).toEqual([0, 0]);
  app.use(disabled);
  expect(disabled.record(operation)).toBe(false);
  expect(disabled.canUndo).toBe(false);
});

it.each(['reset', 'unuse'] as const)('回调中 %s 后不会把操作写回栈', (action) => {
  history.record({
    undo: () => {
      if (action === 'reset') history.reset();
      else app.unuse(history);
    },
    redo: vi.fn(),
  });
  expect(history.undo()).toBe(false);
  if (action === 'unuse') app.use(history);
  expect(counts()).toEqual([0, 0]);
  history.push();
  expect(history.undo()).toBe(true);
});

it('恢复手势起点时切换文档并重置历史，不再执行旧操作', () => {
  const undo = vi.fn();
  history.record({ undo, redo: vi.fn() });
  history.begin();
  app.use({ name: 'switch', install() {}, afterRestore: () => history.reset() });
  expect(history.undo()).toBe(false);
  expect(undo).not.toHaveBeenCalled();
  expect(counts()).toEqual([0, 0]);
});

it('无效回调不入栈，异步结果不移栈', () => {
  history.push();
  history.undo();
  // @ts-expect-error JavaScript 调用方可能漏传 redo。
  expect(() => history.record({ undo() {} })).toThrow(TypeError);
  expect(counts()).toEqual([0, 1]);
  // @ts-expect-error 异步回调在类型和运行时都不受支持。
  history.record({ async undo() {}, redo() {} });
  expect(() => history.undo()).toThrow(/synchronous/);
  expect(counts()).toEqual([1, 0]);
});
