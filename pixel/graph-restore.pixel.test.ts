import { afterEach, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import { historyPlugin } from '@weiliang0121/rendx-history-plugin';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

function square(name: string, color: string) {
  const rect = Node.create('rect', { fill: color });
  rect.setName(name);
  rect.shape.from(0, 0, 20, 20);
  return rect;
}

const block = createNode(({ group }, data) => group.add(square(data.id, 'red')));

it.each(['canvas', 'svg'] as const)('%s：撤销与重做保留 Graph 分组和普通节点的绘制、拾取顺序', async (renderer) => {
  const app = mountApp({ renderer });
  const graph = graphPlugin();
  const history = historyPlugin();
  app.use(graph).use(history);
  const layer = app.getLayer('default')!;
  layer.spatialIndex = true;
  graph.register('block', block);
  graph.add('block', { id: 'a', x: 0, y: 0 });
  layer.add(square('between', 'blue'), 1);
  app.scene.add(square('top', 'blue'));

  const inspect = async (hasB: boolean) => {
    const shot = await snapshot(app);
    expect(shot.at(5, 5)).toEqual(BLUE);
    expect(shot.at(45, 45)).toEqual(hasB ? RED : EMPTY);
    expect(layer.pick([5, 5])?.name).toBe('top');
    expect(layer.pick([45, 45])?.name).toBe(hasB ? 'b' : undefined);
    expect(layer.getQueue().map((node) => node.name)).toEqual(hasB ? ['between', 'a', 'b', 'top'] : ['between', 'a', 'top']);
  };

  app.render();
  await inspect(false);
  history.push();
  graph.add('block', { id: 'b', x: 40, y: 40 });
  app.render();
  await inspect(true);
  expect(history.undo()).toBe(true);
  await inspect(false);
  expect(history.redo()).toBe(true);
  await inspect(true);
});

it.each(['canvas', 'svg'] as const)('%s：载入无 Graph 数据的场景后不再绘制旧元素，新元素可见且可拾取', async (renderer) => {
  const app = mountApp({ renderer });
  app.scene.add(square('plain', 'blue'));
  const plain = app.toJSON();
  const graph = graphPlugin();
  app.use(graph);
  graph.register('block', block);
  graph.add('block', { id: 'old', x: 40, y: 40 });
  app.render();
  expect((await snapshot(app)).at(45, 45)).toEqual(RED);

  app.restoreFromJSON(plain);
  graph.add('block', { id: 'new', x: 80, y: 80 });
  app.render();
  const shot = await snapshot(app);
  expect(shot.at(5, 5)).toEqual(BLUE);
  expect(shot.at(45, 45)).toEqual(EMPTY);
  expect(shot.at(85, 85)).toEqual(RED);
  expect(app.scene.pick([45, 45])).toBeUndefined();
  expect(app.scene.pick([85, 85])?.name).toBe('new');
});

it.each(['canvas', 'svg'] as const)('%s：撤销与重做恢复原地更新和整体替换的嵌套颜色', async (renderer) => {
  const app = mountApp({ renderer });
  const graph = graphPlugin();
  const history = historyPlugin();
  app.use(graph).use(history);
  const data = { id: 'a', x: 0, y: 0, config: { color: 'red' } };
  graph.register(
    'custom',
    createNode<typeof data>(({ group }, item) => group.add(square(item.id, item.config.color))),
  );
  const el = graph.add('custom', data);
  history.push();
  const config = el.data.config;
  config.color = 'blue';
  el.update({ x: 2, config });
  app.render();
  expect((await snapshot(app)).at(5, 5)).toEqual(BLUE);
  history.push();
  el.update({ config: { color: 'red' } });

  expect(history.undo()).toBe(true);
  expect((await snapshot(app)).at(5, 5)).toEqual(BLUE);
  expect(history.undo()).toBe(true);
  expect((await snapshot(app)).at(5, 5)).toEqual(RED);
  expect(history.redo()).toBe(true);
  expect((await snapshot(app)).at(5, 5)).toEqual(BLUE);
  expect(history.redo()).toBe(true);
  expect((await snapshot(app)).at(5, 5)).toEqual(RED);
});
