import { SvgRenderer } from '@weiliang0121/rendx-svg';

import { prepare } from './drawing';

import type { MiniChart, MiniChartSize, MiniChartSpec } from './types';

export type { AreaSpec, BarSegment, BarSpec, BoxSpec, BoxSummary, LineSpec, MiniChart, MiniChartSize, MiniChartSpec, ProgressSpec, QrSpec, SegmentsSpec } from './types';

function checkSize({ width, height }: MiniChartSize) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError('A mini-chart requires positive finite dimensions.');
  }
}

/** 在浏览器中创建行内 SVG。update 和 resize 复用根元素，dispose 将它移出文档。 */
export function createMiniChart(initialSize: MiniChartSize, initialSpec: MiniChartSpec): MiniChart {
  checkSize(initialSize);
  let paint = prepare(initialSpec);
  let size = { ...initialSize };
  const renderer = new SvgRenderer(size);
  const { el } = renderer;
  let disposed = false;

  function draw() {
    renderer.clear();
    paint(renderer, size);
    renderer.flush();
  }

  function setLabel(label?: string) {
    if (label) {
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', label);
      el.removeAttribute('aria-hidden');
    } else {
      el.removeAttribute('role');
      el.removeAttribute('aria-label');
      el.setAttribute('aria-hidden', 'true');
    }
  }

  function checkMounted() {
    if (disposed) throw new Error('This mini-chart was disposed.');
  }

  el.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
  setLabel(initialSpec.label);
  draw();

  return {
    el,
    update(spec) {
      checkMounted();
      paint = prepare(spec);
      setLabel(spec.label);
      draw();
    },
    resize(next) {
      checkMounted();
      checkSize(next);
      if (size.width === next.width && size.height === next.height) return;
      size = { ...next };
      renderer.resize(size);
      el.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
      draw();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.dispose();
    },
  };
}
