import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { BoundingBox } from '@weiliang0121/rendx-bounding';
import { App, ClipBoxTransform, Node } from '../src/main';

function setup() {
  const app = new App({ renderer: 'svg', width: 200, height: 100 });
  onTestFinished(() => app.dispose());
  const node = Node.create('rect', { fill: 'red', opacity: 1 });
  node.shape.from(0, 0, 100, 20);
  app.scene.add(node);
  app.render();
  return { app, node };
}

describe('动画中断与收尾', () => {
  it('完成回调移除当前节点时，同一帧的兄弟节点仍然会推进和收尾', () => {
    const { app, node } = setup();
    const sibling = Node.create('rect');
    sibling.shape.from(0, 20, 30, 20);
    app.scene.add(sibling);
    const order: string[] = [];
    node
      .useTransform()
      .transform!.translate(20, 10)
      .duration(10)
      .onComplete(() => {
        order.push('first');
        node.parent!.remove(node);
      });
    sibling
      .useTransform()
      .transform!.translate(45, 25)
      .duration(10)
      .onComplete(() => order.push('second'));
    app.advance(0);
    app.advance(11);
    app.advance(12);
    expect(order).toEqual(['first', 'second']);
    expect(node.parent).toBeNull();
    expect(sibling.transform!.active).toBe(false);
  });

  it('延迟中、运行中暂停均停止调度，恢复时不计入暂停时间', () => {
    const { app, node } = setup();
    const move = node.useTransform().transform!.translate(100, 0).delay(40).duration(100);
    const draw = vi.spyOn(app.getLayer('default')!, 'draw');
    app.advance(0);
    app.advance(20);
    move.pause().pause();
    expect(move.paused).toBe(true);
    expect(app.advance(500)).toBe(false);
    move.resume().resume();
    expect(app.advance(1000)).toBe(true);
    expect(app.advance(1019)).toBe(true);
    expect(draw).not.toHaveBeenCalled();
    app.advance(1060);
    expect(node.translation[0]).toBe(40);
    move.pause();
    expect(app.advance(2000)).toBe(false);
    expect(draw).toHaveBeenCalledTimes(1);
    move.resume();
    app.advance(3000);
    expect(node.translation[0]).toBe(40);
    app.advance(3061);
    expect(node.translation[0]).toBe(100);
    expect(app.advance(3070)).toBe(false);
  });

  it('取消保留当前画面，换目标时不再写上一段的通道', () => {
    const { app, node } = setup();
    const done = vi.fn();
    const move = node.useTransform().transform!.translate(100, 0).rotate(2).duration(100).onComplete(done);
    const fade = node.attrs.useTransform().transform!.attr('opacity', 0).duration(100).onComplete(done);
    app.advance(0);
    app.advance(50);
    move.cancel().finish();
    fade.pause().cancel().resume();
    expect(app.advance(500)).toBe(false);
    expect(node.translation[0]).toBe(50);
    expect(node.attrs.get('opacity')).toBe(0.5);
    node.rotate(5);
    node.attrs.set('opacity', 1);
    move.translate(0, 0);
    fade.attr('strokeOpacity', 0);
    app.advance(600);
    app.advance(650);
    expect(node.translation[0]).toBe(25);
    expect(node.rotation).toBe(5);
    expect(node.attrs.get('opacity')).toBe(1);
    move.finish();
    fade.finish();
    expect(done).not.toHaveBeenCalled();
  });

  it('等待期间可以取消或直接完成，完成回调同步读到终值且只执行一次', () => {
    const { app, node } = setup();
    const done = vi.fn(() => [node.translation[0], node.rotation, node.scaling[1]]);
    const move = node.useTransform().transform!.translate(40, 0).delay(50).duration(100).repeat(true).onComplete(done);
    app.advance(0);
    move.cancel();
    expect(app.advance(10)).toBe(false);
    expect(node.translation[0]).toBe(0);
    expect(done).not.toHaveBeenCalled();
    move.translate(70, 0).rotate(1).scale(2, 3).onComplete(done);
    app.advance(20);
    move.pause().finish().finish().cancel();
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveReturnedWith([70, 1, 3]);
    expect(move.active).toBe(false);
    expect(move.paused).toBe(false);
    expect(app.advance(30)).toBe(true);
    expect(app.advance(40)).toBe(false);
  });

  it('循环边界不通知完成，停止循环后回调可以沿用同一实例启动下一段', () => {
    const { app, node } = setup();
    const fade = node.attrs.useTransform().transform!.attr('opacity', 0).duration(10).repeat(true);
    const done = vi.fn();
    const next = vi.fn(() => {
      expect(node.attrs.get('opacity')).toBe(0);
      fade.attr('opacity', 1).onComplete(done);
    });
    fade.onComplete(next);
    for (const t of [0, 11, 12]) expect(app.advance(t)).toBe(true);
    expect(node.attrs.get('opacity')).toBe(1);
    expect(next).not.toHaveBeenCalled();
    fade.repeat(false);
    app.advance(23);
    expect(app.advance(24)).toBe(true);
    expect(next).toHaveBeenCalledTimes(1);
    app.advance(25);
    app.advance(36);
    expect(app.advance(37)).toBe(false);
    expect(node.attrs.get('opacity')).toBe(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each(['arc', 'sector'] as const)('%s 中途改目标从当前角度开始，收尾刷新路径', (kind) => {
    const shape = kind === 'arc' ? Node.create('arc').shape : Node.create('sector').shape;
    shape.from(30, 1, 2, 1, 1);
    const done = vi.fn();
    const motion = shape.useTransform().transform!.startAngle(0).endAngle(3).duration(100).onComplete(done);
    shape.tick(0);
    shape.tick(50);
    motion.startAngle(1);
    shape.tick(60);
    expect(shape.startAngle).toBe(0.5);
    shape.tick(110);
    expect(shape.startAngle).toBe(0.75);
    shape.build();
    const previous = shape.path();
    motion.finish();
    expect(shape.startAngle).toBe(1);
    expect(shape.endAngle).toBe(2.5);
    expect(shape.needUpdate).toBe(true);
    shape.build();
    expect(shape.path()).not.toBe(previous);
    expect(done).not.toHaveBeenCalled();
  });

  it('独立裁剪实例在首帧前完成也能写出完整路径', () => {
    const clip = new ClipBoxTransform({ id: 'reveal', path: '' });
    clip
      .direction('lr')
      .box(BoundingBox.fromRect(0, 0, 100, 20))
      .duration(100)
      .finish();
    expect(clip.clipPath.path.trim()).toBe('M100 0 L100 20 L0 20 L0 0 Z');
    expect(clip.active).toBe(false);
  });

  it('裁剪循环时重新挂载路径，强制完成解除裁剪后才通知', () => {
    const { app, node } = setup();
    const done = vi.fn(() => node.attrs.clipPath);
    const reveal = node.attrs.useClipBoxTransform().clipBoxTransform!.direction('lr').box(node.shape.boundingBox).duration(100).repeat(true).onComplete(done);
    app.advance(0);
    app.advance(150);
    expect(node.attrs.clipPath).toBeUndefined();
    expect(app.advance(160)).toBe(true);
    expect(node.attrs.clipPath).toBe(reveal.clipPath);
    expect(done).not.toHaveBeenCalled();
    reveal.finish();
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveReturnedWith(undefined);
    expect(node.attrs.get('clipPath')).toBeUndefined();
    app.render();
    expect(app.advance(200)).toBe(false);
  });
});
