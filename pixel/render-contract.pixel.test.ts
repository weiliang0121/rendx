import { afterEach, expect, it, vi } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';

import { BLUE, EMPTY, RED, cleanup, mountApp, near, snapshot } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

it.each([false, true])('复用初始样式后单独改色，dirtyRect=%s', async (dirtyRect) => {
  const app = mountApp({ renderer: 'canvas' });
  const layer = app.getLayer('default')!;
  layer.dirtyRect = dirtyRect;
  const style = { fill: 'red' };
  const left = Node.create('rect', style);
  const right = Node.create('rect', style);
  left.shape.from(10, 10, 20, 20);
  right.shape.from(160, 10, 20, 20);
  layer.add(left);
  layer.add(right);
  app.render();
  left.attrs.set('fill', 'blue');
  app.render();
  const image = await snapshot(app);
  expect(image.at(20, 20)).toEqual(BLUE);
  expect(image.at(170, 20)).toEqual(RED);
  expect(right.attrs.get('fill')).toBe('red');
  expect(style.fill).toBe('red');
});

it('低 DPR 下整绘清理位图边缘，resize 后保持正确缩放', async () => {
  vi.stubGlobal('devicePixelRatio', 0.8);
  const app = mountApp({ renderer: 'canvas', width: 300, height: 180 });
  const layer = app.getLayer('default')!;
  for (const width of [300, 360]) {
    if (width !== 300) app.resize(width, 180);
    expect(layer.renderer.el.width).toBe(width * 0.8);
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(width - 40, 150, 20, 20);
    layer.add(node);
    app.render();
    expect((await snapshot(app)).at(width - 30, 160)).toEqual(RED);
    layer.remove(node);
    app.render();
    expect((await snapshot(app)).at(width - 30, 160)).toEqual(EMPTY);
  }
});

for (const renderer of ['canvas', 'svg'] as const) {
  it(renderer + ' 省略填充时留空，填充与描边分别合成透明度', async () => {
    const app = mountApp({ renderer });
    const outline = Node.create('rect', { stroke: 'red', strokeWidth: 8 });
    outline.shape.from(10, 10, 50, 50);
    const both = Node.create('rect', { fill: 'red', stroke: 'blue', strokeWidth: 10, opacity: 0.5 });
    both.shape.from(100, 10, 50, 50);
    app.scene.add(outline);
    app.scene.add(both);
    app.render();
    const image = await snapshot(app);
    expect(image.at(30, 30)).toEqual(EMPTY);
    expect(image.at(10, 30)).toEqual(RED);
    expect(near(image.at(102, 30), [85, 0, 170, 192])).toBe(true);
    both.attrs.merge({ fillOpacity: 0.5, strokeOpacity: 0.5 });
    app.render();
    expect(near((await snapshot(app)).at(102, 30), [109, 0, 146, 112])).toBe(true);
    both.attrs.from({ fill: 'red' });
    app.render();
    expect((await snapshot(app)).at(102, 30)).toEqual(RED);
  });

  it(renderer + ' 静止后只请求一次绘制也能完成延迟动画并停止调度', async () => {
    const app = mountApp({ renderer });
    const node = Node.create('rect', { fill: 'red', opacity: 1 });
    node.shape.from(0, 0, 10, 10);
    app.scene.add(node);
    app.render();
    node.useTransform().transform!.translate(100, 0).delay(50).duration(60);
    node.attrs.useTransform().transform!.attr('opacity', 0).delay(50).duration(60);
    const frames = vi.fn(() => false);
    app.onFrame(frames);
    app.requestRender();
    await expect.poll(() => node.transform!.status, { timeout: 2000 }).toBe('end');
    expect(node.translation[0]).toBe(100);
    expect(node.attrs.get('opacity')).toBe(0);
    const count = frames.mock.calls.length;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    expect(frames).toHaveBeenCalledTimes(count);
  });
}
