import { expect, it, vi } from 'vitest';

import { App, InteractionManager, Node, bindPointerEnd, isSecondaryTouch } from '../src/main';

function touch(type: string, pointerId = 1, x = 10) {
  return new PointerEvent(type, { pointerId, pointerType: 'touch', isPrimary: pointerId === 1, bubbles: true, clientX: x, clientY: 10 });
}

it('保留宿主的滚动设置，场景派发次触点但不改变主触点的悬停目标', ({ onTestFinished }) => {
  const host = document.createElement('div');
  host.style.touchAction = 'pan-y';
  const app = new App({ renderer: 'svg', width: 100, height: 100, touchAction: 'none' }).mount(host);
  onTestFinished(() => app.dispose());
  expect(host.style.touchAction).toBe('pan-y');
  expect(app.container!.style.touchAction).toBe('none');
  const node = Node.create('rect', { fill: '#f00' });
  node.shape.from(0, 0, 25, 25);
  app.scene.add(node);
  app.scene.update();
  const leave = vi.fn();
  const move = vi.fn();
  const cancel = vi.fn();
  node.on('pointerleave', leave);
  app.scene.on('pointermove', move);
  app.scene.on('pointercancel', cancel);
  const surface = app.observer.renderer.el;
  surface.dispatchEvent(touch('pointermove'));
  surface.dispatchEvent(touch('pointermove', 2, 60));
  surface.dispatchEvent(touch('pointercancel', 2, 60));
  expect(move).toHaveBeenCalledTimes(2);
  expect(leave).not.toHaveBeenCalled();
  expect(app.observer.dispatcher.last?.target).toBe(node);
  surface.dispatchEvent(touch('pointercancel'));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(app.observer.dispatcher.last).toBeNull();

  app.observer.unbindEvents();
  app.observer.feats.click = false;
  app.observer.bindEvents();
  surface.dispatchEvent(touch('pointercancel'));
  expect(cancel).toHaveBeenCalledTimes(2);
});

it('单指过滤仅作用于明确的次触点，合成事件和笔输入仍可使用', () => {
  expect(isSecondaryTouch(touch('pointerdown', 2))).toBe(true);
  expect(isSecondaryTouch(touch('pointerdown'))).toBe(false);
  expect(isSecondaryTouch(new PointerEvent('pointerdown', { pointerType: 'pen' }))).toBe(false);
  expect(isSecondaryTouch(new Event('pointerdown'))).toBe(false);
  expect(isSecondaryTouch()).toBe(false);
});

it('失去活动指针捕获时取消，正常松手后的隐式释放不会二次取消', ({ onTestFinished }) => {
  const interaction = new InteractionManager();
  let id: number | undefined = 1;
  const end = vi.fn(() => {
    id = undefined;
  });
  const cancel = vi.fn(() => {
    id = undefined;
  });
  const off = bindPointerEnd(interaction, 'test', { pointerId: () => id, end, cancel });
  onTestFinished(off);
  const el = document.createElement('div');
  document.body.appendChild(el);
  onTestFinished(() => el.remove());
  el.addEventListener('lostpointercapture', (event) => event.stopPropagation());
  el.dispatchEvent(touch('lostpointercapture', 2));
  expect(cancel).not.toHaveBeenCalled();
  el.dispatchEvent(touch('lostpointercapture'));
  expect(cancel).toHaveBeenCalledOnce();
  id = 1;
  el.dispatchEvent(touch('pointerup'));
  el.dispatchEvent(touch('lostpointercapture'));
  expect(end).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledOnce();
});

it('页面隐藏时中断，解除绑定后一并移除窗口、文档与抢占监听', ({ onTestFinished }) => {
  const interaction = new InteractionManager();
  const cancel = vi.fn();
  const end = vi.fn();
  const off = bindPointerEnd(interaction, 'test', { pointerId: () => 1, end, cancel });
  onTestFinished(off);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  onTestFinished(() => hidden.mockRestore());
  document.dispatchEvent(new Event('visibilitychange'));
  expect(cancel).not.toHaveBeenCalled();
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pagehide'));
  expect(cancel).toHaveBeenCalledTimes(2);
  off();
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'pagehide']) window.dispatchEvent(touch(type));
  document.dispatchEvent(new Event('visibilitychange'));
  interaction.events.emit('interaction:preempted', { channel: 'pointer-exclusive', preempted: 'test', by: 'other' });
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(end).not.toHaveBeenCalled();
});
