// 横向条形图：valueAxis 换成 x —— 值轴走 x、类别轴走 y
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, createBarMark, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// ── 数据：部门人数 ──
const DEPTS = ['研发', '设计', '市场', '运营', '客服', '财务'];
const COUNTS = [128, 36, 52, 44, 30, 18];
const rows = DEPTS.map((dept, i) => ({ dept, n: COUNTS[i] }));

const plot = { x: 60, y: 20, width: WIDTH - 96, height: HEIGHT - 64 };
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.dept,
  channels: {
    // 值轴在 x 上：柱长来自线性标度的差，baseline: 0 让左端落在 0 而不是 plot 左边框
    x: { field: 'n', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [0, plot.width] }) },
    // 类别轴在 y 上：band 标度管的是行高
    y: { field: 'dept', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.height], paddingInner: 0.3 }) },
  },
  coord: cartesian(plot),
  // 只改这一处：横向柱子的宽高来源在 mark 里换，通道和坐标都不用动
  marks: [createBarMark({ valueAxis: 'x', fill: C.series[0] })],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted) {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 类别名放在 plot 左侧外面：不占绘图区，名字长了也不用挤
for (const row of rows) {
  const cy = plot.y + chart.scales.y.map(row.dept);
  text(row.dept, plot.x - 26, cy);
  text(String(row.n), plot.x + chart.scales.x.map(row.n) + 16, cy, 10, C.faint);
}

app.render();

return app;
