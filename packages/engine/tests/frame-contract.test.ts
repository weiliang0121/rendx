import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { BoundingBox } from '@weiliang0121/rendx-bounding';
import { App, Group, Node } from '../src/main';

function setup() {
  const app = new App({ renderer: 'svg', width: 200, height: 100 });
  onTestFinished(() => app.dispose());
  return { app, layer: app.getLayer('default')! };
}

describe('属性与测量缓存', () => {
  it('display=false 的叶节点推迟几何与样式更新，重新显示后才测量并参与拾取', () => {
    const { app, layer } = setup();
    const text = Node.create('text', { fill: 'red' });
    const measure = vi.fn(() => BoundingBox.fromRect(0, 0, 30, 10));
    text.shape.measure = measure;
    text.shape.from('abc', 10, 20);
    layer.add(text.setDisplay(false));
    app.render();
    expect(measure).not.toHaveBeenCalled();
    text.attrs.set('fontSize', 16);
    expect(app.advance(0)).toBe(false);
    text.setDisplay(true);
    app.render();
    expect(measure).toHaveBeenCalledOnce();
    expect(app.scene.pick([15, 15])).toBe(text);
  });

  it('批量替换后属性动画只修改节点当前的属性', () => {
    const original = { opacity: 1 };
    const node = Node.create('rect', original);
    node.attrs.useTransform();
    const next = { opacity: 0.8 };
    node.attrs.from(next);
    node.attrs.transform!.attr('opacity', 0).duration(100);
    node.tick(0);
    node.tick(50);
    expect(node.attrs.get('opacity')).toBeCloseTo(0.4);
    expect(next.opacity).toBe(0.8);
    expect(original.opacity).toBe(1);
  });

  it.each([false, true])('更改字号、清空文字或测量失败后同步范围与拾取，spatialIndex=%s', (indexed) => {
    const { app, layer } = setup();
    layer.spatialIndex = indexed;
    const text = Node.create('text', { fill: 'red', fontSize: 10 });
    text.shape.measure = vi.fn((value, attrs) => (value === '?' ? null : BoundingBox.fromRect(0, 0, attrs.fontSize * value.length, attrs.fontSize)));
    text.shape.from('Hello', 10, 80);
    layer.add(text);
    app.render();
    expect(text.getWorldBBox()?.width).toBe(50);
    expect(app.scene.pick([90, 78])).toBeUndefined();
    app.render();
    expect(text.shape.measure).toHaveBeenCalledTimes(1);
    text.attrs.set('fontSize', 20);
    app.render();
    expect(text.getWorldBBox()?.width).toBe(100);
    expect(app.scene.pick([90, 78])).toBe(text);
    for (const value of ['', '?']) {
      text.shape.from(value, 10, 80);
      app.render();
      expect(text.getWorldBBox()).toBeNull();
      expect(app.scene.pick([18, 78])).toBeUndefined();
      text.shape.from('Hello', 10, 80);
      app.render();
      expect(app.scene.pick([18, 78])).toBe(text);
    }
  });
});

describe('静止场景中的独立延迟动画', () => {
  it.each(['group', 'node', 'attrs', 'shape'])('%s 等待时保持调度，结束后停止', (kind) => {
    const { app, layer } = setup();
    const group = new Group();
    const node = Node.create('arc', { fill: 'red', opacity: 1 });
    node.shape.from(10, 1, 2, 0);
    group.add(node);
    layer.add(group);
    app.render();
    const draw = vi.spyOn(layer, 'draw');
    if (kind === 'attrs') node.attrs.useTransform().transform!.attr('opacity', 0).duration(100).delay(100);
    else if (kind === 'shape') node.shape.useTransform().transform!.startAngle(0).duration(100).delay(100);
    else (kind === 'node' ? node : group).useTransform().transform!.translate(100, 0).duration(100).delay(100);
    expect(app.advance(0)).toBe(true);
    expect(app.advance(50)).toBe(true);
    expect(draw).not.toHaveBeenCalled();
    expect(app.advance(150)).toBe(true);
    expect(app.advance(210)).toBe(true);
    if (kind === 'attrs') expect(node.attrs.get('opacity')).toBe(0);
    else if (kind === 'shape') expect(node.shape.startAngle).toBe(0);
    else expect((kind === 'node' ? node : group).translation[0]).toBe(100);
    expect(app.advance(225)).toBe(false);
  });

  it.each(['arc', 'sector'] as const)('%s 零值终点可作为下一次起点，新的几何值不会被上轮覆盖', (kind) => {
    const shape = kind === 'arc' ? Node.create('arc').shape : Node.create('sector').shape;
    shape.from(10, 1, 2, 0, 1);
    const transform = shape.useTransform().transform!;
    transform.startAngle(0).duration(10);
    for (const time of [0, 11, 12]) shape.tick(time);
    transform.startAngle(1);
    shape.tick(20);
    expect(shape.startAngle).toBe(0);
    for (const time of [31, 32]) shape.tick(time);
    shape.from(10, 0.3, 2, 0, 1);
    transform.endAngle(0);
    for (const time of [40, 51, 52]) shape.tick(time);
    expect(shape.startAngle).toBe(0.3);
    expect(shape.endAngle).toBe(0);
  });

  it('隐藏分支不请求帧，恢复显示后延迟扇形动画可收至零', () => {
    const { app, layer } = setup();
    const group = new Group();
    const node = Node.create('sector', { fill: 'red' });
    node.shape.from(30, 1, 2, 0.5, 1);
    group.add(node);
    layer.add(group);
    group.display = false;
    app.render();
    node.shape.useTransform().transform!.startAngle(0).innerRadius(0).duration(20).delay(30);
    expect(app.advance(0)).toBe(false);
    group.display = true;
    app.render();
    expect(app.advance(100)).toBe(true);
    expect(app.advance(160)).toBe(true);
    expect(node.shape.startAngle).toBe(0);
    expect(node.shape.innerRadius).toBe(0);
    expect(app.advance(180)).toBe(false);
  });

  it('没有裁剪框时不调度，长帧跳过整个揭露动画时仍能清理并停止', () => {
    const { app, layer } = setup();
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(10, 10, 20, 20);
    node.attrs.useClipBoxTransform();
    layer.add(node);
    app.render();
    expect(app.advance(0)).toBe(false);
    node.attrs.clipBoxTransform!.direction('lr').box(node.shape.boundingBox).delay(100).duration(50);
    expect(app.advance(10)).toBe(true);
    expect(app.advance(30)).toBe(true);
    expect(app.advance(300)).toBe(true);
    expect(node.attrs.clipPath).toBeUndefined();
    expect(app.advance(320)).toBe(false);
  });
});
