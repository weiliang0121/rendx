import { it } from 'vitest';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';
import { App } from '@weiliang0121/rendx-engine';

import type { AreaShape, CurveShape } from '@weiliang0121/rendx-engine';

const plot = { width: 800, height: 320 };

function data(phase: number) {
  return Array.from({ length: 50_000 }, (_, x) => ({ x, y: 50 + 30 * Math.sin(x / 400 + phase) + 5 * Math.sin(x / 5) }));
}

const a = data(0);
const b = data(1);

// pnpm bench:real large-series。两组交替传入同样的全量数据，计时包含图表更新和后端同步绘制。
function measure(renderer: 'canvas' | 'svg', type: 'line' | 'area', sampling?: 'minmax') {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ ...plot, renderer });
  try {
    app.mount(host);
    const chart = chartFromSpec({ data: a, plot, mark: { type, options: { sampling } }, channels: { x: 'x', y: 'y' } });
    app.use(chart);
    app.render();
    const shape = [...chart.seriesNodes.values()][0].shape as CurveShape | AreaShape;
    const initialPath = shape.path();
    const samples: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      chart.setData(i % 2 ? a : b).render();
      app.render();
      if (i >= 3) samples.push(performance.now() - t);
    }
    if (!initialPath || shape.path() === initialPath) throw new Error('更新数据后路径未变化');
    const points = ('segments' in shape ? shape.segments : shape.upperSegments)[0].length;
    const limit = (plot.width + 1) * (type === 'line' ? 4 : 6);
    if (sampling ? points < 2 || points > limit : points !== a.length) throw new Error(`Unexpected point count: ${points}`);
    samples.sort((a, b) => a - b);
    const mean = samples.reduce((sum, ms) => sum + ms, 0) / samples.length;
    console.log(`[bench:real] ${renderer} · ${type} · ${sampling ?? 'full'} · ${a.length} rows → ${points} points · mean ${mean.toFixed(2)} ms · p75 ${samples[Math.floor(samples.length * 0.75)].toFixed(2)} ms (${samples.length} runs)`);
  } finally {
    app.dispose();
    host.remove();
  }
}

it.each(['canvas', 'svg'] as const)(
  '%s · 50k 行系列更新',
  (renderer) => {
    for (const type of ['line', 'area'] as const) {
      measure(renderer, type);
      measure(renderer, type, 'minmax');
    }
  },
  60_000,
);
