import { afterEach, expect, it, vi } from 'vitest';
import { Group, Node } from '@weiliang0121/rendx-engine';

import { cleanup, mountApp } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  cleanup();
});

function createScene(dirtyRect: boolean) {
  const app = mountApp({ renderer: 'canvas', width: 200, height: 160, viewport: [5, 4, 160, 128] });
  const layer = app.getLayer('default')!;
  if (dirtyRect) layer.dirtyRect = true;
  const ctx = (layer.renderer.el as HTMLCanvasElement).getContext('2d')!;
  const back = Node.create('rect', { fill: 'blue', opacity: 0.5 });
  back.shape.from(8, 10, 140, 100);
  const group = new Group();
  const rect = Node.create('rect', { fill: 'red', stroke: 'black', strokeWidth: 5, opacity: 0.7 });
  rect.shape.from(22, 31, 17, 11);
  const front = Node.create('circle', { fill: 'green', opacity: 0.4 });
  front.shape.from(49, 37, 19);
  group.add(rect);
  layer.add(back).add(group).add(front);
  return { app, layer, ctx, group, rect, front };
}

// 独立参考层每帧强制整绘。直接比较设备像素，保留边缘残影和透明度累积差异。
function createComparison() {
  const full = createScene(false);
  const local = createScene(true);
  const clear = vi.spyOn(local.ctx, 'clearRect');
  function frame(change?: (scene: ReturnType<typeof createScene>) => void) {
    clear.mockClear();
    change?.(full);
    change?.(local);
    full.layer.setDirty(true);
    full.app.render();
    local.app.render();
    const { width, height } = full.ctx.canvas;
    const pixels = (ctx: CanvasRenderingContext2D) => new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer);
    const expected = pixels(full.ctx);
    const actual = pixels(local.ctx);
    const i = expected.findIndex((rgba, index) => rgba !== actual[index]);
    expect(i, `首个不同像素 (${i % width}, ${Math.floor(i / width)})`).toBe(-1);
  }
  frame();
  return { frame, clear, canvas: local.ctx.canvas };
}

it.each([1, 1.5, 2])('DPR %s 下局部清除并按层级还原重叠、描边与组变换', (ratio) => {
  vi.stubGlobal('devicePixelRatio', ratio);
  const { frame, clear, canvas } = createComparison();
  expect(canvas.width).toBe(200 * ratio);
  frame(({ front }) => front.translate(1.5, 0.25));
  expect(clear).toHaveBeenCalledTimes(1);
  expect(clear.mock.calls[0][2]).toBeLessThan(canvas.width);
  // 移动下层矩形时，不能让裁剪改变上层圆弧的抗锯齿覆盖率。
  frame(({ rect }) => rect.translate(4.5, 2.25));
  frame(({ rect }) => rect.shape.from(26, 38, 9, 7));
  frame(({ rect }) => rect.attrs.merge({ fill: 'yellow', strokeWidth: 11, opacity: 0.3 }));
  frame(({ rect }) => rect.attrs.set('strokeWidth', 1));
  frame(({ group }) => group.translate(14, 4).scale(1.2, 0.9).rotate(0.13));
  frame(({ group }) => group.translate(-60, 0));
  frame(({ group }) => group.translate(-80, 0));
  frame(({ group }) => group.translate(0, 0));
  frame(({ rect }) => {
    rect.translate(13, 6).update();
    rect.translate(22, 5).update();
  });
  frame(({ app }) => app.scene.translate(-3, 7));
  expect(clear.mock.calls[0][2]).toBe(canvas.width);
  frame(({ app }) => app.resize(240, 180));
  frame(({ front }) => front.translate(8, 3));
});

it('换序、显隐、移除与重新挂载后仍与整帧一致', () => {
  const { frame } = createComparison();
  frame(({ rect }) => rect.setZ(1));
  frame(({ group }) => group.setVisible(false));
  frame(({ rect }) => rect.setVisible(true));
  frame(({ group }) => group.setDisplay(false));
  frame(({ group, rect }) => {
    rect.translate(30, 4);
    group.setDisplay(true);
  });
  frame(({ layer, front }) => layer.remove(front));
  frame(({ group, front }) => group.add(front));
  frame(({ group }) => group.translate(3, 4));
});

it.each(['line', 'path', 'circle', 'rect'] as const)('重绘边界穿过静止的 %s 时不改变抗锯齿', (type) => {
  const { frame } = createComparison();
  frame(({ layer, front }) => {
    layer.remove(front);
    const cross = Node.create(type, { stroke: 'green', strokeWidth: 2.5, opacity: 0.6, strokeLinejoin: 'round' });
    if (cross.shape.command === 'line') cross.shape.from(8, 12, 76, 66);
    if (cross.shape.command === 'path') cross.shape.from('M8 10C14 64 54 14 68 64');
    if (cross.shape.command === 'circle') cross.shape.from(49, 37, 19);
    if (cross.shape.command === 'rect') {
      cross.shape.from(0, 0, 65, 18);
      cross.translate(14, 12).rotate(0.52);
    }
    layer.add(cross);
  });
  frame(({ rect }) => rect.translate(4.5, 2.25));
  frame(({ rect }) => rect.translate(17.25, 9.5));
});

it('跨区域合成、共享裁剪与无包围盒文本回退到整层绘制', () => {
  const { frame, clear, canvas } = createComparison();
  frame(({ rect }) => rect.attrs.set('globalCompositeOperation', 'copy'));
  frame(({ rect }) => rect.attrs.set('globalCompositeOperation', 'source-over'));
  frame(({ rect }) => rect.attrs.clip({ id: 'shared', path: 'M0 0H45V80H0Z' }));
  frame(({ front }) => front.attrs.set('clipPath', 'url(#shared)'));
  frame(({ rect }) => rect.attrs.clip({ id: 'shared', path: 'M0 0H60V80H0Z' }));
  expect(clear.mock.calls[0][2]).toBe(canvas.width);
  frame(({ layer, front, rect }) => {
    rect.attrs.unclip();
    front.attrs.unclip();
    const text = Node.create('text', { fill: 'black', fontSize: 16 });
    text.shape.from('Rendx', 25, 40);
    layer.add(text);
  });
  frame(({ rect }) => rect.translate(3, 1));
  expect(clear.mock.calls[0][2]).toBe(canvas.width);
});

it.each([1, 1.25, 1.5, 2])('DPR %s 下连续移动带小数描边的密集矩形不累积残影', (ratio) => {
  vi.stubGlobal('devicePixelRatio', ratio);
  function setup(enabled: boolean) {
    const app = mountApp({ renderer: 'canvas', width: 210, height: 160 });
    const layer = app.getLayer('default')!;
    layer.dirtyRect = enabled;
    const nodes = Array.from({ length: 180 }, (_, i) => {
      const r = Node.create('rect', { stroke: 'blue', strokeWidth: (i % 5) + 0.35, fill: 'red', opacity: 0.65 });
      r.shape.from((i % 15) * 14 + 0.7, Math.floor(i / 15) * 13 + 0.23, 16.8, 16.6);
      layer.add(r);
      return r;
    });
    const ctx = (layer.renderer.el as HTMLCanvasElement).getContext('2d')!;
    app.render();
    return (step: number) => {
      const r = nodes[(step * 31) % nodes.length];
      r.translate(Math.sin(step) * 3, Math.cos(step) * 5);
      app.render();
      return new Uint32Array(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data.buffer);
    };
  }
  const full = setup(false),
    local = setup(true);
  for (let i = 0; i < 60; i++) {
    const a = full(i),
      b = local(i);
    expect(
      a.findIndex((x, j) => x !== b[j]),
      'frame ' + i,
    ).toBe(-1);
  }
});

it.each([1, 1.25, 1.5, 2])('DPR %s 下多处更新与整层绘制逐像素一致', (ratio) => {
  vi.stubGlobal('devicePixelRatio', ratio);
  function setup(enabled: boolean) {
    const app = mountApp({ renderer: 'canvas', width: 240, height: 160 });
    const layer = app.getLayer('default')!;
    layer.dirtyRect = enabled;
    const background = Node.create('rect', { fill: 'blue', opacity: 0.5 });
    background.shape.from(0, 0, 240, 160);
    layer.add(background);
    const nodes = [
      [22, 20],
      [205, 119],
      [206, 20],
      [22, 118],
    ].map(([x, y]) => {
      const node = Node.create('rect', { fill: 'red', stroke: 'black', strokeWidth: 1.25, opacity: 0.7 });
      node.shape.from(x, y, 14, 18);
      layer.add(node);
      // 每个变化区域都穿过一条静止的半透明曲线。
      const front = Node.create('circle', { fill: 'green', opacity: 0.45 });
      front.shape.from(x + 13.5, y + 12, 9.25);
      layer.add(front);
      return node;
    });
    const ctx = (layer.renderer.el as HTMLCanvasElement).getContext('2d')!;
    app.render();
    return {
      nodes,
      ctx,
      render: () => {
        app.render();
        return new Uint32Array(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data.buffer);
      },
    };
  }

  const full = setup(false);
  const local = setup(true);
  const clear = vi.spyOn(local.ctx, 'clearRect');
  for (let i = 0; i < 16; i++) {
    const count = (i % 3) + 2;
    for (const { nodes } of [full, local]) {
      for (let j = 0; j < count; j++) {
        const node = nodes[j];
        node.translate(i % 2 ? 3.125 : -4.5, j + 0.75).update();
        node.translate(Math.sin(i + j) * 6, Math.cos(i - j) * 4);
        node.attrs.set('opacity', i % 2 ? 0.65 : 0.4);
      }
    }
    clear.mockClear();
    const expected = full.render();
    const actual = local.render();
    expect(clear).toHaveBeenCalledTimes(count);
    expect(
      expected.findIndex((value, k) => value !== actual[k]),
      'frame ' + i,
    ).toBe(-1);
  }
});
