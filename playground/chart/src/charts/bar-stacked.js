// 堆叠柱：一个类别上叠三段，段与段的边界由行上的 y0 给——柱子的「底」不是 0，而是前一段的顶
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, createBarMark, domainKeys, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 560;
const HEIGHT = 320;
// 左边留 44 给 y 轴，下边留 44 给两行 x 标签（类别 + 合计）
const PLOT = { x: 44, y: 26, width: WIDTH - 76, height: HEIGHT - 104 };

const QUARTERS = ['24Q1', '24Q2', '24Q3', '24Q4', '25Q1', '25Q2', '25Q3', '25Q4'];

// 三段营收，单位万元
const SEGMENTS = [
  { id: 'product', name: '产品', color: C.series[0], values: [42, 50, 46, 58, 62, 68, 65, 74] },
  { id: 'service', name: '服务', color: C.series[1], values: [28, 30, 33, 35, 38, 40, 44, 47] },
  { id: 'license', name: '授权', color: C.series[2], values: [15, 18, 22, 26, 31, 36, 42, 50] },
];

// 累计由调用方算：row[id] 是这一段的顶，row[id + '0'] 是这一段的底
const rows = QUARTERS.map((q, i) => {
  const row = { q };
  let below = 0;
  for (const segment of SEGMENTS) {
    const top = below + segment.values[i];
    row[segment.id] = top;
    row[`${segment.id}0`] = below;
    below = top;
  }
  row.total = below;
  return row;
});

// 三段共用一个 y 标度实例：每个子层各算域的话，第 2 段会被画成和它自己的柱一样高
const TOTAL = Math.ceil(Math.max(...rows.map((row) => row.total)) / 20) * 20;
const yScale = linearScale({ domain: [0, TOTAL], range: [PLOT.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.q,
  channels: {
    // 柱宽来自 bandwidth()：三段读同一个 x，所以三段的宽窄自动一致、边界不会错开
    x: { field: 'q', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.34 }) },
    y: { field: SEGMENTS[0].id, scale: yScale },
  },
  coord: cartesian(PLOT),
  // 每段两个通道：y 是顶、y0 是底。bar mark 用 baselineOf 读 `${baselineChannel}0`
  children: SEGMENTS.map((segment) => ({
    type: segment.id,
    id: segment.id,
    channels: { y: { field: segment.id, scale: yScale }, y0: { field: `${segment.id}0`, scale: yScale } },
  })),
  marks: SEGMENTS.map((segment) => ({ ...createBarMark({ fill: segment.color }), type: segment.id })),
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 44, tick: { count: 4 }, title: { text: '万元' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
    {
      type: 'legend',
      ...C.guide.legend,
      x: PLOT.x + 30,
      y: 0,
      itemWidth: 84,
      itemHeight: 16,
      columns: 3,
      items: SEGMENTS.map((segment) => ({ label: segment.name, color: segment.color })),
    },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted, anchor = 'start') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 合计写在类别下面：堆叠柱读的是「顶在哪里」，合计就是这个顶
for (const row of rows) {
  const x = PLOT.x + chart.scales.x.map(row.q);
  text(String(row.total), x, PLOT.y + PLOT.height + 30, 9, C.faint, 'middle');
}
text('类别下方是合计：它等于最上面那一段的顶，不是三段相加的另一次计算', PLOT.x, HEIGHT - 12, 10, C.faint);

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()
return app;
