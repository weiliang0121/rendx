import { describe, expect, it } from 'vitest';

import { parseChartSpec, renderChartCanvas, renderChartPNG, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, EMPTY, RED } from './helpers';

import type { RGBA } from './helpers';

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
