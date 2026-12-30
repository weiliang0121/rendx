/** pnpm bench:real bench/real/pick-index.real.ts */
import { it } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';

import type { Point } from '@weiliang0121/rendx-core';

const COUNT = 10_000;
const QUERIES = 128;

// 只计 pick 时间。首查与重建在每轮计时前分别重置开关、移动一个节点并重绘。
function measure(name: string, run: () => void, prepare?: () => void) {
  const samples: number[] = [];
  // 复用索引后可能快于浏览器时钟精度。连续查询预热时逐步增大批次，再折算成每轮耗时。
  let repeats = 1;
  for (let i = -5; i < 25; i++) {
    prepare?.();
    const start = performance.now();
    for (let j = 0; j < repeats; j++) run();
    const elapsed = performance.now() - start;
    if (i >= 0) samples.push(elapsed / repeats);
    else if (!prepare && elapsed < 1) repeats *= 4;
  }
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  console.log(`[bench:real] pick · 10k rect · ${name} mean ${mean.toFixed(3)} ms   p75 ${samples[Math.floor(samples.length * 0.75)].toFixed(3)} ms   (${samples.length} runs)`);
}

it.each([false, true])('按层命中 spatialIndex=%s', (enabled) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ width: 1000, height: 1000, renderer: 'canvas' });
  app.mount(host);
  try {
    const layer = app.getLayer('default')!;
    layer.spatialIndex = enabled;
    const nodes: Node[] = [];
    for (let i = 0; i < COUNT; i++) {
      const node = Node.create('rect', { fill: '#2680eb' });
      node.shape.from((i % 100) * 10, Math.floor(i / 100) * 10, 8, 8);
      layer.add(node);
      nodes.push(node);
    }
    app.render();

    // 固定采样位置，命中与间隙各半，覆盖不同绘制顺序。
    const points: Point[] = [];
    const expected: (Node | undefined)[] = [];
    for (let i = 0; i < QUERIES; i++) {
      const index = (i * 7919) % COUNT;
      points.push([(index % 100) * 10 + (i % 2 ? 9 : 4), Math.floor(index / 100) * 10 + 4]);
      expected.push(i % 2 ? undefined : nodes[index]);
    }

    const mode = enabled ? '网格' : '线性';
    const pickBottom = () => {
      if (app.scene.pick(points[0]) !== nodes[0]) throw new Error('未命中底层矩形');
    };
    measure(`${mode} · 首查`, pickBottom, () => {
      layer.spatialIndex = false;
      layer.spatialIndex = enabled;
    });
    measure(`${mode} · 连查 ${QUERIES} 次`, () => {
      for (let i = 0; i < QUERIES; i++) {
        if (app.scene.pick(points[i]) !== expected[i]) throw new Error(`第 ${i} 次命中不符`);
      }
    });
    let offset = 0;
    measure(`${mode} · 移动后首查`, pickBottom, () => {
      offset = 99 - offset;
      points[0][0] = offset + 0.5;
      nodes[0].translate(offset, 0);
      app.render();
    });
  } finally {
    app.dispose();
    host.remove();
  }
});
