// 多系列折线：三条线各自一个子层——一个 mark 只有一种样式（描边色、曲线插值），
// 要各自颜色就分三层；颜色可以一样时，一个 line mark 加 series 通道也能一次画完（见 line 那页）
import {App, Node} from 'rendx-engine';
import {cartesian, chartPlugin, createLineMark, domainKeys, linearScale, pointScale} from 'rendx-chart-plugin';

// 560 是「页面上放得下」的给定宽度：预览栏在 1280 视口里约 580 宽
const WIDTH = 560;
const HEIGHT = 320;
// 左边留 44 给 y 轴（刻度 + 竖排标题），下边留 28 给 x 轴，上边留 26 给图例
const PLOT = {x: 44, y: 28, width: WIDTH - 76, height: HEIGHT - 100};

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

// 三家的曲线插值不同：linear 直连、cardinal 过点平滑、step 走水平-竖直-水平
const SERIES = [
  {id: 'east', name: '华东', color: '#3f6ea8', curve: 'linear', values: [62, 70, 58, 81, 76, 88, 84, 92, 79, 87, 90, 96]},
  {id: 'north', name: '华北', color: '#d9480f', curve: 'cardinal', values: [40, 44, 52, 47, 58, 55, 63, 60, 68, 64, 71, 74]},
  {id: 'south', name: '华南', color: '#2f9e44', curve: 'step', values: [28, 33, 30, 36, 41, 38, 44, 47, 43, 50, 46, 53]},
];

// 一行是「这个月份的三家值」：三条线共用同一份数据、同一个 x
const rows = MONTHS.map((m, i) => {
  const row = {m};
  for (const series of SERIES) row[series.id] = series.values[i];
  return row;
});

// y 只给一个实例：三条线共用一把尺子。各自算域的话，交叉点会画在一个假的位置上
const yScale = linearScale({domain: [0, 100], range: [PLOT.height, 0]});

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: row => row.m,
  channels: {
    // 点标度：类别各自落在一个点上、带宽为 0——折线的 x 用它（band 的带宽在这里没有用）
    x: {field: 'm', scale: domain => pointScale({domain: domainKeys(domain), range: [0, PLOT.width], padding: 0.04})},
    y: {field: 'east', scale: yScale},
  },
  coord: cartesian(PLOT),
  // 三个子层：每层只覆盖「y 读哪一列」，x 仍来自图级那一份
  children: SERIES.map(series => ({type: series.id, id: series.id, channels: {y: {field: series.id, scale: yScale}}})),
  // 样式是 mark 的选项：颜色与曲线插值在同一处给定，子层只负责读哪一列
  marks: SERIES.map(series => ({...createLineMark({stroke: series.color, strokeWidth: 2.2, curve: series.curve}), type: series.id})),
  guides: [
    {type: 'grid', axis: 'y', tick: {count: 5}},
    {type: 'axis', axis: 'y', size: 42, tick: {count: 5}, title: {text: '万元'}},
    {type: 'axis', axis: 'x', size: 26},
    {
      type: 'legend',
      x: PLOT.x + 24,
      y: 2,
      itemWidth: 96,
      itemHeight: 16,
      columns: 3,
      items: SERIES.map(series => ({label: series.name, color: series.color, shape: 'line'})),
    },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = '#56606d', anchor = 'start') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

text('三条线共用一把 y 尺子；曲线插值分别是 linear / cardinal / step', PLOT.x, HEIGHT - 12, 10, '#98a2b3');

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()，不收的话旧 App 的事件会留在内存里
return app;
