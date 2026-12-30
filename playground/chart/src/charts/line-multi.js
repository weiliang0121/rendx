// 三条折线各占一个子层，分别设置颜色和插值方式。
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createLineMark, domainKeys, linearScale, pointScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：五家科技公司 2000–2010 的月末收盘价（vega-datasets 的 stocks.csv）
import stocks from './data/stocks.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

// 560 是「页面上放得下」的给定宽度：预览栏在 1280 视口里约 580 宽
const WIDTH = 560;
const HEIGHT = 320;
// 左边留 44 给 y 轴（刻度 + 竖排标题），下边留 28 给 x 轴，上边留 26 给图例
const PLOT = { x: 44, y: 28, width: WIDTH - 76, height: HEIGHT - 100 };

// 三家公司分别使用直线、单调样条和阶梯线。
const SERIES = [
  { id: 'MSFT', name: '微软', color: C.series[0], curve: 'linear' },
  { id: 'AAPL', name: '苹果', color: C.series[1], curve: 'monotone-x' },
  { id: 'IBM', name: 'IBM', color: C.series[2], curve: 'step' },
];
const YEARS = ['2000', '2001', '2002', '2003', '2004', '2005', '2006', '2007', '2008', '2009'];

// ── 数据：月收盘 → 年均价 → 指数化 ──
// 按公司和年份分组，汇总各月收盘价。
const monthly = new Map();
for (const row of stocks) {
  if (!SERIES.some((series) => series.id === row.symbol)) continue;
  const key = `${row.symbol}-${row.date.slice(0, 4)}`;
  const bucket = monthly.get(key) ?? [];
  bucket.push(row.price);
  monthly.set(key, bucket);
}

const rows = YEARS.map((year) => {
  const row = { year };
  for (const { id } of SERIES) {
    const values = monthly.get(`${id}-${year}`) ?? [];
    row[id] = values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
  }
  return row;
});

// 将各公司的年均股价换算成以 2000 年为基期的指数，基期指数为 100。
for (const { id } of SERIES) {
  const base = rows[0][id];
  for (const row of rows) row[id] = row[id] === null ? null : Math.round((row[id] / base) * 1000) / 10;
}

// y 只给一个实例：三条线共用一把尺子。各自算域的话，交叉点会画在一个假的位置上
const values = rows.flatMap((row) => SERIES.map((series) => row[series.id])).filter((value) => value !== null);
const yScale = linearScale({ domain: [Math.floor(Math.min(...values) / 25) * 25, Math.ceil(Math.max(...values) / 25) * 25], range: [PLOT.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.year,
  channels: {
    // 将年份显式声明为类别，pointScale 为每年分配一个位置。
    x: { field: 'year', type: 'ordinal', scale: (domain) => pointScale({ domain: domainKeys(domain), range: [0, PLOT.width], padding: 0.04 }) },
    y: { field: 'MSFT', scale: yScale },
  },
  coord: cartesian(PLOT),
  // 三个子层：每层只覆盖「y 读哪一列」，x 仍来自图级那一份
  children: SERIES.map((series) => ({ type: series.id, id: series.id, channels: { y: { field: series.id, scale: yScale } } })),
  // 样式是 mark 的选项：颜色与曲线插值在同一处给定，子层只负责读哪一列
  marks: SERIES.map((series) => ({ ...createLineMark({ stroke: series.color, strokeWidth: 2.2, curve: series.curve }), type: series.id })),
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 42, tick: { count: 5 }, title: { text: '指数 2000=100' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
    {
      type: 'legend',
      ...C.guide.legend,
      x: PLOT.x + 24,
      y: 2,
      itemWidth: 96,
      itemHeight: 16,
      columns: 3,
      items: SERIES.map((series) => ({ label: series.name, color: series.color, shape: 'line' })),
    },
  ],
});
app.use(chart);

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()，不收的话旧 App 的事件会留在内存里
return app;
