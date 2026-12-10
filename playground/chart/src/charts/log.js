// 对数轴：值跨四个数量级时，线性轴会把小值压成贴底的一条线
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createPointMark, domainRange, formatSI, linearScale, logScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：Gapminder 2005 年 62 个国家，人口从 3 万到 13 亿，来源见 shared/src/data/gapminder.js
import gapminder from './data/gapminder.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

// 560 是「页面上放得下」的给定宽度：预览栏在 1280 视口里约 580 宽
const WIDTH = 560;
const HEIGHT = 300;
// 左边留 66：对数轴的标签是 100k / 1M 这种文本，加竖排标题要这么宽
const PLOT = { x: 66, y: 22, width: WIDTH - 98, height: HEIGHT - 84 };

const rows = gapminder.map((row) => ({ country: row.country, fertility: row.fertility, pop: row.pop }));

// 对数轴上的刻度不按线性等分，直接给值最省事：五个十进位
const TICKS = [100000, 1000000, 10000000, 100000000, 1000000000];
const label = (value) => formatSI(value);

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.country,
  channels: {
    // 生育率是线性的：它不跨数量级，压到对数轴上反而把 2 和 3 的差别夸大
    x: { field: 'fertility', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, PLOT.width] }) },
    // 人口是给定的 [1e4, 2e9]：不跟数据跑，才会出现「所有点都在域里、但底下留了一截」
    y: { field: 'pop', scale: logScale({ domain: [10000, 2000000000], range: [PLOT.height, 0] }) },
  },
  coord: cartesian(PLOT),
  // 点有半径，压在图边时该整个看见
  children: [{ type: 'point', clip: false }],
  marks: [createPointMark({ r: 3.2, fill: C.series[0], stroke: C.paper, strokeWidth: 0.6 })],
  guides: [
    // 网格与刻度用同一组值：网格线就画在标签那一行上，读数不用在两条线之间估算
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { values: TICKS } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 66, tick: { values: TICKS, format: label }, title: { text: '人口' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 30, tick: { count: 6 }, title: { text: '总和生育率' } },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted, anchor = 'start') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

text('同一个数轴上，1 万和 100 万在线性轴上不到 1 像素，在对数轴上和一亿一样宽', PLOT.x, HEIGHT - 12, 10, C.faint);

app.render();

return app;
