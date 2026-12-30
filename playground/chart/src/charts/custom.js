// 自定义 mark 绘制响应时长标签，自定义 guide 绘制目标线。
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, createBarMark, domainKeys, linearScale, project, toScreen } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 560;
const HEIGHT = 300;

// 五个渠道的平均首次响应时长，单位小时；目标 24 小时是业务给的，不是这份数据算出来的
const TARGET = 24;
const rows = [
  { channel: '自助', hours: 2.4 },
  { channel: '在线', hours: 6.1 },
  { channel: '电话', hours: 11.8 },
  { channel: '邮件', hours: 26.5 },
  { channel: '现场', hours: 41.2 },
];

const plot = { x: 56, y: 24, width: WIDTH - 88, height: HEIGHT - 72 };
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// ── 自定义 mark：柱顶的数值标签 ──
// 契约只有三件事：建节点、写属性与几何、销毁。数据从哪来、什么时候重算，仍归 chart 管——
// 所以它自动吃到了 join（数据多了少了会自动增删节点）、节点池、裁剪与过渡。
const valueLabel = {
  type: 'value-label',
  // 文字不参与命中：点在标签上应该命中所属的那根柱子，而不是这块没有意义的空白
  traits: { pickable: false },
  create: () => Node.create('text', { fontSize: 10, fill: C.muted, textAnchor: 'middle', fontFamily: 'system-ui, sans-serif' }),
  update(node, row, ctx) {
    // 两个通道各过一次标度，再把标度空间的点交给坐标：mark 不自己去读字段，也不自己缩放
    const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values.y));
    if (!point) {
      // 缺值不画：留在原来的位置会冒充一条真实读数，但节点身份要留着（数据回来仍是它）
      node.setVisible(false);
      return;
    }
    if (!node.visible) node.setVisible(true);
    // 几何走 shape.from()：它自己标脏（needUpdate），重绘和包围盒都跟得上，不必再 node.setDirty
    node.shape.from(`${row.values.y}h`, point[0], point[1] - 8);
  },
};

// 用自定义 guide 在目标线的左上方标注目标时长。
// guide 是纯函数：同一份 ctx 永远给出同样的坐标，所以它能在单测里逐值断言，也不测量任何文本。
// 样式（颜色、线宽、字号）不在 ctx 里——与网格的 stroke、轴的 line.color 同一个惯例：从闭包拿。
// 主题一切换，示例整页重建一次，闭包里读到的就是新颜色。
const targetGuide = {
  type: 'custom',
  id: 'target',
  build: (ctx) => {
    const y = project(ctx.scales.y, TARGET);
    if (y === undefined) return [];
    const [, py] = ctx.coord.map(0, y);
    const right = ctx.plot.x + ctx.plot.width;
    return [
      { id: 'line', layer: 'guides', attrs: { stroke: C.axis, strokeWidth: 1, strokeDasharray: '5,4' }, geometry: { kind: 'line', x1: ctx.plot.x, y1: py, x2: right, y2: py } },
      // 将标注放在 labels 层，文字位置由绘图区左边界和目标线高度确定。
      {
        id: 'label',
        layer: 'labels',
        attrs: { fill: C.muted, fontSize: 10, textAnchor: 'start', dominantBaseline: 'middle', fontFamily: 'system-ui, sans-serif' },
        geometry: { kind: 'text', text: `目标 ${TARGET}h`, x: ctx.plot.x + 2, y: py - 9 },
      },
    ];
  },
};

const chart = chartPlugin({
  data: rows,
  key: (row) => row.channel,
  channels: {
    x: { field: 'channel', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.34 }) },
    // y 的域只向上取整到 12 的倍数：柱顶那行字要落在 plot 里，而 41.2 顶到 48 就够了
    y: { field: 'hours', baseline: 0, scale: () => linearScale({ domain: [0, 48], range: [plot.height, 0] }) },
  },
  coord: cartesian(plot),
  // 注册在这里的类型，children 里就能按 type 用；也可以之后 chart.register(定义)。
  // 同名就是覆盖：createBarMark() 的 type 就叫 'bar'，于是内置那根柱子换成这个颜色
  marks: [createBarMark({ fill: C.series[3] }), valueLabel],
  guides: [{ type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } }, { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 }, { type: 'axis', ...C.guide.axis, axis: 'y', size: 40, tick: { count: 4 }, title: { text: '小时' } }, targetGuide],
  children: [
    { type: 'bar' },
    // 标签必须关掉裁剪：柱顶那行字本来就压在 plot 边缘，裁一半就不像标签了
    { type: 'value-label', clip: false },
  ],
});
app.use(chart);

app.render();

return app;
