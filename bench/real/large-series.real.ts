import { it } from 'vitest';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';
import { App } from '@weiliang0121/rendx-engine';

import { sampleHeap } from './heap';

import type { AreaShape, CurveShape } from '@weiliang0121/rendx-engine';

const plot = { width: 800, height: 320 };

function data(phase: number) {
  return Array.from({ length: 50_000 }, (_, x) => ({ x, y: 50 + 30 * Math.sin(x / 400 + phase) + 5 * Math.sin(x / 5) }));
}

const a = data(0);
const b = data(1);

function draw(app: App, type: 'line' | 'area', sampling?: 'minmax') {
  const chart = chartFromSpec({ data: a, plot, mark: { type, options: { sampling } }, channels: { x: 'x', y: 'y' } });
  app.use(chart);
  app.render();
  return chart;
}

// pnpm bench:real large-series。两组交替传入同样的全量数据，计时包含图表更新和后端同步绘制。
async function measure(renderer: 'canvas' | 'svg', type: 'line' | 'area', sampling?: 'minmax') {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const samples: number[] = [];
  const growth: number[] = [];
  let points: number;
  try {
    const app = new App({ ...plot, renderer });
    try {
      app.mount(host);
      const chart = draw(app, type, sampling);
      const shape = [...chart.seriesNodes.values()][0].shape as CurveShape | AreaShape;
      const initialPath = shape.path();
      for (let i = 0; i < 15; i++) {
        const t = performance.now();
        chart.setData(i % 2 ? a : b).render();
        app.render();
        if (i >= 3) samples.push(performance.now() - t);
      }
      if (!initialPath || shape.path() === initialPath) throw new Error('更新数据后路径未变化');
      const last = b.length - 1;
      if (chart.rowOf(0) !== b[0] || chart.rowOf(last) !== b[last]) throw new Error('行索引未更新');
      points = ('segments' in shape ? shape.segments : shape.upperSegments)[0].length;
      const limit = (plot.width + 1) * (type === 'line' ? 4 : 6);
      if (sampling ? points < 2 || points > limit : points !== a.length) throw new Error(`Unexpected point count: ${points}`);
      if ('lowerSegments' in shape && shape.lowerSegments[0].length !== points) throw new Error('面积上下界未同步');
    } finally {
      app.dispose();
    }

    // 单独测一次全量更新后相对空 App 的 JS 堆增量。两组输入在采样前已常驻，主动 GC 不计入耗时。
    for (let i = 0; i < 3; i++) {
      const app = new App({ ...plot, renderer });
      try {
        app.mount(host);
        const empty = await sampleHeap();
        draw(app, type, sampling).setData(b).render();
        app.render();
        growth.push((await sampleHeap()) - empty);
      } finally {
        app.dispose();
      }
    }
  } finally {
    host.remove();
  }
  samples.sort((a, b) => a - b);
  growth.sort((a, b) => a - b);
  const mean = samples.reduce((sum, ms) => sum + ms, 0) / samples.length;
  console.log(`[bench:real] ${renderer} · ${type} · ${sampling ?? 'full'} · ${a.length} rows → ${points} points · mean ${mean.toFixed(2)} ms · p75 ${samples[Math.floor(samples.length * 0.75)].toFixed(2)} ms (${samples.length} runs) · 更新后 JS 堆增量中位数 ${(growth[1] / 1024 ** 2).toFixed(2)} MiB`);
}

it.each(['canvas', 'svg'] as const)(
  '%s · 50k 行系列更新',
  async (renderer) => {
    for (const type of ['line', 'area'] as const) {
      await measure(renderer, type);
      await measure(renderer, type, 'minmax');
    }
  },
  60_000,
);
