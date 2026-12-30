import { afterEach, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

for (const renderer of ['canvas', 'svg'] as const) {
  it(renderer + ' 取消停在中途，完成后同步绘制新位置和颜色', async () => {
    const app = mountApp({ renderer });
    const node = Node.create('rect', { fill: '#ff0000' });
    node.shape.from(0, 0, 20, 20);
    app.scene.add(node);
    const move = node.useTransform().transform!.translate(100, 0).duration(100);
    app.advance(0);
    app.advance(50);
    move.cancel();
    expect(app.advance(500)).toBe(false);
    expect((await snapshot(app)).at(60, 10)).toEqual(RED);
    expect(app.scene.pick([60, 10])).toBe(node);
    move.translate(100, 0).finish();
    node.attrs.useTransform().transform!.attr('fill', '#0000ff').delay(1000).finish();
    app.render();
    const image = await snapshot(app);
    expect(image.at(60, 10)).toEqual(EMPTY);
    expect(image.at(110, 10)).toEqual(BLUE);
    expect(app.scene.pick([60, 10])).toBeUndefined();
    expect(app.scene.pick([110, 10])).toBe(node);
    expect(app.advance(510)).toBe(false);
  });

  it(renderer + ' 取消保留裁剪与拾取范围，重播并完成后显示全部', async () => {
    const app = mountApp({ renderer });
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(0, 0, 100, 20);
    app.scene.add(node);
    app.render();
    const reveal = node.attrs.useClipBoxTransform().clipBoxTransform!.direction('lr').box(node.shape.boundingBox).duration(100);
    app.advance(0);
    app.advance(50);
    reveal.cancel();
    expect(app.advance(500)).toBe(false);
    const image = await snapshot(app);
    expect(image.at(20, 10)).toEqual(RED);
    expect(image.at(80, 10)).toEqual(EMPTY);
    expect(app.scene.pick([80, 10])).toBeUndefined();
    reveal.box(node.shape.boundingBox).finish();
    app.render();
    expect((await snapshot(app)).at(80, 10)).toEqual(RED);
    expect(app.scene.pick([80, 10])).toBe(node);
  });
}
