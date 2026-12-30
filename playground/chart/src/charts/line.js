// 折线图：一个系列一个节点，缺值处断成多段
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createLineMark, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：NASA GISTEMP 的全球气温距平，逐月 1644 条。来源与字段写在 shared/src/data/gistemp.js 的文件头
import monthly from './data/gistemp.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// ── 数据：月记录 → 逐年均值 ──
// 按年汇总月度记录，每年计算一个均值。
const byYear = new Map();
for (const row of monthly) {
  const year = Number(row.date.slice(0, 4));
  const values = byYear.get(year) ?? [];
  if (row.anomaly !== null) values.push(row.anomaly);
  byYear.set(year, values);
}

// 示例将 1940 至 1945 年的数值设为 null，让折线在这六年间断开。
// 如果改为 0，曲线会经过零距平参考线。
const GAP = new Set([1940, 1941, 1942, 1943, 1944, 1945]);
const rows = [...byYear]
  .sort((a, b) => a[0] - b[0])
  .map(([year, values]) => ({
    year,
    v: GAP.has(year) || values.length === 0 ? null : Number((values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(2)),
    s: 'global',
  }));

const plot = { x: 54, y: 22, width: WIDTH - 78, height: HEIGHT - 64 };
// 纵轴范围包含 0，便于区分正负距平。
const yScale = linearScale({ domain: [-0.8, 1.2], range: [plot.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// 用折线的纵轴标度计算零距平参考线的位置。
const zero = Node.create('line', { stroke: C.axis, strokeWidth: 1 });
zero.shape.from(plot.x, plot.y + yScale.map(0), plot.x + plot.width, plot.y + yScale.map(0));
app.scene.add(zero);

const chart = chartPlugin({
  data: rows,
  // 以系列和年份标识每条记录，缺值年份也保留行键。
  key: (row) => `${row.s}-${row.year}`,
  channels: {
    x: { field: 'year', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
    y: { field: 'v', scale: yScale },
    // series 通道把数据分组：一组一条 path，组内由 mark 强制按 x 升序
    series: { field: 's' },
  },
  coord: cartesian(plot),
  markType: 'line',
  // monotone-x 在相邻年份的取值范围内平滑插值。
  marks: [createLineMark({ stroke: C.series[0], strokeWidth: 2, curve: 'monotone-x' })],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5, maxLabels: 8 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26, tick: { interval: 20, maxLabels: 12 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 46, tick: { count: 5, maxLabels: 8 }, title: { text: '°C' } },
  ],
});
app.use(chart);

app.render();

return app;
