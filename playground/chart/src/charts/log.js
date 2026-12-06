// 对数轴：值跨四个数量级时，线性轴会把前几个月压成贴底的一条线
import {App, Node} from 'rendx-engine';
import {cartesian, chartPlugin, createLineMark, createPointMark, domainKeys, formatSI, logScale, pointScale} from 'rendx-chart-plugin';

// 560 是「页面上放得下」的给定宽度：预览栏在 1280 视口里约 580 宽
const WIDTH = 560;
const HEIGHT = 300;
// 左边留 62：对数轴的标签是 1k / 10k / 100k 这种四位文本，加竖排标题要这么宽
const PLOT = {x: 62, y: 22, width: WIDTH - 94, height: HEIGHT - 84};

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
// 一年增长约 50 倍：在线性轴上，1 月只到 12 月高度的 2%
const VALUES = [1200, 1600, 2100, 2800, 3900, 5200, 7800, 11000, 17000, 26000, 41000, 62000];
const rows = MONTHS.map((m, i) => ({m, v: VALUES[i]}));

// 对数轴上的刻度不按线性等分，直接给值最省事：1k / 10k / 100k 三个十进位
const TICKS = [1000, 10000, 100000];
const label = value => formatSI(value);

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const ACCENT = '#3f6ea8';

const chart = chartPlugin({
  data: rows,
  key: row => row.m,
  channels: {
    x: {field: 'm', scale: domain => pointScale({domain: domainKeys(domain), range: [0, PLOT.width], padding: 0.03})},
    // 域是给定的 [1000, 100000]：不跟数据跑，才会出现“所有点都在域里、但底下留了一截”
    y: {field: 'v', scale: logScale({domain: [1000, 100000], range: [PLOT.height, 0]})},
  },
  coord: cartesian(PLOT),
  // 折线 + 顶点：线讲趋势，点讲每个月的实际值
  children: [
    {type: 'trend', id: 'line'},
    {type: 'dot', id: 'dot'},
  ],
  marks: [
    {...createLineMark({stroke: ACCENT, strokeWidth: 2.2}), type: 'trend'},
    {...createPointMark({r: 3, fill: '#ffffff', stroke: ACCENT, strokeWidth: 1.6}), type: 'dot'},
  ],
  guides: [
    // 网格与刻度用同一组值：网格线就画在标签那一行上，读数不用在两条线之间估算
    {type: 'grid', axis: 'y', tick: {values: TICKS}},
    {type: 'axis', axis: 'y', size: 62, tick: {values: TICKS, format: label}, title: {text: '订单量'}},
    {type: 'axis', axis: 'x', size: 26},
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = '#56606d', anchor = 'start') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 每个点标出真实值：对数轴上相邻两点的距离相等，不等于差值相等。
// 首尾两个标签往内靠（start / end），否则会压到 y 轴刻度与画布右边缘
for (const [index, row] of rows.entries()) {
  const x = PLOT.x + chart.scales.x.map(row.m);
  const y = PLOT.y + chart.scales.y.map(row.v);
  const anchor = index === 0 ? 'start' : index === rows.length - 1 ? 'end' : 'middle';
  text(formatSI(row.v), x + (index === 0 ? 6 : index === rows.length - 1 ? -6 : 0), y - 10, 9, '#98a2b3', anchor);
}
text('线性轴上 1200 只到 62000 高度的 2%：前半年会挤成一条贴底的线', PLOT.x, HEIGHT - 12, 10, '#98a2b3');

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()
return app;
