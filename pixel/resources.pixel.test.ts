import { afterEach, describe, expect, it } from 'vitest';
import { page, server } from 'vitest/browser';
import { Node } from '@weiliang0121/rendx-engine';

import { BLUE, EMPTY, RED, cleanup, mountApp, near, snapshot } from './helpers';

import type { GradientOptions } from '@weiliang0121/rendx-core';
import type { RGBA } from './helpers';

afterEach(cleanup);

const rect = (fill = 'red') => {
  const node = Node.create('rect', { fill });
  node.shape.from(0, 0, 100, 100);
  return node;
};

const gradient = (left = 'red', right = 'blue'): GradientOptions => ({
  id: 'shared',
  type: 'linear',
  direction: [0, 0, 1, 0],
  stops: [
    [0, left],
    [1, right],
  ],
});

// WebKit 对同色渐变也会做颜色抖动，仅 RGB 分量可能相差 1。
function expectGradient(actual: RGBA, expected: RGBA) {
  expect(actual[3]).toBe(expected[3]);
  expect(near(actual, expected, server.browser === 'webkit' ? 1 : 0), `渐变颜色 [${actual}]，预期 [${expected}]`).toBe(true);
}

describe.each(['canvas', 'svg'] as const)('%s 裁剪与渐变', (renderer) => {
  it('清空层或应用立即移除画面和定义，重绘可以复用同名资源', async () => {
    const app = mountApp({ renderer });
    const layer = app.getLayer('default')!;
    const el = layer.renderer.el;
    const draw = (color: string, path: string) => {
      const node = rect();
      node.attrs.gradient(gradient(color, color)).clip({ id: 'half', path });
      layer.add(node);
      app.render();
    };
    const expectEmpty = async () => {
      // 在 SVG 的微任务兜底之前检查，不能靠下一次 render() 才清场。
      expect(el.querySelector('rect, defs > *')).toBeNull();
      expect((await snapshot(app)).at(25, 50)).toEqual(EMPTY);
    };

    draw('red', 'M0 0H50V100H0Z');
    expectGradient((await snapshot(app)).at(25, 50), RED);
    layer.clear();
    await expectEmpty();

    draw('blue', 'M0 0H100V100H0Z');
    const shot = await snapshot(app);
    expectGradient(shot.at(25, 50), BLUE);
    expectGradient(shot.at(75, 50), BLUE);
    app.clear();
    await expectEmpty();
  });

  it('局部裁剪、原地更新路径和解除裁剪后，渲染与命中一致', async () => {
    const app = mountApp({ renderer });
    const bottom = rect('blue');
    const top = rect();
    top.translate(20, 0);
    const clip = { id: 'half', path: 'M0 0H50V100H0Z' };
    top.attrs.clip(clip);
    app.scene.add(bottom).add(top);
    app.render();

    const first = await snapshot(app);
    expect(first.at(60, 50)).toEqual(RED);
    expect(app.scene.pick([60, 50])).toBe(top);
    expect(first.at(80, 50)).toEqual(BLUE);
    expect(app.scene.pick([80, 50])).toBe(bottom);

    clip.path = 'M50 0H100V100H50Z';
    top.attrs.clip(clip);
    app.render();
    expect((await snapshot(app)).at(60, 50)).toEqual(BLUE);
    expect(app.scene.pick([60, 50])).toBe(bottom);
    expect(app.scene.pick([80, 50])).toBe(top);

    top.attrs.unclip();
    app.render();
    expect((await snapshot(app)).at(60, 50)).toEqual(RED);
    expect(app.scene.pick([60, 50])).toBe(top);
  });

  it('快照恢复时同时保留渐变和裁剪', async () => {
    const app = mountApp({ renderer });
    const top = rect();
    top.attrs.gradient(gradient('red', 'red')).clip({ id: 'half', path: 'M0 0H50V100H0Z' });
    app.scene.add(rect('blue')).add(top);
    app.render();
    const saved = JSON.parse(JSON.stringify(app.toJSON()));
    app.restoreFromJSON(saved);
    app.render();
    const shot = await snapshot(app);
    expectGradient(shot.at(25, 50), RED);
    expect(shot.at(75, 50)).toEqual(BLUE);
  });

  it('几何改变后自动渐变跟随，显式渐变固定，快照往返仍然如此', async () => {
    const app = mountApp({ renderer });
    const auto = rect();
    const fixed = rect();
    auto.attrs.gradient(gradient());
    // 两个节点共用同一组色标。第二帧几何变化后，只有自动区域需要移动。
    fixed.attrs.gradient({ ...gradient(), region: [0, 0, 100, 100] });
    fixed.translate(0, 100);
    app.scene.add(auto).add(fixed);
    app.render();
    const saved = JSON.parse(JSON.stringify(app.toJSON()));
    for (const restore of [false, true]) {
      if (restore) {
        app.restoreFromJSON(saved);
        app.render();
      }
      for (const node of app.getLayer('default')!.getQueue()) node.shape.from(100, 0, 100, 100);
      app.render();
      const shot = await snapshot(app);
      expect(shot.at(105, 50)[0]).toBeGreaterThan(200);
      expect(shot.at(195, 50)[2]).toBeGreaterThan(200);
      expect(shot.at(105, 150)).toEqual(BLUE);
    }
  });
});

it('同页两个 SVG 的同名渐变互不干扰，释放首图后第二张仍为蓝色', async () => {
  const draw = (color: string) => {
    const app = mountApp({ renderer: 'svg', width: 100, height: 100 });
    const node = rect();
    node.attrs.gradient(gradient(color, color));
    app.scene.add(node);
    app.render();
    return app;
  };
  const red = draw('red');
  const blue = draw('blue');

  // 必须截取浏览器合成后的页面，单独克隆每张 SVG 会掩盖跨实例的 ID 冲突。
  const colorAtCenter = async (el: HTMLElement) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + (await page.screenshot({ element: el, save: false }));
    await image.decode();
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(image, 0, 0, 100, 100);
    return [...ctx.getImageData(50, 50, 1, 1).data];
  };
  expect(await colorAtCenter(red.container!)).toEqual(RED);
  expect(await colorAtCenter(blue.container!)).toEqual(BLUE);
  red.dispose();
  expect(await colorAtCenter(blue.container!)).toEqual(BLUE);
});
