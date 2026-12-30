import { afterEach, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';
import { zoomPlugin } from '@weiliang0121/rendx-zoom-plugin';
import { dragPlugin } from '@weiliang0121/rendx-drag-plugin';
import { cleanup, mountApp, snapshot, RED } from './helpers';

afterEach(cleanup);

it.each(['space', 'middle'])('%s 平移独占当前指针，移动不改变节点本地坐标', (mode) => {
  const app = mountApp();
  const n = Node.create('rect', { fill: 'red' });
  n.shape.from(0, 0, 100, 100);
  app.scene.add(n);
  const zoom = zoomPlugin();
  app.use(dragPlugin()).use(zoom);
  app.render();
  const surface = app.scene.layers.find((l) => l.isEventLayer)!.renderer.el;
  const { left, top } = surface.getBoundingClientRect();
  const send = (type: string, id: number, x: number) => surface.dispatchEvent(new PointerEvent(type, { bubbles: true, button: mode === 'middle' ? 1 : 0, pointerId: id, clientX: left + x, clientY: top + 10 }));
  if (mode === 'space') window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
  send('pointerdown', 1, 10);
  send('pointermove', 2, 20);
  send('pointercancel', 2, 20);
  expect(zoom.getPan()).toEqual([0, 0]);
  send('pointermove', 1, 40);
  expect(zoom.getPan()).toEqual([30, 0]);
  expect(app.getState('drag:dragging')).toBe(false);
  expect(n.translation[0]).toBe(0);
  expect(app.interaction.getOwner('pointer-exclusive')).toBe('zoom');
  window.dispatchEvent(new Event('pointerup'));
  expect(zoom.isPanning()).toBe(false);
  expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
});

it.each(['canvas', 'svg'] as const)('%s 调整画布大小后场景与缩放插件仍共享同一变换', async (renderer) => {
  const app = mountApp({ renderer });
  const rect = Node.create('rect', { fill: 'red' });
  rect.shape.from(20, 20, 10, 10);
  app.scene.add(rect);
  const zoom = zoomPlugin();
  app.use(zoom);
  zoom.setZoom(2, 0, 0);
  zoom.panBy(10, 0);
  app.resize(300, 300);
  app.render();
  expect(zoom.getZoom()).toBe(2);
  expect((await snapshot(app)).at(60, 50)).toEqual(RED);
  expect(app.scene.pick([60, 50])).toBe(rect);
  expect(rect.getWorldBBox()?.x).toBe(50);
  zoom.panBy(1, 0);
  expect(rect.getWorldBBox()?.x).toBe(51);
});

it.each([
  ['M10 100 Q50 0 90 100 T170 100Z', 120, 126],
  ['M10 100 C30 0 60 0 90 100 S150 100 170 100Z', 120, 126],
  ['M10 100 A10 10 0 0 0 170 100Z', 120, 126],
  ['M50 100 A40 10 90 0 0 70 100Z', 60, 128],
  ['M0 0 A50 50 0 1 0 10 0Z', 5, 90],
] as const)('弧线与平滑曲线跨视口的可见部分能命中 %s', async (d, x, y) => {
  const app = mountApp();
  const node = Node.create('path', { fill: 'red' });
  node.shape.from(d);
  node.translate(0, 5 - y);
  app.scene.add(node);
  app.render();
  expect((await snapshot(app)).at(x, 5)).toEqual(RED);
  expect(app.scene.pick([x, 5])).toBe(node);
});
