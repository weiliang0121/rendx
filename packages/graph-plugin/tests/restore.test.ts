import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App, Group, Node } from '@weiliang0121/rendx-engine';
import { createEdge, createNode, graphPlugin } from '../src/main';

import type { GraphPlugin } from '../src/main';

let app: App;
let graph: GraphPlugin;
const block = createNode(({ group }) => {
  const rect = Node.create('rect', { fill: 'red' });
  rect.shape.from(0, 0, 10, 10);
  group.add(rect);
});

beforeEach(() => {
  app = new App({ renderer: 'svg' }).mount(document.createElement('div'));
  graph = graphPlugin();
  app.use(graph);
  graph.register('block', block);
});

afterEach(() => {
  vi.restoreAllMocks();
  app.dispose();
});

it('恢复 Graph 分组时保留同层普通图形的顺序与分组变换，不碰其他层的同名分组', () => {
  const layer = app.getLayer('default')!;
  layer.add(new Group().setName('bottom'), 0);
  layer.add(new Group().setName('middle'), 2);
  layer.add(new Group().setName('top'));
  app.addLayer('extra', 1).add(new Group().setName('__graph_nodes__'));
  graph.nodesGroup.translate(5, 6).setZ(2);
  graph.add('block', { id: 'a', x: 0, y: 0 });
  const saved = app.toJSON();
  const order = layer.children.map((child) => child.name);

  app.clear();
  app.restoreFromJSON(saved);
  expect(layer.children.map((child) => child.name)).toEqual(order);
  expect(graph.nodesGroup.z).toBe(2);
  expect([...graph.nodesGroup.translation]).toEqual([5, 6]);
  expect(app.getLayer('extra')!.has('__graph_nodes__')).toBe(true);
  expect(layer.getQueue()).toHaveLength(1);
});

it('恢复普通场景时，早于 Graph 注册的插件也不会重绑旧元素，新增元素进入新场景', () => {
  const plain = new App({ renderer: 'svg' });
  plain.scene.add(new Group().setName('plain'));
  const saved = plain.toJSON();
  plain.dispose();
  app.unuse(graph);
  const rebound = vi.fn(() => [graph.get('old')?.id, app.getState('graph:elements')]);
  app.use({ name: 'reader', install() {}, afterRestore: rebound }).use(graph);
  const cleanup = vi.fn();
  graph.register('block', block);
  graph.register(
    'old',
    createNode(({ onCleanup }) => onCleanup(cleanup)),
  );
  const old = graph.add('old', { id: 'old', x: 1, y: 2 });
  app.restoreFromJSON(saved);
  expect(rebound).toHaveReturnedWith([undefined, []]);
  expect(cleanup).toHaveBeenCalledOnce();
  expect(old.mounted).toBe(false);
  expect(graph.getIds()).toEqual([]);
  const layer = app.getLayer('default')!;
  expect(layer.has('plain')).toBe(true);
  expect(graph.edgesGroup.parent).toBe(layer);
  expect(graph.nodesGroup.parent).toBe(layer);
  const next = graph.add('block', { id: 'new', x: 3, y: 4 });
  expect(layer.find('new', true)).toBe(next.group);
  expect(app.getState('graph:elements')).toEqual(['new']);
  expect(layer.getQueue()).toHaveLength(1);
});

it('卸载仅摘掉本插件的分组，可重复安装和复用元素 id', () => {
  const layer = app.getLayer('default')!;
  const plain = new Group().setName('plain');
  layer.add(plain);
  let previous: Group | undefined;
  for (let i = 0; i < 3; i++) {
    const el = graph.add('block', { id: 'a', x: 0, y: 0 });
    expect(layer.find('a', true)).toBe(el.group);
    if (previous) expect(app.interaction.queryTraits(previous)).toEqual({});
    expect(app.interaction.queryTraits(el.group).draggable).toBe(true);
    previous = el.group;
    app.unuse(graph);
    expect(el.mounted).toBe(false);
    expect(layer.children.map((child) => child.name)).toEqual(['plain']);
    expect(layer.find('plain')).toBe(plain);
    expect(layer.getQueue()).toHaveLength(0);
    graph = graphPlugin();
    app.use(graph);
    graph.register('block', block);
  }
});

it('恢复完整快照时尊重宿主显式调整的分组顺序', () => {
  const layer = app.getLayer('default')!;
  layer.add(graph.nodesGroup, 0);
  layer.add(new Group().setName('middle'), 1);
  app.restoreFromJSON(app.toJSON());
  expect(layer.children.map((child) => child.name)).toEqual(['__graph_nodes__', 'middle', '__graph_edges__']);
});

it('安装只挂完边组就失败时，回滚保留已有的同名节点组', () => {
  app.unuse(graph);
  const group = new Group().setName('__graph_nodes__');
  app.scene.add(group);
  expect(() => app.use(graphPlugin())).toThrow(/already used/);
  const layer = app.getLayer('default')!;
  expect(layer.find('__graph_nodes__')).toBe(group);
  expect(layer.has('__graph_edges__')).toBe(false);
});

it('原地修改或替换嵌套对象不污染快照，多次恢复也不复用快照中的数组和依赖', () => {
  const config = { rows: [{ label: 'before' }] };
  const old = graph.add('block', { id: 'a', x: 0, y: 0, config, alias: config }, { deps: ['b'] });
  const saved = app.toJSON();
  config.rows[0].label = 'mutated';
  old.update({ config });
  old.update({ config: { rows: [{ label: 'replaced' }] } });

  for (let i = 0; i < 2; i++) {
    app.restoreFromJSON(saved);
    const current = graph.get<{ config: typeof config; alias: typeof config }>('a')!;
    expect(current.data.config.rows).toEqual([{ label: 'before' }]);
    expect(current.data.alias).toBe(current.data.config);
    expect(current.deps).toEqual(['b']);
    current.data.config.rows.push({ label: 'extra' });
    current.deps.push('c');
  }
});

it('缺少类型时按类型警告，已注册的节点先于边重建，批量只发一次新增事件', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const added = vi.fn();
  app.bus.on('graph:added', added);
  const draw = vi.fn();
  graph.register(
    'link',
    createEdge(({ source }) => draw(source?.id)),
  );
  graph.deserialize({
    elements: [
      { typeName: 'link', data: { id: 'e', source: 'a', target: 'a' } },
      { typeName: 'missing', data: { id: 'x' } },
      { typeName: 'missing', data: { id: 'y' } },
      { typeName: 'block', data: { id: 'a', x: 0, y: 0 } },
    ],
  });
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('missing'));
  expect(draw).toHaveBeenCalledExactlyOnceWith('a');
  expect(added).toHaveBeenCalledOnce();
  expect(app.getState('graph:elements')).toEqual(['a', 'e']);
});

it('删除快照中的 Graph 数据后，默认层里的静态副本一并清空', () => {
  graph.add('block', { id: 'a', x: 0, y: 0 });
  const saved = app.toJSON();
  delete saved.plugins!.graph;
  app.restoreFromJSON(saved);
  const layer = app.getLayer('default')!;
  expect(graph.getIds()).toEqual([]);
  expect(layer.getQueue()).toHaveLength(0);
  expect(layer.find('__graph_nodes__')).toBe(graph.nodesGroup);
  expect(layer.find('__graph_edges__')).toBe(graph.edgesGroup);
});

it('直接 clear 重新创建分组并保留与普通图形之间的顺序', () => {
  const layer = app.getLayer('default')!;
  graph.add('block', { id: 'a', x: 0, y: 0 });
  layer.add(new Group().setName('plain'), 1);
  const previous = graph.nodesGroup;
  previous.setDisplay(false);
  graph.clear();
  expect(graph.nodesGroup).not.toBe(previous);
  expect(graph.nodesGroup.display).toBe(true);
  expect(layer.children.map((child) => child.name)).toEqual(['__graph_edges__', 'plain', '__graph_nodes__']);
});

it('快照支持透明代理中的普通数据，同时兼容函数和类实例字段', () => {
  const item = new Proxy({ enabled: false }, {});
  const config = new Proxy({ items: new Proxy([item], {}) }, {});
  class Service {}
  const service = new Service();
  const action = vi.fn();
  graph.add('block', { id: 'a', x: 0, y: 0, config, service, action });
  const saved = graph.serialize();
  item.enabled = true;
  graph.deserialize(saved);
  const current = graph.get('a')!;
  expect(current.data.config).toEqual({ items: [{ enabled: false }] });
  expect(current.data.service).toBe(service);
  expect(current.data.action).toBe(action);
});

it('运行环境未提供 structuredClone 时仍能反复读写普通业务数据', () => {
  vi.stubGlobal('structuredClone', undefined);
  try {
    const row = Object.assign(Object.create(null), { title: 'before' });
    graph.add('block', { id: 'a', x: 0, y: 0, row });
    const saved = graph.serialize();
    row.title = 'after';
    graph.deserialize(saved);
    expect(graph.get('a')!.data.row).toEqual({ title: 'before' });
  } finally {
    vi.unstubAllGlobals();
  }
});
