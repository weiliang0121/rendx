/**
 * 渲染管线基准：一次 `App.render()` 里引擎自己要做的事 ——
 * 矩阵刷新、脏层收集、视口裁剪、逐节点样式/命令派发。
 *
 * 后端换成 NullRenderer（所有绘制方法空实现），因此量到的不含真实
 * Canvas 光栅化；这样不同机器之间才有可比性，也才能在 happy-dom 里跑。
 */
import { test } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { NullRenderer } from './null-renderer';

import type { Layer } from '@weiliang0121/rendx-engine';

function build(count: number, spread = 1) {
  const app = new App({ width: 1920, height: 1080, renderer: () => new NullRenderer() as never });
  const layer = app.getLayer('default')!;
  for (let i = 0; i < count; i++) {
    const node = Node.create('rect', { fill: '#4c8dff', stroke: '#1f3b73', opacity: 0.9 });
    node.shape.from(0, 0, 10, 10);
    node.translate((i % 200) * 12 * spread, Math.floor(i / 200) * 12 * spread);
    layer.add(node);
  }
  return { app, layer };
}

/** 每轮都把层标脏，否则 render() 会因为层级未变而整层跳过 */
function frame(app: App, layer: Layer) {
  layer.setDirty(true);
  app.render();
}

test('整帧渲染', async ({ bench }) => {
  const small = build(2000);
  await bench('2k 节点', () => frame(small.app, small.layer)).run();

  const large = build(10000);
  await bench('10k 节点', () => frame(large.app, large.layer)).run();
});

test('视口裁剪', async ({ bench }) => {
  // spread=4 把 2k 节点摊到约 4 屏大小，裁剪能真的滤掉大半
  const culled = build(2000, 4);

  await bench('裁剪开启（大量节点在视口外）', () => {
    culled.layer.culling = true;
    frame(culled.app, culled.layer);
  }).run();

  await bench('裁剪关闭（同样场景）', () => {
    culled.layer.culling = false;
    frame(culled.app, culled.layer);
  }).run();
});

test('缩放后重绘', async ({ bench }) => {
  const zoomed = build(5000);

  await bench('scene 缩放 1.8x 后整帧', () => {
    zoomed.app.scene.scale(1.8, 1.8);
    frame(zoomed.app, zoomed.layer);
  }).run();
});
