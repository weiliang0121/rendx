// 柱状图：类别轴 + 基线 0
// 这段代码就是真跑的那份：改了直接按 Run 重画，Reset 回到这里。
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：GISTEMP 逐月气温距平，这里聚合成「十年均值」，来源见 shared/src/data/gistemp.js
import monthly from './data/gistemp.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 300;

// ── 数据：月记录 → 十年均值（1880s … 2010s）──
// 聚合口径是调用方定的：换成「五年」这张图就变成 28 根柱子，框架不管这件事
const decades = new Map();
for (const row of monthly) {
  const year = Number(row.date.slice(0, 4));
  const key = `${Math.floor(year / 10) * 10}s`;
  const bucket = decades.get(key) ?? [];
  if (row.anomaly !== null) bucket.push(row.anomaly);
  decades.set(key, bucket);
}
const rows = [...decades].filter(([, values]) => values.length > 0).map(([decade, values]) => ({ decade, v: Number((values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(2)) }));

// ── 画布：尺寸由这里给定，不读容器大小 ──
// `container` 是 playground 注入的元素，App 会自己在里面建 canvas
const plot = { x: 52, y: 20, width: WIDTH - 84, height: HEIGHT - 64 };
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

// plot 的浅底是示例自己的装饰，不属于 chart 插件
const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// ── 图表 ──
const chart = chartPlugin({
  data: rows,
  key: (row) => row.decade,
  channels: {
    // 类别轴：domain 由数据里的 decade 去重得来；柱宽来自 band 标度的 bandwidth()，不是传进来的数值
    x: { field: 'decade', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.24 }) },
    // 值轴留到 -0.8：这张图有负值，基线 0 必须落在图里，否则「低于平均值」的柱子会被裁掉
    y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [-0.8, Math.ceil(domainRange(domain)[1] * 10) / 10], range: [plot.height, 0] }) },
    series: { field: 'decade' },
  },
  coord: cartesian(plot),
  markType: 'bar',
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 5 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 44, tick: { count: 5 }, title: { text: '°C' } },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted) {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 数值标在柱端：柱子的长度靠眼估，读数靠这行字。正负各往外挪一点
const xScale = chart.scales.x;
const yScale = chart.scales.y;
for (const row of rows) {
  const x = plot.x + xScale.map(row.decade);
  const y = plot.y + yScale.map(row.v);
  text(row.v.toFixed(1), x, row.v >= 0 ? y - 9 : y + 9, 10, C.faint);
}

app.render();

return app;
