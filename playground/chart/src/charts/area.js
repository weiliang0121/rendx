// 面积图：和折线图同一份数据、同一套通道，只换 markType
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createAreaMark, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 和折线图那页逐字相同的来源——两页的差别只有 markType 和 mark 的选项
import monthly from './data/gistemp.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// 月记录 → 逐年均值：聚合口径与折线图那页一致，连缺值那一段也一致
const byYear = new Map();
for (const row of monthly) {
  const year = Number(row.date.slice(0, 4));
  const values = byYear.get(year) ?? [];
  if (row.anomaly !== null) values.push(row.anomaly);
  byYear.set(year, values);
}

const GAP = new Set([1940, 1941, 1942, 1943, 1944, 1945]);
const rows = [...byYear]
  .sort((a, b) => a[0] - b[0])
  .map(([year, values]) => ({
    year,
    v: GAP.has(year) || values.length === 0 ? null : Number((values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(2)),
    s: 'global',
  }));

const plot = { x: 54, y: 22, width: WIDTH - 78, height: HEIGHT - 64 };
const yScale = linearScale({ domain: [-0.8, 1.2], range: [plot.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// 零点同上：不画它，面积从 0 往上还是往下就只剩「基线在底」这一个线索
const zero = Node.create('line', { stroke: C.axis, strokeWidth: 1 });
zero.shape.from(plot.x, plot.y + yScale.map(0), plot.x + plot.width, plot.y + yScale.map(0));
app.scene.add(zero);

const chart = chartPlugin({
  data: rows,
  key: (row) => `${row.s}-${row.year}`,
  channels: {
    x: { field: 'year', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
    // 下边界由 baseline 决定，不是写死的 y = 0：改成 baseline: 1 就是「比 1°C 多出来的那部分」
    y: { field: 'v', baseline: 0, scale: yScale },
    series: { field: 's' },
  },
  coord: cartesian(plot),
  markType: 'area',
  // 面积两端在缺值处要一起断：多边形不会自己知道中间少了一块，断了才不会折回基线画出一块假的
  marks: [createAreaMark({ fill: C.series[0], stroke: C.series[0], strokeWidth: 1.5, curve: 'monotone-x' })],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5, maxLabels: 8 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26, tick: { interval: 20, maxLabels: 12 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 46, tick: { count: 5, maxLabels: 8 }, title: { text: '°C' } },
  ],
});
app.use(chart);

app.render();

return app;
