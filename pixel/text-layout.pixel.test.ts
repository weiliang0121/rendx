import { afterEach, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';

import { cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

// 在指定区域内寻找实心像素，不依赖系统字体的确切轮廓。
function ink(image: Awaited<ReturnType<typeof snapshot>>, left: number, top: number, right: number, bottom: number): [number, number] | undefined {
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      if (image.at(x, y)[3] > 180) return [x + 0.5, y + 0.5];
    }
  }
}

for (const renderer of ['canvas', 'svg'] as const) {
  it(renderer + ' 逐行绘制、拾取和恢复。空行、短行留白与改宽后消失的行都不能拾取', async () => {
    const app = mountApp({ renderer });
    const layer = app.getLayer('default')!;
    layer.spatialIndex = true;
    layer.dirtyRect = true;
    const node = Node.create('text', { fill: 'red', fontSize: 24, fontFamily: 'monospace', textAnchor: 'middle', dominantBaseline: 'middle' });
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = '24px monospace';
    const width = ctx.measureText('M').width;
    node.shape.from('MMMMM\n\nM', 100, 25);
    node.shape.options({ lineHeight: 34, maxWidth: width * 2.5 });
    layer.add(node);
    app.render();
    const state = app.toJSON();
    const image = await snapshot(app);
    expect(node.shape.layout?.lines.map((line) => line.text)).toEqual(['MM', 'MM', 'M', '', 'M']);
    for (const y of [25, 59, 93, 161]) {
      const pixel = ink(image, 95, y - 5, 105, y + 5);
      expect(pixel, 'y=' + y).toBeDefined();
      expect(app.scene.pick(pixel!)).toBe(node);
    }
    const outer = ink(image, Math.floor(100 - width), 20, Math.floor(100 - width / 2), 30)!;
    expect(outer).toBeDefined();
    expect(app.scene.pick(outer)).toBe(node);
    expect(image.at(outer[0], outer[1] + 68)[3]).toBe(0);
    expect(app.scene.pick([outer[0], outer[1] + 68])).toBeUndefined();
    expect(ink(image, 85, 116, 115, 138)).toBeUndefined();
    expect(app.scene.pick([100, 127])).toBeUndefined();
    expect(node.getWorldBBox()?.height).toBeGreaterThan(136);

    node.shape.options({ lineHeight: 34 });
    app.render();
    const wider = await snapshot(app);
    expect(ink(wider, 90, 149, 110, 173)).toBeUndefined();
    expect(app.scene.pick([100, 161])).toBeUndefined();
    expect(ink(wider, 95, 54, 105, 64)).toBeUndefined();
    expect(app.scene.pick([100, 59])).toBeUndefined();
    expect(ink(wider, 95, 88, 105, 98)).toBeDefined();
    expect(app.scene.pick([100, 93])).toBe(node);

    app.restoreFromJSON(state);
    app.render();
    expect(ink(await snapshot(app), 95, 156, 105, 166)).toBeDefined();
    expect(app.scene.pick([100, 161])).toBe(layer.children[0]);
  });

  it(renderer + ' 首行在视口外时仍绘制其余行，右对齐文字的下伸部可拾取', async () => {
    const app = mountApp({ renderer });
    const node = Node.create('text', { fill: 'blue', fontSize: 32, fontFamily: 'sans-serif', textAnchor: 'end' });
    node.shape.from('A\ngg', 100, -10);
    node.shape.options({ lineHeight: 45 });
    app.scene.add(node);
    app.render();
    const image = await snapshot(app);
    const descender = ink(image, 65, 36, 100, 45);
    expect(descender).toBeDefined();
    expect(app.scene.pick(descender!)).toBe(node);
    expect(node.getWorldBBox()!.bottom).toBeGreaterThan(35);
    expect(ink(image, 101, 10, 135, 45)).toBeUndefined();
    expect(app.scene.pick([110, 30])).toBeUndefined();
  });
}
