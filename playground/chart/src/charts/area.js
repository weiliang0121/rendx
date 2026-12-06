// 面积图：和折线图同一份数据、同一套通道，只换 markType
import {App, Node} from 'rendx-engine';
import {cartesian, chartPlugin, createAreaMark, domainRange, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 300;

// 这份字面量和折线图那页逐字相同——两页的差别只有 markType 和 mark 的选项
const rows = [];
for (let t = 0; t < 24; t += 1) {
  const wave = 50 + 30 * Math.sin((t / 23) * Math.PI * 2);
  rows.push({t, v: t === 8 || t === 9 ? null : Math.round(wave), s: 'alpha'});
}

const plot = {x: 44, y: 20, width: WIDTH - 76, height: HEIGHT - 64};
const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: row => `${row.s}-${row.t}`,
  channels: {
    x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
    // 下边界由 baseline 决定，不是写死的 y = 0：改成 baseline: 100 就是自上而下的面积
    y: {field: 'v', baseline: 0, scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
    series: {field: 's'},
  },
  coord: cartesian(plot),
  markType: 'area',
  marks: [createAreaMark({fill: 'rgba(91,143,249,0.35)', stroke: '#5b8ff9', strokeWidth: 1.5})],
});
app.use(chart);

app.render();

return app;
