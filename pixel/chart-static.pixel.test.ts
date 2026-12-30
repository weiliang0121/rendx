import { afterEach, describe, expect, it } from 'vitest';

import { chartFromSpec, parseChartRequest, parseChartSpec, prepareChartRequest, renderChartCanvas, renderChartPNG, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, cleanup, EMPTY, mountApp, RED } from './helpers';

import type { ResolvedChartRequest } from '@weiliang0121/rendx-chart-plugin';
import type { RGBA } from './helpers';

afterEach(cleanup);

const input = parseChartSpec({
  theme: { base: 'dark', background: '#223344', palette: ['red', 'blue'] },
  data: [
    { name: '一月', sales: 20 },
    { name: '二月', sales: 10 },
  ],
  plot: { x: 10, y: 10, width: 180, height: 80 },
  channels: { x: { field: 'name', scale: 'band' }, y: 'sales' },
  children: [{ type: 'bar' }, { type: 'bar', options: { width: 0.5 } }],
  transition: { enter: { duration: 500 } },
});

async function rasterize(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function checkPixels({ spec, size }: ResolvedChartRequest, samples: [number, number, RGBA][]) {
  const options = { ...size, background: null };
  const svg = await rasterize(new Blob([renderChartSVG(spec, options)], { type: 'image/svg+xml' }));
  const bitmap = renderChartCanvas(spec, options);
  for (const canvas of [svg, bitmap]) {
    const ratio = canvas.width / size.width;
    const context = canvas.getContext('2d')!;
    for (const [x, y, color] of samples) {
      expect([...context.getImageData(x * ratio, y * ratio, 1, 1).data], `${canvas === svg ? 'SVG' : 'Canvas'} (${x}, ${y})`).toEqual(color);
    }
  }
}

function preview({ spec, size }: ResolvedChartRequest) {
  const app = mountApp({ ...size, renderer: 'svg' });
  const chart = chartFromSpec(spec);
  app.use(chart).render();
  const surface = app.observer.renderer.el;
  const bounds = surface.getBoundingClientRect();
  function hover(x: number, y: number) {
    surface.dispatchEvent(new PointerEvent('pointermove', { clientX: bounds.left + x, clientY: bounds.top + y, bubbles: true }));
    app.render();
    const overlay = app.getLayer(chart.layerNames.overlay)!.renderer.el;
    return [...overlay.querySelectorAll('text')].map((el) => el.textContent);
  }
  return { chart, hover };
}

function check(canvas: HTMLCanvasElement, bg: RGBA, ratio: number) {
  expect(canvas.width).toBe(200 * ratio);
  expect(canvas.height).toBe(100 * ratio);
  const ctx = canvas.getContext('2d')!;
  const samples: [number, number, RGBA][] = [
    [1, 1, bg],
    [17, 25, RED],
    [55, 25, BLUE],
    [145, 25, bg],
    [145, 65, BLUE],
    [150, 95, bg],
  ];
  for (const [x, y, color] of samples) expect([...ctx.getImageData(x * ratio, y * ratio, 1, 1).data], `(${x},${y})`).toEqual(color);
}

describe('静态文件的解码与合成', () => {
  it.each([null, undefined])('SVG、Canvas、PNG 在背景为 %s 时保留相同层次和最终帧', async (background) => {
    const before = document.body.childElementCount;
    const options = { background };
    const color: RGBA = background === null ? EMPTY : [34, 51, 68, 255];
    const svg = renderChartSVG(input, options);
    const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    check(await rasterize(new Blob([svg], { type: 'image/svg+xml' })), color, 1);
    const canvas = renderChartCanvas(input, options);
    expect(canvas.isConnected).toBe(false);
    check(canvas, color, devicePixelRatio);
    const png = await renderChartPNG(input, options);
    expect(png.type).toBe('image/png');
    check(await rasterize(png), color, devicePixelRatio);
    expect(document.body.childElementCount).toBe(before);
  });
});

describe('聚合后按渠道堆叠', () => {
  const prepared = prepareChartRequest({
    data: [
      { day: '周一', channel: 'A', amount: 2 },
      { day: '周一', channel: 'B', amount: 6 },
      { day: '周一', channel: 'A', amount: 2 },
      { day: '周二', channel: 'A', amount: -5 },
      { day: '周二', channel: 'B', amount: -3 },
    ],
    transform: [
      { type: 'aggregate', groupBy: ['day', 'channel'], sum: 'amount' },
      { type: 'stack', field: 'amount', groupBy: ['day'] },
    ],
    channels: { x: 'day', y: { field: 'amount', scale: { type: 'linear', domain: [-10, 10] } }, color: 'channel' },
    theme: { palette: ['blue', 'red'], colorDomain: ['B', 'A'] },
    mark: 'bar',
  });

  it.each([320, 768, 1920])('画布宽度为 %i 时，SVG 和 Canvas 的正负柱段、颜色和空白一致', async (width) => {
    // 两个类别分别位于画布的 1/4 和 3/4。显式域内每单位高 10px，以零轴为界向两侧堆叠。
    await checkPixels(prepared.layout({ width, height: 200 }), [
      [width / 4, 80, RED],
      [width / 4, 30, BLUE],
      [width / 4, 120, EMPTY],
      [(3 * width) / 4, 120, RED],
      [(3 * width) / 4, 160, BLUE],
      [(3 * width) / 4, 190, EMPTY],
    ]);
  });
});

describe('报表请求的导出与指针预览', () => {
  const size = { width: 200, height: 200 };
  const tooltip = { width: 120, lineHeight: 18 };
  const LIME: RGBA = [0, 255, 0, 255];

  it('热力图按两个类别命中，零值可读，移到缺测格收起提示', async () => {
    const request = parseChartRequest(
      {
        data: [
          { day: '周一', slot: '上午', count: 0 },
          { day: '周一', slot: '下午', count: null },
          { day: '周二', slot: '上午', count: 10 },
          { day: '周二', slot: '下午', count: 5 },
        ],
        channels: { x: 'day', y: 'slot', value: 'count' },
        children: [{ type: 'heatmap', id: '访问量', options: { gap: 6, palette: ['blue', 'lime', 'red'] } }],
        tooltip,
      },
      { size },
    );
    await checkPixels(request, [
      [50, 50, BLUE],
      [50, 150, EMPTY],
      [150, 50, RED],
      [150, 150, LIME],
      [100, 50, EMPTY],
      [150, 100, EMPTY],
    ]);
    const { chart, hover } = preview(request);
    expect(hover(50, 50)).toEqual(['周一 · 上午', '访问量 0']);
    expect(chart.hitTest(50, 150)).toBeNull();
    expect(hover(50, 150)).toEqual([]);
    expect(hover(150, 150)).toEqual(['周二 · 下午', '访问量 5']);
  });

  it.each(['x', 'y'])('分组柱图以 %s 为数值轴，缺报留空，提示列出同类别的各个系列', async (valueAxis) => {
    const category = valueAxis === 'x' ? 'y' : 'x';
    const request = parseChartRequest(
      {
        data: [
          { day: '周一', channel: '堂食', count: 8 },
          { day: '周一', channel: '外卖', count: 4 },
          { day: '周二', channel: '外卖', count: 6 },
        ],
        channels: { [category]: { field: 'day', scale: 'band' }, [valueAxis]: { field: 'count', scale: { type: 'linear', domain: [0, 10] } }, color: 'channel' },
        theme: { palette: ['red', 'blue'] },
        mark: { type: 'bar', options: { grouped: true, valueAxis } },
        tooltip: { ...tooltip, hit: { axis: category } },
      },
      { size },
    );
    const at = (slot: number, count: number): [number, number] => (valueAxis === 'x' ? [count * 20, slot] : [slot, 200 - count * 20]);
    await checkPixels(request, [
      [...at(25, 7), RED],
      [...at(50, 2), EMPTY],
      [...at(75, 3), BLUE],
      [...at(75, 5), EMPTY],
      [...at(125, 3), EMPTY],
      [...at(175, 5), BLUE],
    ]);
    const { hover } = preview(request);
    expect(hover(...at(25, 7))).toEqual(['周一', '堂食 8', '外卖 4']);
    expect(hover(...at(175, 5))).toEqual(['周二', '外卖 6']);
  });

  it('瀑布图的减少项从前一余额开始，跨零后合计仍从零画起', async () => {
    const request = parseChartRequest(
      {
        data: [
          { step: '销售', amount: 8, kind: '增加' },
          { step: '成本', amount: -3, kind: '减少' },
          { step: '人工', amount: -7, kind: '减少' },
          { step: '利润', total: true, kind: '合计' },
        ],
        transform: [{ type: 'waterfall', field: 'amount', total: 'total', as: ['start', 'end'] }],
        channels: { x: { field: 'step', scale: 'band' }, y: { field: 'end', scale: { type: 'linear', domain: [-10, 10] } }, color: 'kind' },
        theme: { colorDomain: ['增加', '减少', '合计'], palette: ['red', 'blue', 'lime'] },
        mark: 'bar',
      },
      { size },
    );
    // 四段依次为 0→8、8→5、5→−2、0→−2，零线在 y=100。
    await checkPixels(request, [
      [25, 80, RED],
      [75, 30, BLUE],
      [75, 60, EMPTY],
      [125, 40, EMPTY],
      [125, 60, BLUE],
      [125, 110, BLUE],
      [175, 90, EMPTY],
      [175, 110, LIME],
      [175, 130, EMPTY],
    ]);
  });
});
