// 柱状图：类别轴 + 基线 0
// 这段代码就是真跑的那份：改了直接按 Run 重画，Reset 回到这里。
import {App, Node} from 'rendx-engine';
import {bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 300;

// ── 数据：12 个月的月度值 ──
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const rows = MONTHS.map((m, i) => ({m, v: VALUES[i]}));

// ── 画布：尺寸由这里给定，不读容器大小 ──
// `container` 是 playground 注入的元素，App 会自己在里面建 canvas
const plot = {x: 44, y: 20, width: WIDTH - 76, height: HEIGHT - 64};
const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

// plot 的浅底是示例自己的装饰，不属于 chart 插件
const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// ── 图表 ──
const chart = chartPlugin({
  data: rows,
  key: row => row.m,
  channels: {
    // 类别轴：domain 由数据里的 m 去重得来；柱宽来自 band 标度的 bandwidth()，不是传进来的数值
    x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25})},
    // baseline: 0 同时管两件事——把 0 并进 y 域、让柱底画在 0 上
    y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})},
  },
  coord: cartesian(plot),
});
app.use(chart);

// 文字按锚点居中：位置由标度算出，不需要量文本宽度
function text(content, x, y, size = 11, fill = '#56606d') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 标签位置取自同一个标度实例：和柱子对得上，不是自己另算一套
for (const row of rows) {
  const cx = plot.x + chart.scales.x.map(row.m);
  const cy = plot.y + chart.scales.y.map(row.v);
  text(row.m, cx, plot.y + plot.height + 14);
  text(String(row.v), cx, cy - 9, 10, '#98a2b3');
}

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()，不收的话旧 App 的事件会留在内存里
return app;
