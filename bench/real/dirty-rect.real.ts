import { it } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';

import { sampleHeap } from './heap';

const COUNT = 5000;
const corners = [505, 4494, 594, 4405];

function setup(dirtyRect: boolean) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ renderer: 'canvas', width: 1200, height: 800 });
  app.mount(host);
  const layer = app.getLayer('default')!;
  layer.dirtyRect = dirtyRect;
  const ctx = (layer.renderer.el as HTMLCanvasElement).getContext('2d')!;
  const nodes = Array.from({ length: COUNT }, (_, i) => {
    const node = Node.create('rect', { fill: '#4e79a7', opacity: 0.6, stroke: '#1f2d3d', strokeWidth: 1 });
    node.shape.from((i % 100) * 12, Math.floor(i / 100) * 16, 14, 18);
    layer.add(node);
    return node;
  });
  app.render();
  return {
    app,
    ctx,
    nodes,
    dispose() {
      app.dispose();
      host.remove();
    },
  };
}

// 每帧读回变化位置的像素，计入 Canvas 延迟到读回时才执行的绘制。
function measure(dirtyRect: boolean, moving: number) {
  const { app, ctx, nodes, dispose } = setup(dirtyRect);
  try {
    // 单个或全部变化时从中心开始，其余场景分布在相距很远的角落。
    const indices = moving === 1 || moving === COUNT ? Array.from({ length: moving }, (_, i) => (2550 + i) % COUNT) : corners.slice(0, moving);
    const probes = (moving === COUNT ? [2550] : indices).map((i) => ({ x: ((i % 100) * 12 + 1) * devicePixelRatio, y: (Math.floor(i / 100) * 16 + 6) * devicePixelRatio, alpha: -1 }));
    const samples: number[] = [];
    for (let frame = 0; frame < 60; frame++) {
      const dx = frame % 2 ? 0 : 6;
      const start = performance.now();
      for (const i of indices) nodes[i].translate(dx, 0);
      app.render();
      for (const probe of probes) {
        const alpha = ctx.getImageData(probe.x, probe.y, 1, 1).data[3];
        if (probe.alpha === alpha) throw new Error('移动节点后采样点没有变化');
        probe.alpha = alpha;
      }
      if (frame >= 10) samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    console.log(`[bench:real] canvas · 移动 ${moving}/${COUNT} · dirtyRect=${dirtyRect} · mean ${mean.toFixed(3)} ms · p75 ${samples[Math.floor(samples.length * 0.75)].toFixed(3)} ms (${samples.length} runs)`);
  } finally {
    dispose();
  }
}

it.each([1, 2, 4, COUNT])(
  'Canvas 重叠半透明矩形，移动 %i 个',
  (moving) => {
    measure(false, moving);
    measure(true, moving);
  },
  60000,
);

// 每轮独立作用域。上一次的节点数组必须在下一次空场景采样前释放。
async function sceneHeap(dirtyRect: boolean) {
  const empty = await sampleHeap();
  const { app, nodes, dispose } = setup(dirtyRect);
  try {
    for (const index of corners) nodes[index].translate(6, 0);
    app.render();
    return (await sampleHeap()) - empty;
  } finally {
    dispose();
  }
}

it.each([false, true])(
  '四处更新后场景的 JS 堆增量 dirtyRect=%s',
  async (dirtyRect) => {
    const samples: number[] = [];
    for (let i = 0; i < 3; i++) samples.push(await sceneHeap(dirtyRect));
    samples.sort((a, b) => a - b);
    console.log(`[bench:real] canvas · 移动 4/${COUNT} · dirtyRect=${dirtyRect} · JS 堆增量中位数 ${(samples[1] / 1024 ** 2).toFixed(2)} MiB`);
  },
  60000,
);
