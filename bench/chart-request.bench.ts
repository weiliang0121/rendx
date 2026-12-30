// @vitest-environment node
import { expect, test } from 'vitest';

import { createChartSession, parseChartRequest, prepareChartDataset, prepareChartRequest, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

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

test('绘图请求 · 50k 笔订单，聚合和堆叠后适配三种宽度', async ({ bench }) => {
  const rows = Array.from({ length: 50000 }, (_, i) => ({ product: '商品分类名称' + ((i % 12) + 1), channel: ['线上', '门店'][Math.floor(i / 12) % 2], sales: (i % 997) + 1 }));
  const datasets = new Map([['orders', prepareChartDataset(rows)]]);
  const input = JSON.stringify({
    data: { dataset: 'orders' },
    transform: [
      { type: 'aggregate', groupBy: ['product', 'channel'], sum: 'sales' },
      { type: 'stack', groupBy: ['product'], field: 'sales' },
    ],
    mark: 'bar',
    channels: { x: 'product', y: 'sales', color: 'channel' },
    guides: [
      { type: 'axis', axis: 'x' },
      { type: 'axis', axis: 'y', tick: { format: { type: 'number', compact: 'zh' } } },
    ],
  } satisfies ChartRequest);
  const sizes = [320, 800, 1920].map((width) => ({ width, height: 320 }));
  const prepared = prepareChartRequest(input, { datasets });
  const charts = sizes.map((size) => prepared.layout(size));
  const session = createChartSession(input, { datasets });
  const initial = session.current.spec.data;
  expect(charts[0].spec.data).toHaveLength(24);
  for (const [i, size] of sizes.entries()) {
    expect(charts[i].spec.data).toBe(charts[0].spec.data);
    expect(charts[i]).toEqual(parseChartRequest(input, { datasets, size }));
    expect(session.update({}, { size })).toEqual(charts[i]);
    expect(session.current.spec.data).toBe(initial);
  }
  await bench('分别解析并排版三次', () => {
    for (const size of sizes) parseChartRequest(input, { datasets, size });
  }).run();
  await bench('准备一次请求并排版三次', () => {
    const current = prepareChartRequest(input, { datasets });
    for (const size of sizes) current.layout(size);
  }).run();
  await bench('只复用已有结果排版三次', () => {
    for (const size of sizes) prepared.layout(size);
  }).run();
  await bench('对已有图表会话调整三次尺寸（未挂载）', () => {
    for (const size of sizes) session.update({}, { size });
  }).run();
});
