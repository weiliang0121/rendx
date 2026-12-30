import { expect, it } from 'vitest';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';
import { App } from '@weiliang0121/rendx-engine';

import { sampleHeap } from './heap';

const DATA = Array.from({ length: 48 }, (_, step) => ({ step, load: 50 + 32 * Math.sin(step / 9) }));
const RUNS = 12;

type Renderer = 'canvas' | 'svg';

function mount(host: HTMLElement, renderer: Renderer, count: number, lazyLayers: boolean) {
  const cfg = { renderer, width: 960, height: 540 };
  const app = new App(lazyLayers ? { ...cfg, lazyLayers } : cfg);
  app.mount(host);
  const charts = Array.from({ length: count }, (_, i) => {
    const plot = { x: 15 + 240 * (i % 4), y: 15 + 270 * Math.floor(i / 4), width: 205, height: 230 };
    const chart = chartFromSpec({ id: 'm' + i, data: DATA, plot, mark: 'line', channels: { x: 'step', y: 'load' }, tooltip: { width: 112, lineHeight: 20 } });
    app.use(chart);
    return chart;
  });
  app.render();
  return { app, charts };
}

const mib = (bytes: number) => (bytes / 1024 ** 2).toFixed(2);

// 只数已挂载的 DOM。读取普通层的 renderer 会触发按需分配。位图按实际像素折算，不代表进程或显存占用。
function resources(host: HTMLElement, renderer: Renderer, expected: number) {
  const canvases = [...host.querySelectorAll('canvas')];
  const svgs = host.querySelectorAll('svg').length;
  expect(canvases.length).toBe(renderer === 'canvas' ? expected : 0);
  expect(svgs).toBe(renderer === 'svg' ? expected : 0);
  const bytes = canvases.reduce((sum, el) => sum + el.width * el.height * 4, 0);
  return renderer === 'canvas' ? `${canvases.length} (${mib(bytes)} MiB RGBA)` : String(svgs);
}

function stats(samples: number[]) {
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((sum, ms) => sum + ms, 0) / samples.length;
  const ms = (value: number) => (value < 0.1 ? '<0.1' : value.toFixed(2));
  return `${ms(mean)}/${ms(samples[Math.floor(samples.length * 0.75)])}`;
}

// pnpm bench:real chart-layers。每轮重新建 App，分别测逐图卸载和带图直接销毁。同步计时不含浏览器后续合成。
async function measure(renderer: Renderer, count: number, lazyLayers: boolean) {
  const host = document.createElement('div');
  document.body.append(host);
  const layers = 2 + count * 5;
  const surfaces = lazyLayers ? 1 + count : layers;
  const mounted: number[] = [];
  const tooltip: number[] = [];
  const unused: number[] = [];
  const disposed: number[] = [];
  let initial = '';
  let hovered = '';
  try {
    // 交替测两种清理路径，各预热 3 次。挂载与首次提示取两组的全部样本。
    for (let i = -6; i < RUNS * 2; i++) {
      const unuse = i % 2 === 0;
      const start = performance.now();
      const { app, charts } = mount(host, renderer, count, lazyLayers);
      try {
        if (i >= 0) mounted.push(performance.now() - start);
        expect(app.scene.layers).toHaveLength(layers);
        initial = resources(host, renderer, surfaces);

        const target = app.observer.renderer.el;
        const box = target.getBoundingClientRect();
        const move = new PointerEvent('pointermove', { clientX: box.left + 115, clientY: box.top + 130, bubbles: true });
        const t = performance.now();
        target.dispatchEvent(move);
        app.render();
        if (i >= 0) tooltip.push(performance.now() - t);
        expect(charts[0].tooltipNodes.length).toBeGreaterThan(0);
        hovered = resources(host, renderer, surfaces + (lazyLayers ? 1 : 0));

        if (unuse) {
          const before = performance.now();
          for (const chart of charts) app.unuse(chart);
          app.render();
          if (i >= 0) unused.push(performance.now() - before);
          expect(app.scene.layers).toHaveLength(2);
          resources(host, renderer, lazyLayers ? 1 : 2);
        }
      } finally {
        const before = performance.now();
        app.dispose();
        if (i >= 0 && !unuse) disposed.push(performance.now() - before);
      }
      expect(host.childElementCount).toBe(0);
    }

    // 堆采样单独运行，避免主动 GC 干扰计时。基线为空容器，增量包含 App 与全部图表。
    const growth: number[] = [];
    for (let i = 0; i < 3; i++) {
      const empty = await sampleHeap();
      const { app } = mount(host, renderer, count, lazyLayers);
      try {
        growth.push((await sampleHeap()) - empty);
      } finally {
        app.dispose();
      }
    }
    growth.sort((a, b) => a - b);
    console.log(`[bench:real] ${renderer} DPR ${devicePixelRatio} · ${count} 图 · lazyLayers=${lazyLayers} · ${layers} 层 · DOM 首帧 ${initial} → 首次提示 ${hovered} · 首帧 JS 堆增量中位数 ${mib(growth[1])} MiB` + ` · mean/p75 ms · 挂载 ${stats(mounted)} · 提示 ${stats(tooltip)} (${mounted.length} runs) · 卸载 ${stats(unused)} · 直接销毁 ${stats(disposed)} (${RUNS} runs)`);
  } finally {
    host.remove();
  }
}

for (const renderer of ['canvas', 'svg'] as const) {
  it.each([false, true])(
    `${renderer} 同一 App 的具名折线图图层与生命周期 lazyLayers=%s`,
    async (lazyLayers) => {
      for (const count of [1, 4, 8]) await measure(renderer, count, lazyLayers);
    },
    60_000,
  );
}
