/**
 * 序列化基准：`App.toJSON()` 与 `App.restoreFromJSON()`。
 * 这两条路径直接决定撤销/重做、保存/打开文件的响应速度 ——
 * 历史插件每步操作都会存一份快照。
 */
import { test } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { NullRenderer } from './null-renderer';

function build(count: number) {
  const app = new App({ width: 1920, height: 1080, renderer: () => new NullRenderer() as never });
  const layer = app.getLayer('default')!;
  for (let i = 0; i < count; i++) {
    const node = Node.create('rect', { fill: '#4c8dff', stroke: '#1f3b73' });
    node.shape.from(0, 0, 10, 10);
    node.translate((i % 100) * 12, Math.floor(i / 100) * 12);
    node.name = `node-${i}`;
    layer.add(node);
  }
  return app;
}

const app1k = build(1000);
const json1k = app1k.toJSON();

const app5k = build(5000);
const json5k = app5k.toJSON();
const json5kString = JSON.stringify(json5k);

test('toJSON', async ({ bench }) => {
  await bench('1k 节点', () => {
    app1k.toJSON();
  }).run();

  await bench('5k 节点', () => {
    app5k.toJSON();
  }).run();
});

test('restoreFromJSON', async ({ bench }) => {
  await bench('1k 节点', () => {
    app1k.restoreFromJSON(json1k);
  }).run();

  await bench('5k 节点', () => {
    app5k.restoreFromJSON(json5k);
  }).run();
});

test('JSON 负载', async ({ bench }) => {
  await bench('JSON.stringify（5k 节点快照）', () => {
    JSON.stringify(json5k);
  }).run();

  await bench('JSON.parse（5k 节点快照）', () => {
    JSON.parse(json5kString);
  }).run();
});
