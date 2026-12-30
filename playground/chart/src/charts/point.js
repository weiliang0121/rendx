// 点图：逐行 mark，一个数据行一个节点
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createPointMark, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：帕尔默群岛 344 只企鹅的喙长与喙深（mm），来源见 shared/src/data/penguins.js
import penguins from './data/penguins.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// 344 行 = 344 个节点。id 用行号：数据里没有唯一键，行号是这份表能给的稳定身份
const rows = penguins.map((row, index) => ({ id: index, bill: row.billLength, depth: row.billDepth }));

const plot = { x: 56, y: 20, width: WIDTH - 90, height: HEIGHT - 74 };
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.id,
  channels: {
    x: { field: 'bill', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
    y: { field: 'depth', scale: (domain) => linearScale({ domain: domainRange(domain), range: [plot.height, 0] }) },
  },
  coord: cartesian(plot),
  // 逐行 mark：每一行一个节点，所以每点能单独 hover、单独换色。
  // 数据里有 2 行没量过喙：值映射不出位置，节点不画——行本身还在 join 表里，补上数就恢复
  // clip: false —— 圆有半径，压在图边时应该整个看见；柱、线、面、箱的溢出才该裁
  children: [{ type: 'point', clip: false }],
  marks: [createPointMark({ r: 3, fill: C.series[0], stroke: C.paper, strokeWidth: 0.5 })],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26, tick: { count: 6 }, title: { text: '喙长 mm' } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 42, tick: { count: 5 }, title: { text: '喙深 mm' } },
  ],
});
app.use(chart);

app.render();

return app;
