import { it } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';

// pnpm bench:real dirty-rect。每帧读回一个像素，计入 Canvas 延迟到读回时才执行的绘制。
function measure(dirtyRect: boolean, moving: number) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ renderer: 'canvas', width: 1200, height: 800 });
  try {
    app.mount(host);
    const layer = app.getLayer('default')!;
    layer.dirtyRect = dirtyRect;
    const ctx = (layer.renderer.el as HTMLCanvasElement).getContext('2d')!;
    const nodes = Array.from({ length: 5000 }, (_, i) => {
      const node = Node.create('rect', { fill: '#4e79a7', opacity: 0.6, stroke: '#1f2d3d', strokeWidth: 1 });
      node.shape.from((i % 100) * 12, Math.floor(i / 100) * 16, 14, 18);
      layer.add(node);
      return node;
    });
    app.render();
    // 从画布中央的 (600, 400) 开始移动。左侧重叠处应在单层和双层半透明之间交替。
    const samples: number[] = [];
    let lastAlpha = -1;
    for (let frame = 0; frame < 60; frame++) {
      const dx = frame % 2 ? 0 : 6;
      const start = performance.now();
      for (let i = 0; i < moving; i++) nodes[(2550 + i) % nodes.length].translate(dx, 0);
      app.render();
      const alpha = ctx.getImageData(601 * devicePixelRatio, 406 * devicePixelRatio, 1, 1).data[3];
      const elapsed = performance.now() - start;
      if (lastAlpha === alpha) throw new Error('移动节点后中心采样点没有变化');
      lastAlpha = alpha;
      if (frame >= 10) samples.push(elapsed);
    }
    samples.sort((a, b) => a - b);
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    console.log(`[bench:real] canvas · 移动 ${moving}/5000 · dirtyRect=${dirtyRect} · mean ${mean.toFixed(3)} ms · p75 ${samples[Math.floor(samples.length * 0.75)].toFixed(3)} ms (${samples.length} runs)`);
  } finally {
    app.dispose();
    host.remove();
  }
}

it.each([1, 5000])(
  'Canvas 重叠半透明矩形，移动 %i 个',
  (moving) => {
    measure(false, moving);
    measure(true, moving);
  },
  60_000,
);
