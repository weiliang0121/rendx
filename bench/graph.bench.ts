/**
 * 图编辑器基准：元素增删、依赖追踪（拖节点 → 相连边重建）、查询与快照。
 * 这是 playground 里「拖一个节点」实际走的路径，
 * 元素定义照抄 playground/basic/src/editor/nodes.ts 的结构但做了简化。
 */
import { test } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';
import { createEdge, createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';

import { NullRenderer } from './null-renderer';

import type { EdgeBase, NodeBase } from '@weiliang0121/rendx-graph-plugin';

interface BoxData extends NodeBase {
  label: string;
}

const Box = createNode<BoxData>((ctx, data) => {
  const bg = Node.create('rect', { fill: '#eef2ff', stroke: '#334155' });
  bg.shape.from(0, 0, ctx.width, ctx.height);
  ctx.group.add(bg);

  const text = Node.create('text', { fill: '#0f172a' });
  text.shape.from(data.label, 8, 8);
  ctx.group.add(text);
});

interface LinkData extends EdgeBase {
  color?: string;
}

const Link = createEdge<LinkData>((ctx, data) => {
  const src = ctx.source;
  const tgt = ctx.target;
  if (!src || !tgt) return;

  const sd = src.data as BoxData;
  const td = tgt.data as BoxData;
  const line = Node.create('line', { stroke: data.color ?? '#94a3b8' });
  line.shape.from(sd.x + (sd.width ?? 120) / 2, sd.y + (sd.height ?? 48) / 2, td.x + (td.width ?? 120) / 2, td.y + (td.height ?? 48) / 2);
  ctx.group.add(line);
});

function setup(nodeCount: number, hubEdges: number) {
  const app = new App({ width: 1920, height: 1080, renderer: () => new NullRenderer() as never });
  const graph = graphPlugin();
  app.use(graph);
  graph.register('box', Box);
  graph.register('link', Link);

  for (let i = 0; i < nodeCount; i++) {
    graph.add('box', {
      id: `n-${i}`,
      x: (i % 20) * 180,
      y: Math.floor(i / 20) * 120,
      width: 120,
      height: 48,
      label: `N${i}`,
    });
  }
  // 链式边：n-i → n-(i+1)
  for (let i = 0; i < nodeCount - 1; i++) {
    graph.add('link', { id: `e-${i}`, source: `n-${i}`, target: `n-${i + 1}` });
  }
  // 星型边：n-0 是高连接度节点，拖它时要重建的边最多
  for (let i = 0; i < hubEdges; i++) {
    graph.add('link', { id: `s-${i}`, source: 'n-0', target: `n-${nodeCount - 1 - i}` });
  }
  return graph;
}

const graph = setup(300, 20);
const edgeCount = graph.getEdges().length;

test(`图规模（300 节点 / ${edgeCount} 边）`, async ({ bench }) => {
  await bench('拖拽中心节点：21 条依赖边重建', () => {
    graph.notifyUpdate('n-0');
  }).run();

  await bench('查询中心节点的所有边', () => {
    graph.getEdgesOf('n-0');
  }).run();

  await bench('add 20 个节点 + 全部移除', () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      const id = `tmp-${i}`;
      graph.add('box', { id, x: i * 10, y: 0, width: 120, height: 48, label: 'T' });
      ids.push(id);
    }
    for (const id of ids) graph.remove(id);
  }).run();

  await bench('全图快照（serialize）', () => {
    graph.serialize();
  }).run();
});

test('图查询', async ({ bench }) => {
  await bench('getNodes 全量', () => {
    graph.getNodes();
  }).run();

  await bench('getAll 全量', () => {
    graph.getAll();
  }).run();
});
