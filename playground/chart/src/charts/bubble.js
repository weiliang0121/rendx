// 气泡图：x / y 之外再挂一个 size 通道，半径由 sqrt 标度给，面积才正比于数值
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createPointMark, domainRange, linearScale, sqrtScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：Gapminder 2005 年 62 个国家的截面，来源见 shared/src/data/gapminder.js
import gapminder from './data/gapminder.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// 每行一个国家：x 生育率、y 预期寿命、尺寸 人口
const rows = gapminder.map((row) => ({ country: row.country, fertility: row.fertility, life: row.life, pop: row.pop }));

const plot = { x: 62, y: 20, width: WIDTH - 96, height: HEIGHT - 74 };

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.country,
  channels: {
    x: { field: 'fertility', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, plot.width] }) },
    y: { field: 'life', scale: (domain) => linearScale({ domain: domainRange(domain), range: [plot.height, 0] }) },
    // 尺寸通道：域从数据聚合，range 是半径像素（3–18）——范围由调用方给定，
    // 不去看别的点有多大再算。sqrt 标度让**面积**正比于人口，而不是半径
    size: { field: 'pop', scale: (domain) => sqrtScale({ domain: [0, domainRange(domain)[1]], range: [3, 18] }) },
  },
  coord: cartesian(plot),
  // 圆有半径，压在图边时该整个看见，所以这一层不裁
  children: [{ type: 'point', clip: false }],
  marks: [createPointMark({ fill: C.series[0], stroke: C.paper, strokeWidth: 1 })],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26, tick: { count: 6 }, title: { text: '总和生育率' } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 48, tick: { count: 5 }, title: { text: '预期寿命' } },
  ],
});
app.use(chart);

app.render();

return app;
