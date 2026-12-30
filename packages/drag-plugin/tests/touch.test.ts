import { expect, it, vi } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';

import { dragPlugin } from '../src/main';

it.for(['lostpointercapture', 'preempt', 'unuse', 'pointerup'])('%s 后可在结束回调中同步卸载，旧指针不会再提交或回滚', (action, { onTestFinished }) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ renderer: 'svg', width: 100, height: 100 }).mount(host);
  onTestFinished(() => {
    app.dispose();
    host.remove();
  });
  const drag = dragPlugin();
  app.use(drag);
  const node = Node.create('rect', { fill: '#f00' });
  node.shape.from(0, 0, 20, 20);
  app.scene.add(node);
  app.scene.update();
  const cancel = vi.fn(() => app.unuse(drag));
  const end = vi.fn(() => app.unuse(drag));
  app.bus.on('drag:cancel', cancel);
  app.bus.on('drag:end', end);
  const send = (type: string, clientX: number, pointerId = 1) => app.observer.renderer.el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: pointerId === 1, pointerId, clientX, clientY: 10 }));

  send('pointerdown', 10, 2);
  expect(drag.getTargets()).toHaveLength(0);
  send('pointerdown', 10);
  send('pointermove', 40);
  send('pointercancel', 60, 2);
  send('lostpointercapture', 60, 2);
  expect(node.translation[0]).toBe(30);
  expect(app.interaction.getOwner('pointer-exclusive')).toBe('drag');

  if (action === 'preempt') {
    app.interaction.register('other', { priority: 50 });
    expect(app.interaction.acquire('pointer-exclusive', 'other')).toBe(true);
  } else if (action === 'unuse') app.unuse(drag);
  else send(action, 40);
  send('pointerup', 40);
  send('lostpointercapture', 40);
  expect(cancel).toHaveBeenCalledTimes(action === 'pointerup' ? 0 : 1);
  expect(end).toHaveBeenCalledTimes(action === 'pointerup' ? 1 : 0);
  expect(node.translation[0]).toBe(action === 'pointerup' ? 30 : 0);
  expect(app.interaction.getOwner('pointer-exclusive')).toBe(action === 'preempt' ? 'other' : null);
  expect(app.interaction.events.listenerCount('interaction:preempted')).toBe(0);
  expect(app.scene.listeners('pointerdown')).toHaveLength(0);
  expect(app.scene.listeners('pointermove')).toHaveLength(0);
  expect(app.getPlugin('drag')).toBeUndefined();
});
