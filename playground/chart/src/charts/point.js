// 点图：逐行 mark，一个数据行一个节点
import {App, Node} from 'rendx-engine';
import {cartesian, chartPlugin, createPointMark, domainRange, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 300;

// 同样是折线图那 24 个点，包括 t = 8、9 的缺值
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
    y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
    series: {field: 's'},
  },
  coord: cartesian(plot),
  // 逐行 mark：24 行 = 24 个节点，所以每点能单独 hover、单独换色。
  // 缺值那 2 行不画，但节点身份还在 join 表里，补上值就地恢复
  // clip: false —— 圆有半径，压在图边时应该整个看见；柱、线、面、箱的溢出才该裁
  children: [{type: 'point', clip: false}],
  marks: [createPointMark({r: 4, fill: '#5b8ff9'})],
});
app.use(chart);

app.render();

return app;
