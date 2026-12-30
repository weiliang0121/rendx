import { afterEach, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';
import { connectPlugin } from '@weiliang0121/rendx-connect-plugin';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import { historyPlugin } from '@weiliang0121/rendx-history-plugin';
import { zoomPlugin } from '@weiliang0121/rendx-zoom-plugin';

import { BLUE, EMPTY, cleanup, mountApp, near, snapshot } from './helpers';

afterEach(cleanup);

it.each(['canvas', 'svg'] as const)('%s：视口缩放下连线、撤销、重做、移动端点和删除', async (renderer) => {
  const app = mountApp({ renderer, viewport: [0, 0, 100, 100] });
  const graph = graphPlugin();
  const connect = connectPlugin({ lineStyle: { stroke: '#0000ff' } });
  const history = historyPlugin();
  const zoom = zoomPlugin();
  app.use(connect).use(graph).use(history).use(zoom);
  graph.register(
    'box',
    createNode({
      render: ({ group }) => {
        const box = Node.create('rect', { fill: '#ff0000' });
        box.shape.from(0, 0, 10, 10);
        group.add(box);
      },
      traits: { connectable: true },
    }),
  );
  graph.add('box', { id: 'a', x: 5, y: 5 });
  graph.add('box', { id: 'b', x: 35, y: 5 });
  zoom.setZoom(2, 0, 0);
  history.push();

  const surface = app.scene.layers.find((layer) => layer.isEventLayer)!.renderer.el;
  const { left, top } = surface.getBoundingClientRect();
  const pointer = (type: string, x: number) => surface.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: left + x, clientY: top + 40, pointerId: 1 }));
  pointer('pointerdown', 40);
  pointer('pointermove', 160);
  pointer('pointerup', 160);
  app.render();
  const counts = () => [
    app
      .getLayer('default')!
      .getQueue()
      .filter((node) => node.shapeType === 'line').length,
    connect.getConnections().length,
  ];
  expect(counts()).toEqual([1, 1]);
  expect(near((await snapshot(app)).at(100, 40), BLUE)).toBe(true);
  const [original] = connect.getConnections();

  expect(history.undo()).toBe(true);
  expect(counts()).toEqual([0, 0]);
  expect((await snapshot(app)).at(100, 40)).toEqual(EMPTY);
  expect(history.redo()).toBe(true);
  expect(counts()).toEqual([1, 1]);
  const [restored] = connect.getConnections();
  expect(restored.line).not.toBe(original.line);
  expect(restored.source).toBe(graph.get('a')!.group);
  expect(restored.target).toBe(graph.get('b')!.group);

  zoom.setZoom(1, 0, 0);
  graph.get('b')!.update({ y: 35 });
  app.render();
  connect.syncConnections();
  app.render();
  const shot = await snapshot(app);
  expect(near(shot.at(50, 50), BLUE)).toBe(true);
  expect(shot.at(50, 20)).toEqual(EMPTY);

  expect(connect.removeConnection(original.id)).toBe(true);
  app.render();
  expect(counts()).toEqual([0, 0]);
  expect((await snapshot(app)).at(50, 50)).toEqual(EMPTY);
});
