// 箱线图：统计与几何分开，一个类别一个节点、一条 path 画完整个箱
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, boxDomain, boxValueChannels, cartesian, chartPlugin, createBoxMark, domainKeys, groupBox, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：帕尔默群岛 344 只企鹅的测量值，来源与字段见 shared/src/data/penguins.js
import penguins from './data/penguins.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 320;

// ── 数据：三个物种的体重（g）──
// 原始观测进 groupBox，五数留给它算——示例里不自己算分位数。
// 344 行里有 2 行没称过体重：先滤掉。统计函数不吃 null，缺的行也不该混进样本量（n 会跟着变）
const rows = penguins.filter((row) => row.mass !== null).map((row) => ({ species: row.species, mass: row.mass }));

const plot = { x: 64, y: 24, width: WIDTH - 108, height: HEIGHT - 84 };
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// ── 统计：一组观测 → 五数 + 异常值 ──
const { boxes } = groupBox(rows, { x: 'species', y: 'mass' });

// 值域在「须端 ∪ 异常点」之外再留 50g：boxDomain 的上下界正好压在须端与异常值上，
// 压在边界上的那半个方块会被裁掉。留白多少是调用方的决定（框架只负责把画到 plot 外的东西裁掉），
// 这里按 500 取整到整数刻度
const [boxLow, boxHigh] = boxDomain(boxes);
const lo = Math.floor((boxLow - 50) / 500) * 500;
const hi = Math.ceil((boxHigh + 50) / 500) * 500;
const yScale = linearScale({ domain: [lo, hi], range: [plot.height, 0] });

const chart = chartPlugin({
  data: boxes,
  key: (row) => row.x,
  channels: {
    x: { field: 'x', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.45 }) },
    // 五个统计量共用同一个值标度实例，箱子、须、异常点才不会各按各的域错位
    ...boxValueChannels(boxes, { scale: yScale }),
  },
  coord: cartesian(plot),
  // 箱体填系列色、线与中位数用正文色：mark 只有一种 fill + 一种 stroke，
  // 深色下 fill 若是浅蓝，整块会白得刺眼；whisker 用 ink 才在两个主题里都看得清
  marks: [createBoxMark({ fill: C.series[0], stroke: C.ink, strokeWidth: 1 })],
  children: [
    { type: 'box', id: 'box' },
    // 均值点：共用同一个 y 标度实例，只换字段——子层覆盖只影响它声明过的通道
    { type: 'point', id: 'mean', channels: { y: { field: 'mean', scale: yScale } } },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted) {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// y 轴网格与刻度：位置从同一个 yScale 来，所以和箱子的五数对齐
for (let value = lo; value <= hi; value += 500) {
  const y = plot.y + yScale.map(value);
  if (y < plot.y - 0.5 || y > plot.y + plot.height + 0.5) continue;
  const grid = Node.create('rect', { fill: C.hilite });
  grid.shape.from(plot.x, y, plot.width, 1);
  app.scene.add(grid);
  text(String(value), plot.x - 18, y, 10, C.faint);
}

// x 轴类别标签：类别中心由同一个 band 标度给出
const xScale = chart.scalesOf('box').x;
for (const box of boxes) text(String(box.x), plot.x + xScale.map(box.x), plot.y + plot.height + 18);

app.render();

return app;
