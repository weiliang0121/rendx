// @vitest-environment node
import { expect, test } from 'vitest';

import { parseChartRequest, prepareChartDataset, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import type { ChartRequest, ChartRequestOptions } from '@weiliang0121/rendx-chart-plugin';

test('绘图请求 · 50k 行折线，800 × 320，自动布局', async ({ bench }) => {
  const rows = Array.from({ length: 50000 }, (_, x) => ({ x, y: +(50 + 30 * Math.sin(x / 400) + 5 * Math.sin(x / 5)).toFixed(3) }));
  const size = { width: 800, height: 320 };
  const request = {
    channels: { x: 'x', y: 'y' },
    plot: 'auto',
    guides: [
      { type: 'axis', axis: 'x', tick: { format: { type: 'number', thousands: true } } },
      { type: 'axis', axis: 'y' },
    ],
    mark: { type: 'line', options: { sampling: 'minmax' } },
    data: { dataset: 'measurements' },
  } satisfies ChartRequest;
  const inline = JSON.stringify({ ...request, data: rows });
  const reference = JSON.stringify(request);
  const snapshot = prepareChartDataset(rows);
  const prepared = { size, datasets: new Map([['measurements', snapshot]]) };
  const cases: [string, string, ChartRequestOptions][] = [
    ['内联', inline, { size }],
    ['普通数组', reference, { size, datasets: new Map([['measurements', rows]]) }],
    ['复用快照', reference, prepared],
  ];

  // 先确认三条路径的图形和文字相同。独立 SVG 的裁剪节点使用随机标识。
  const charts = cases.map(([, json, options]) => parseChartRequest(json, options));
  const images = charts.map(({ spec, size }) => renderChartSVG(spec, size).replace(/chart-clip-[a-z0-9-]+/g, 'chart-clip'));
  expect(new Set(images).size).toBe(1);
  expect(charts[2].spec.data).toBe(snapshot);

  await bench('一次性准备快照', () => {
    prepareChartDataset(rows);
  }).run();
  for (const [name, json, options] of cases) {
    await bench(name + ' · 解析与布局 · ' + Buffer.byteLength(json) + ' B', () => {
      parseChartRequest(json, options);
    }).run();
  }
  await bench('复用快照 · 解析、布局与 SVG 导出', () => {
    const { spec, size } = parseChartRequest(reference, prepared);
    renderChartSVG(spec, size);
  }).run();
});
