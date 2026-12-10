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
// 聚合是调用方的事：框架只认「一行一个点」，不替谁求平均，也不知道一年该有几条记录
const byYear = new Map();
for (const row of monthly) {
  const year = Number(row.date.slice(0, 4));
  const values = byYear.get(year) ?? [];
  if (row.anomaly !== null) values.push(row.anomaly);
  byYear.set(year, values);
}

// 缺值用 null，不用 0：0 会真的画一条贴底的水平线，null 才断成两段，不会折回去连出一个假山峰。
// 这份数据本身一年不缺——1940–1945 在这里人为置空，为的是让「断成两段」看得见
const GAP = new Set([1940, 1941, 1942, 1943, 1944, 1945]);
const rows = [...byYear]
  .sort((a, b) => a[0] - b[0])
  .map(([year, values]) => ({
    year,
    v: GAP.has(year) || values.length === 0 ? null : Number((values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(2)),
    s: 'global',
  }));

const plot = { x: 54, y: 22, width: WIDTH - 78, height: HEIGHT - 64 };
// 域由调用方给定：0 在区间里，距平的正负才看得出来。随数据抖动的话，「哪一年更暖」会跟着变
const yScale = linearScale({ domain: [-0.8, 1.2], range: [plot.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// 距平的零点。它是一条普通的 line 节点，不是 guide——三个 guide 里没有「参考线」这个概念，
// 需要就直接画一条，位置由同一份 y 标度算出，不另抄一遍算式
const zero = Node.create('line', { stroke: C.axis, strokeWidth: 1 });
zero.shape.from(plot.x, plot.y + yScale.map(0), plot.x + plot.width, plot.y + yScale.map(0));
app.scene.add(zero);

const chart = chartPlugin({
  data: rows,
  // 身份只来自 key()：缺值的年份也保留 key，补上值就地复用
  key: (row) => `${row.s}-${row.year}`,
  channels: {
    x: { field: 'year', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
    y: { field: 'v', scale: yScale },
    // series 通道把数据分组：一组一条 path，组内由 mark 强制按 x 升序
    series: { field: 's' },
  },
  coord: cartesian(plot),
  markType: 'line',
  // monotone-x 不会冲过头：卡片样条在两个点之间可能先冲出区间再回来，
  // 一份逐年气温会在 1945 年旁边多画出一次不存在的高点。曲线只改「怎么连」，不改点的位置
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
