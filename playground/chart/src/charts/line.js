// 折线图：一个系列一个节点，缺值处断成多段
import {App, Node} from 'rendx-engine';
import {cartesian, chartPlugin, createLineMark, domainRange, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 300;

// ── 数据：24 个时间点，t = 8、9 连续缺值 ──
// 缺值用 null，不用 0：0 会真的画一条贴底的水平线，null 才断成两段，不会折回去连出一个假山峰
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
  // 身份只来自 key()：同一个 t 在缺值时也保留 key，补上值就地复用
  key: row => `${row.s}-${row.t}`,
  channels: {
    x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
    // 域写死 [0, 100]：折线这一页想让缺值处的高低对比稳定，不随数据抖动
    y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
    // series 通道把数据分组：一组一条 path，组内由 mark 强制按 x 升序
    series: {field: 's'},
  },
  coord: cartesian(plot),
  markType: 'line',
  marks: [createLineMark({stroke: '#5b8ff9', strokeWidth: 2})],
});
app.use(chart);

app.render();

return app;
