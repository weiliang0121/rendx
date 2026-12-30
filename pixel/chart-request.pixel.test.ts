import { afterEach, describe, expect, it, vi } from 'vitest';

import { chartFromSpec, parseChartRequest, prepareChartDataset, renderChartPNG, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { cleanup, mountApp } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const months = Array.from({ length: 8 }, (_, i) => `2026年${i + 1}月`);
const rows = months.map((month, i) => ({ month, rate: (i + 1) / months.length, amount: (i + 1) * 1250000 }));
const sales = prepareChartDataset(rows);
const datasets = new Map([['sales', sales]]);
const request = JSON.stringify({
  id: 'rates',
  data: { dataset: 'sales' },
  key: 'month',
  plot: 'auto',
  mark: { type: 'bar', options: { fill: 'blue' } },
  tooltip: { width: 120, lineHeight: 16 },
  channels: { x: { field: 'month', scale: 'band' }, y: { field: 'rate', baseline: 0 } },
  guides: [
    { type: 'axis', axis: 'x', label: { fill: 'red' } },
    { type: 'axis', axis: 'y', tick: { values: [0, 0.125, 0.5, 1], format: { type: 'number', precision: 1, percent: true, prefix: '同比' } }, label: { fill: 'red' } },
  ],
});

function labels(root: ParentNode) {
  return [...root.querySelectorAll('text')].map((el) => ({
    text: el.textContent,
    x: Number(el.getAttribute('x')),
    y: Number(el.getAttribute('y')),
    anchor: el.getAttribute('text-anchor'),
    baseline: el.getAttribute('dominant-baseline'),
  }));
}

function resolve(width: number, input = request) {
  const size = { width, height: 220 };
  const chart = parseChartRequest(input, { datasets, size });
  expect(chart.size).toEqual(size);
  expect(chart.spec.data).toBe(sales);
  const svg = new DOMParser().parseFromString(renderChartSVG(chart.spec, chart.size), 'image/svg+xml');
  expect(svg.documentElement.getAttribute('viewBox')).toBe(`0 0 ${width} ${size.height}`);
  return { ...chart, exported: labels(svg) };
}

describe('同一份图表请求复用宿主数据集', () => {
  it('窄屏抽稀月份、宽屏展示全部月份，交互 SVG 的标签和锚点与静态 SVG 一致', () => {
    const narrow = resolve(280);
    const wide = resolve(760);
    expect(narrow.spec.plot.width).toBeLessThan(wide.spec.plot.width);
    for (const { spec, size, exported } of [narrow, wide]) {
      const app = mountApp({ ...size, renderer: 'svg' });
      const chart = chartFromSpec(spec);
      app.use(chart).render();
      expect(labels(app.container!)).toEqual(exported);
      const xAxis = exported.filter(({ anchor }) => anchor === 'middle');
      const yAxis = exported.filter(({ anchor }) => anchor === 'end');
      expect(yAxis.map(({ text }) => text)).toEqual(['同比0.0%', '同比12.5%', '同比50.0%', '同比100.0%']);
      const visible = xAxis.map(({ text }) => text);
      if (size.width === 280) {
        expect(visible.length).toBeLessThan(months.length);
        expect(visible).toEqual(expect.arrayContaining([months[0], months.at(-1)]));
      } else {
        expect(visible).toEqual(months);
      }
      for (const { text, x } of xAxis) expect(chart.hitTest(x, size.height / 2)?.key).toBe(text);

      // 用浏览器的字形边界检验留白，不假定各平台中文和数字的具体字宽。
      let lastRight = 0;
      for (const el of app.container!.querySelectorAll('text')) {
        const box = el.getBBox();
        expect(box.x, el.textContent).toBeGreaterThanOrEqual(0);
        expect(box.y, el.textContent).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, el.textContent).toBeLessThanOrEqual(size.width);
        expect(box.y + box.height, el.textContent).toBeLessThanOrEqual(size.height);
        if (el.getAttribute('text-anchor') === 'middle') {
          expect(box.x, el.textContent).toBeGreaterThanOrEqual(lastRight);
          lastRight = box.x + box.width;
        }
      }

      const surface = app.observer.renderer.el;
      const bounds = surface.getBoundingClientRect();
      surface.dispatchEvent(new PointerEvent('pointermove', { clientX: bounds.left + xAxis[0].x, clientY: bounds.top + size.height / 2, bubbles: true }));
      app.render();
      const tip = app.getLayer(chart.layerNames.overlay)!.renderer.el;
      expect(labels(tip).map(({ text }) => text)).toEqual([months[0], 'bar 同比12.5%']);
    }
  });

  it('同一画布的两张图使用同一个数据集，百分比和金额各自保留独立导出的标签布局', () => {
    const rates = resolve(280);
    const amounts = resolve(
      280,
      JSON.stringify({
        id: 'amounts',
        data: { dataset: 'sales' },
        channels: { x: 'month', y: { field: 'amount', baseline: 0 } },
        guides: [{ type: 'axis', axis: 'y', side: 'right', tick: { values: [0, 10000000], format: { type: 'number', thousands: true, prefix: '销售额￥', suffix: '元' } } }],
      }),
    );
    const { width, height } = rates.size;
    const app = mountApp({ width: width * 2, height, renderer: 'svg', lazyLayers: true });
    const left = chartFromSpec(rates.spec);
    const plot = amounts.spec.plot;
    const right = chartFromSpec({ ...amounts.spec, plot: { ...plot, x: width + (plot.x ?? 0) } });
    app.use(left).use(right).render();
    expect(labels(app.getLayer(left.layerNames.labels)!.renderer.el)).toEqual(rates.exported);
    const layer = app.getLayer(right.layerNames.labels)!.renderer.el;
    expect(labels(layer)).toEqual(amounts.exported.map((label) => ({ ...label, x: width + label.x })));
    expect(amounts.exported.map(({ text }) => text)).toEqual(['销售额￥0元', '销售额￥10,000,000元']);
    for (const el of layer.querySelectorAll('text')) {
      const box = el.getBBox();
      expect(box.x + box.width).toBeLessThanOrEqual(width * 2);
    }
  });

  it.each([280, 760])('%i px 宿主的 Canvas 与 PNG 按 SVG 的文本和坐标绘制，合成后的位图保留每个标签', async (width) => {
    const { spec, size, exported } = resolve(width);
    const expected = exported.map(({ text, x, y }) => [text, x, y]);
    const draw = vi.spyOn(CanvasRenderingContext2D.prototype, 'fillText');
    const app = mountApp({ ...size, renderer: 'canvas' });
    app.use(chartFromSpec(spec)).render();
    expect(draw.mock.calls).toEqual(expected);
    draw.mockClear();
    const png = await createImageBitmap(await renderChartPNG(spec, size));
    try {
      expect(draw.mock.calls).toEqual(expected);
      expect([png.width, png.height]).toEqual([size.width * devicePixelRatio, size.height * devicePixelRatio]);
      const ctx = new OffscreenCanvas(size.width, size.height).getContext('2d')!;
      for (const image of [app.toCanvas(), png]) {
        ctx.clearRect(0, 0, size.width, size.height);
        ctx.drawImage(image, 0, 0, size.width, size.height);
        for (const { text, x, y, anchor } of exported) {
          // 只在锚点朝文字的一侧寻找红色笔画，不绑定单个抗锯齿像素。
          const area = anchor === 'end' ? ctx.getImageData(x - 16, y - 7, 16, 14) : ctx.getImageData(x - 10, y, 20, 14);
          const hasRed = area.data.some((v, i) => i % 4 === 0 && v > 240 && area.data[i + 1] < 16 && area.data[i + 3] > 32);
          expect(hasRed, text).toBe(true);
        }
      }
    } finally {
      png.close();
    }
  });
});
