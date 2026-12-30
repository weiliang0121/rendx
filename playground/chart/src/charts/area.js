// 填充年均气温距平曲线和零线之间的区域。
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createAreaMark, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 月度记录来自 GISTEMP，数据与折线图相同。
import monthly from './data/gistemp.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// 按年求均值，并将 1940 至 1945 年的数据设为 null，模拟连续缺值。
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

// 标出零距平参考线，便于区分正负距平。
const zero = Node.create('line', { stroke: C.axis, strokeWidth: 1 });
zero.shape.from(plot.x, plot.y + yScale.map(0), plot.x + plot.width, plot.y + yScale.map(0));
app.scene.add(zero);

const chart = chartPlugin({
  data: rows,
  key: (row) => `${row.s}-${row.year}`,
  channels: {
    x: { field: 'year', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
    // 将面积的基线设为零，正负距平分别向上和向下填充。
    y: { field: 'v', baseline: 0, scale: yScale },
    series: { field: 's' },
  },
  coord: cartesian(plot),
  markType: 'area',
  // 缺值区间两侧的面积分别闭合。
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
