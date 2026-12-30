// 堆叠面积：三层各自一个 area 子层，行上带 `y0`（这一层的下界）——基线由行给，不写死 0
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createAreaMark, domainKeys, linearScale, pointScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 560;
const HEIGHT = 320;
// 左边留 48 给三位数的 y 轴刻度与竖排标题，下边留 26 给 x 轴，上边留 24 给图例
const PLOT = { x: 48, y: 26, width: WIDTH - 80, height: HEIGHT - 96 };

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

// 三层渠道，各自的月销量（万件）
const LAYERS = [
  { id: 'direct', name: '直营', color: C.series[0], values: [52, 58, 61, 66, 70, 74, 78, 83, 86, 90, 94, 99] },
  { id: 'franchise', name: '加盟', color: C.series[1], values: [30, 33, 36, 38, 42, 45, 48, 50, 53, 56, 58, 61] },
  { id: 'online', name: '线上', color: C.series[2], values: [12, 15, 18, 22, 26, 31, 36, 42, 49, 57, 66, 76] },
];

// 累计和是调用方的事：每行给「这一层的上界」和「下界」，mark 只认这两个数。
// 下界就是下一层的上界——所以堆叠是否对齐，取决于这里算得对不对，不取决于 mark。
const rows = MONTHS.map((m, i) => {
  const row = { m };
  let below = 0;
  for (const layer of LAYERS) {
    const top = below + layer.values[i];
    row[layer.id] = top;
    row[`${layer.id}0`] = below;
    below = top;
  }
  return row;
});

// 三层共用一把 y 尺子：各算各的域，层与层的边界就对不上了
const TOTAL = Math.ceil(Math.max(...rows.map((row) => row[LAYERS[2].id])) / 50) * 50;
const yScale = linearScale({ domain: [0, TOTAL], range: [PLOT.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.m,
  channels: {
    x: { field: 'm', scale: (domain) => pointScale({ domain: domainKeys(domain), range: [0, PLOT.width], padding: 0.03 }) },
    y: { field: LAYERS[0].id, scale: yScale },
  },
  coord: cartesian(PLOT),
  // 每层两个通道：y 是上界，y0 是下界。area mark 读 `${baselineChannel}0`，默认就是 y0
  children: LAYERS.map((layer) => ({
    type: layer.id,
    id: layer.id,
    channels: { y: { field: layer.id, scale: yScale }, y0: { field: `${layer.id}0`, scale: yScale } },
  })),
  // 上边描一道同色线：堆叠层的形状靠色块之间的边读，不靠阴影
  marks: LAYERS.map((layer) => ({ ...createAreaMark({ fill: layer.color, stroke: layer.color, strokeWidth: 1 }), type: layer.id })),
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 44, tick: { count: 4 }, title: { text: '万件' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
    {
      type: 'legend',
      ...C.guide.legend,
      x: PLOT.x + 26,
      y: 0,
      itemWidth: 84,
      itemHeight: 16,
      columns: 3,
      items: LAYERS.map((layer) => ({ label: layer.name, color: layer.color })),
    },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted, anchor = 'start') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

text('每一层的下界都是上一层的上界；三层共用一个标度实例，边界才对得齐', PLOT.x, HEIGHT - 12, 10, C.faint);

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()
return app;
