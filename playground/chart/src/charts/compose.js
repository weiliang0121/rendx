// 组合图：柱读 v 看左轴、线读 rate 看右轴
import {App, Node} from 'rendx-engine';
import {bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 300;

// ── 数据：12 个月，两个量级差很大的指标 ──
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const rows = MONTHS.map((m, i) => ({m, v: VALUES[i], rate: 12 + (i % 4) * 9 + i * 1.5}));

// 右边留得更宽：右轴刻度要地方放
const plot = {x: 44, y: 20, width: WIDTH - 108, height: HEIGHT - 64};
const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: row => row.m,
  channels: {
    // 图级 x：两个子层共用同一份，只算一次
    x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25})},
    // 图级 y：给柱用，也顺带定义了左轴
    y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})},
  },
  coord: cartesian(plot),
  children: [
    {type: 'bar', id: 'bar'},
    {
      type: 'line',
      id: 'rate',
      // 只有这个子层覆盖 y：x 没声明，所以还是图级那一份，两条图才对得齐
      channels: {y: {field: 'rate', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})}},
    },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = '#56606d') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 两个轴各取各的标度：域不同，所以同一个数值在左右两边的 y 位置也不同
const left = chart.scalesOf('bar').y;
const right = chart.scalesOf('rate').y;
for (const value of [0, 25, 50, 75, 100]) {
  text(String(value), plot.x - 12, plot.y + left.map(value), 10, '#98a2b3');
}
for (const value of [0, 10, 20, 30]) {
  const y = plot.y + right.map(value);
  if (y < 0 || y > plot.y + plot.height) continue;
  text(String(value), plot.x + plot.width + 22, y, 10, '#7b9ee8');
}

app.render();

return app;
