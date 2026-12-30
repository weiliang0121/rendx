import { afterEach, describe, expect, it } from 'vitest';

import { chartFromSpec, parseChartRequest, renderChartCanvas, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { cleanup, mountApp } from './helpers';

afterEach(cleanup);

describe('长类别的自动斜排', () => {
  it.each(['top', 'bottom'])('%s 轴预览与导出使用相同变换，字形处于画布内，相邻文字有空隙', (side) => {
    const data = Array.from({ length: 8 }, (_, i) => ({ category: `华东区域销售组${i}`, value: i + 1 }));
    const size = { width: 280, height: 240 };
    const { spec } = parseChartRequest({ data, channels: { x: 'category', y: 'value' }, guides: [{ type: 'axis', side, label: { fill: 'red' } }] }, { size });
    const app = mountApp({ ...size, renderer: 'svg' });
    app.use(chartFromSpec(spec)).render();
    const labels = [...app.container!.querySelectorAll('text')];
    const svg = new DOMParser().parseFromString(renderChartSVG(spec, size), 'image/svg+xml');
    const exported = [...svg.querySelectorAll('text')];
    expect(labels.map((el) => el.textContent)).toEqual(data.map((row) => row.category));
    expect(exported.map((el) => el.textContent)).toEqual(data.map((row) => row.category));

    const canvas = renderChartCanvas(spec, size);
    const ctx = new OffscreenCanvas(size.width, size.height).getContext('2d')!;
    ctx.drawImage(canvas, 0, 0, size.width, size.height);
    let previous = -Infinity;
    for (const [i, el] of labels.entries()) {
      const matrix = el.getCTM()!;
      // 预览的变换在父组上，静态 SVG 直接写在文字节点上。
      const transform = exported[i].transform.baseVal.consolidate()!.matrix;
      for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) expect(matrix[key]).toBeCloseTo(transform[key], 4);
      const box = el.getBBox();
      expect(matrix.b).toBeLessThan(0);
      // 在旋转后的文字法线方向比较相邻字形边界，不要求水平包围盒分离。
      const normal = matrix.c * matrix.e + matrix.d * matrix.f;
      expect(normal + box.y).toBeGreaterThan(previous);
      previous = normal + box.y + box.height;
      for (const x of [box.x, box.x + box.width]) {
        for (const y of [box.y, box.y + box.height]) {
          const point = new DOMPoint(x, y).matrixTransform(matrix);
          expect(point.x).toBeGreaterThanOrEqual(0);
          expect(point.x).toBeLessThanOrEqual(size.width);
          expect(point.y).toBeGreaterThanOrEqual(0);
          expect(point.y).toBeLessThanOrEqual(size.height);
        }
      }
      // 位图在同一锚点朝外的首个字附近应当有红色笔画。
      const center = new DOMPoint(side === 'top' ? 7 : -7, 0).matrixTransform(matrix);
      const pixels = ctx.getImageData(center.x - 6, center.y - 6, 12, 12).data;
      expect(
        pixels.some((v, i) => i % 4 === 0 && v > 240 && pixels[i + 1] < 16 && pixels[i + 3] > 32),
        el.textContent,
      ).toBe(true);
    }
  });
});
