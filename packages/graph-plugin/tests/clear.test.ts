import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@weiliang0121/rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    resize() {}
    dispose() {}
    clear() {}
  },
}));
vi.mock('@weiliang0121/rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    resize() {}
    dispose() {}
    clear() {}
  },
}));

import { App, Group, Node } from '@weiliang0121/rendx-engine';
import { createNode, createEdge } from '../src/create';
import { graphPlugin } from '../src/graph';

import type { GraphPlugin } from '../src/graph';

interface CardData {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
}

const Card = createNode<CardData>((ctx, data) => {
  const bg = Node.create('rect', { fill: '#ffffff' });
  bg.shape.from(0, 0, ctx.width, ctx.height);
  bg.name = '__bg__';
  ctx.group.add(bg);

  const label = Node.create('text', { fill: '#333' });
  label.shape.from(data.title, 0, 0);
  label.name = '__title__';
  ctx.group.add(label);
});

const Edge = createEdge((ctx) => {
  const line = Node.create('line');
  line.shape.from(0, 0, 10, 10);
  ctx.group.add(line);
});

/**
 * `clear()` 的契约：清空内容，**但把分组留在场景上**。
 *
 * 分组本身也是 `default` 层里的节点，`app.clear()` 会把它一起摘掉。少了重建这一步，
 * 之后每一次 `graph.add()` 都往一个不在画上的分组里塞节点：不报错、不显示、
 * `find()` 也查不到——这正是「看起来正常，但屏幕上什么都没有」的那类故障。
 */
describe('GraphPlugin.clear()', () => {
  let container: HTMLDivElement;
  let app: App;
  let graph: GraphPlugin;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    app = new App({ width: 800, height: 600 });
    app.mount(container);
    graph = graphPlugin();
    app.use(graph);
    graph.register('card', Card);
    graph.register('edge', Edge);

    return () => {
      app.dispose();
      container.remove();
    };
  });

  const addCard = (id: string, x = 0, y = 0) => graph.add('card', { id, x, y, width: 100, height: 40, title: id });

  it('清空元素表与 state，分组仍在 default 层上', () => {
    addCard('a');
    addCard('b');

    graph.clear();

    expect(graph.count).toBe(0);
    expect(graph.getIds()).toEqual([]);
    expect(app.getState('graph:elements')).toEqual([]);

    const layer = app.getLayer('default')!;
    expect(graph.nodesGroup.parent).toBe(layer);
    expect(graph.edgesGroup.parent).toBe(layer);
    expect(graph.nodesGroup.children).toHaveLength(0);
  });

  it('保留类型注册：清空之后同类型还能直接 add', () => {
    addCard('a');
    graph.clear();

    const el = addCard('c');

    expect(el.id).toBe('c');
    expect(el.group.parent).toBe(graph.nodesGroup);
  });

  it('丢弃旧元素的组：clear 之后不会在分组里留下一批离层前的节点', () => {
    const el = addCard('a');
    expect(graph.nodesGroup.children).toHaveLength(1);

    graph.clear();

    expect(graph.nodesGroup.children).toHaveLength(0);
    // 旧元素已经 dispose，它那个组不再是新分组的孩子
    expect(graph.nodesGroup.children).not.toContain(el.group);
  });

  it('清掉依赖追踪：clear 之后边不会再被旧节点复活', () => {
    addCard('n1');
    addCard('n2', 200, 0);
    graph.add('edge', { id: 'e1', source: 'n1', target: 'n2' });
    expect(graph.getEdges()).toHaveLength(1);

    graph.clear();

    expect(graph.getEdges()).toHaveLength(0);
    // 元素图里没有 n1 了，deps 表也该跟着空
    expect(graph.get('e1')).toBeUndefined();
    expect(graph.nodesGroup.children).toHaveLength(0);
    expect(graph.edgesGroup.children).toHaveLength(0);
  });

  it('app.clear() 之后 graph.add() 的元素仍挂在场景上（分组已重建）', () => {
    addCard('a');

    app.clear();

    const el = addCard('b');

    expect(graph.nodesGroup.parent).toBe(app.getLayer('default'));
    expect(el.group.parent).toBe(graph.nodesGroup);
    // 分组在层上，元素才可能被画出来
    expect(graph.nodesGroup.parent).not.toBeNull();
    expect(app.getLayer('default')!.find('__graph_nodes__')).toBe(graph.nodesGroup);
  });

  it('空图重复 clear 不抛，也不发多余的 graph:removed', () => {
    const handler = vi.fn();
    app.bus.on('graph:removed', handler);

    graph.clear();
    graph.clear();

    expect(handler).not.toHaveBeenCalled();
  });

  it('清掉内容时发一次不带参的 graph:removed（与 batch 收尾一致）', () => {
    const handler = vi.fn();
    app.bus.on('graph:removed', handler);
    addCard('a');

    graph.clear();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]).toEqual([]);
  });

  it('deserialize 走同一条重建路径：摘掉场景里同名的静态副本后只留一对分组', () => {
    addCard('a');
    const data = graph.serialize();

    // restoreFromJSON 会先清空用户内容层，再把分组当普通节点反序列化回来：
    // 带名字、但没有元素记账。这里照同一条路走一遍。
    app.getLayer('default')!.clear();
    const strayNodes = new Group();
    strayNodes.setName('__graph_nodes__');
    app.scene.add(strayNodes);
    const strayEdges = new Group();
    strayEdges.setName('__graph_edges__');
    app.scene.add(strayEdges);

    graph.deserialize(data);

    const layer = app.getLayer('default')!;
    const names = layer.children.map((child) => child.name).filter((name) => name.startsWith('__graph_'));
    expect(names).toEqual(['__graph_edges__', '__graph_nodes__']);
    expect(layer.find('__graph_nodes__')).toBe(graph.nodesGroup);
    expect(graph.has('a')).toBe(true);
  });
});
