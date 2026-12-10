/**
 * 场景图基准：构建、渲染队列收集/排序、命中检测、批量平移。
 *
 * 运行 `pnpm bench`（先跑 `pnpm build`，测试与基准都消费 dist 产物）。
 * 这里直接用 Scene 而不是 App —— 不需要渲染后端，量到的是场景图本身的开销。
 * 节点全部是 rect，命中检测走包围盒分支，不依赖 Path2D。
 */
import { test } from 'vitest';

import { Node, Scene } from '@weiliang0121/rendx-engine';

const CELL = 12;
const SIZE = 10;

function build(count: number) {
  const scene = new Scene();
  for (let i = 0; i < count; i++) {
    const node = Node.create('rect', { fill: '#4c8dff', stroke: '#1f3b73' });
    node.shape.from(0, 0, SIZE, SIZE);
    node.translate((i % 100) * CELL, Math.floor(i / 100) * CELL);
    scene.add(node);
  }
  scene.update();
  return scene;
}

test('场景规模', async ({ bench }) => {
  await bench('构建 5k 节点', () => {
    build(5000);
  }).run();

  await bench('构建 20k 节点', () => {
    build(20000);
  }).run();
});

const scene10k = build(10000);
scene10k.getQueue();

test('渲染队列（10k 节点）', async ({ bench }) => {
  await bench('脏标记后重新收集 + 排序', () => {
    scene10k.setDirty(true);
    scene10k.getQueue();
  }).run();
});

test('命中检测（10k 节点）', async ({ bench }) => {
  await bench('未命中（遍历全队列）', () => {
    scene10k.pick([-100, -100]);
  }).run();

  await bench('命中中段节点（扫描约半个队列）', () => {
    scene10k.pick([1, 50 * CELL + 1]);
  }).run();
});

test('批量变换（10k 节点）', async ({ bench }) => {
  const queue = scene10k.getQueue();

  await bench('全部平移 1px', () => {
    for (let i = 0; i < queue.length; i++) queue[i].translate(1, 0);
  }).run();
});
