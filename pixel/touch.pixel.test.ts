import { afterEach, expect, it } from 'vitest';
import { cdp, server } from 'vitest/browser';
import { Node } from '@weiliang0121/rendx-engine';
import { dragPlugin } from '@weiliang0121/rendx-drag-plugin';
import { connectPlugin } from '@weiliang0121/rendx-connect-plugin';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';

import { EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

import type { App, SimulatedEvent } from '@weiliang0121/rendx-engine';

afterEach(cleanup);

// 只有 Chromium 支持通过 CDP 发送可信的多点触控和系统取消。
const chromium = it.runIf(server.browser === 'chromium');

// 让 Chromium 自行生成 PointerEvent、主触点标志和隐式捕获，坐标相对顶层视口。
function touches(app: App) {
  const surface = app.observer.renderer.el.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const session = cdp();
  return (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', ...points: [number, number][]) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ id, x: x + surface.left + (frame?.left ?? 0), y: y + surface.top + (frame?.top ?? 0) })),
    });
}

chromium.each(['canvas', 'svg'] as const)('%s：次触点不能从等待拖拽的主触点抢走手势，系统取消后位置和像素一起复原', async (renderer) => {
  const app = mountApp({ renderer, touchAction: 'none' });
  const drag = dragPlugin();
  const connect = connectPlugin();
  const graph = graphPlugin();
  app.use(connect).use(graph).use(drag);
  const rect = Node.create('rect', { fill: '#ff0000' });
  rect.shape.from(10, 10, 40, 40);
  app.scene.add(rect);
  graph.register(
    'port',
    createNode({
      traits: { connectable: true },
      render: ({ group }) => {
        const port = Node.create('circle', { fill: '#0000ff' });
        port.shape.from(0, 0, 20);
        group.add(port);
      },
    }),
  );
  graph.add('port', { id: 'p', x: 150, y: 150 });
  app.render();
  const down: boolean[] = [];
  const cancelled: boolean[] = [];
  const record =
    (flags: boolean[]) =>
    ({ nativeEvent }: SimulatedEvent) => {
      const event = nativeEvent as PointerEvent;
      if (event.isTrusted && event.pointerType === 'touch') flags.push(event.isPrimary);
    };
  app.scene.on('pointerdown', record(down));
  app.scene.on('pointercancel', record(cancelled));
  const events: string[] = [];
  for (const name of ['drag:cancel', 'drag:end', 'connect:start']) app.bus.on(name, () => events.push(name));
  const touch = touches(app);
  await touch('touchStart', [30, 30]);
  await touch('touchStart', [30, 30], [150, 150]);
  expect(down).toEqual([true, false]);
  expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
  await touch('touchMove', [110, 30], [150, 110]);
  await expect.poll(() => drag.isDragging()).toBe(true);
  app.render();
  const active = await snapshot(app);
  expect(active.at(110, 30)).toEqual(RED);
  expect(active.at(30, 30)).toEqual(EMPTY);

  await touch('touchCancel');
  await expect.poll(() => cancelled.length).toBe(2);
  expect(cancelled).toContain(true);
  expect(cancelled).toContain(false);
  expect(events).toEqual(['drag:cancel']);
  expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
  app.render();
  const restored = await snapshot(app);
  expect(restored.at(30, 30)).toEqual(RED);
  expect(restored.at(110, 30)).toEqual(EMPTY);

  // 下一次主触点可以正常使用端口。取消回调中卸载也不能重复取消。
  app.bus.on('connect:cancel', () => {
    events.push('connect:cancel');
    app.unuse(connect);
  });
  await touch('touchStart', [150, 150]);
  expect(connect.isConnecting()).toBe(true);
  await touch('touchCancel');
  await expect.poll(() => app.getPlugin('connect')).toBeUndefined();
  expect(events).toEqual(['drag:cancel', 'connect:start', 'connect:cancel']);
  expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
});

chromium('默认保留页面滚动，浏览器接管滑动时取消等待中的手势', async () => {
  const app = mountApp();
  const drag = dragPlugin({ threshold: 200 });
  app.use(drag);
  const host = app.container!.parentElement!;
  host.style.height = '160px';
  host.style.overflowY = 'auto';
  const rect = Node.create('rect', { fill: '#ff0000' });
  rect.shape.from(0, 0, 200, 200);
  app.scene.add(rect);
  app.render();
  expect(app.container!.style.touchAction).toBe('');
  const cancelled: string[] = [];
  app.scene.on('pointercancel', ({ nativeEvent }: SimulatedEvent) => cancelled.push((nativeEvent as PointerEvent).pointerType));
  const touch = touches(app);
  await touch('touchStart', [50, 130]);
  expect(drag.getTargets()).toHaveLength(1);
  await touch('touchMove', [50, 80]);
  await touch('touchMove', [50, 30]);
  await touch('touchEnd');
  await expect.poll(() => host.scrollTop).toBeGreaterThan(0);
  expect(cancelled).toEqual(['touch']);
  expect(drag.getTargets()).toHaveLength(0);
  expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
});
