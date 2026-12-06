// 箱线图：统计与几何分开，一个类别一个节点、一条 path 画完整个箱
import {App, Node} from 'rendx-engine';
import {bandScale, boxDomain, boxValueChannels, cartesian, chartPlugin, domainKeys, groupBox, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 320;

// ── 数据：三个团队的评分，B 队有一个人为的高分 ──
// 原始观测进 groupBox，五数留给它算——示例里不自己算分位数
const SCORES = {
  A: [62, 68, 70, 72, 74, 76, 78, 80, 82, 84],
  B: [55, 60, 62, 64, 66, 68, 70, 72, 74, 108],
  C: [70, 72, 74, 76, 78, 80],
};
const rows = Object.entries(SCORES).flatMap(([team, values]) => values.map(score => ({team, score})));

const plot = {x: 52, y: 24, width: WIDTH - 96, height: HEIGHT - 84};
const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

// ── 统计：一组观测 → 五数 + 异常值 ──
const {boxes} = groupBox(rows, {x: 'team', y: 'score'});

// 值域在「须端 ∪ 异常点」之外再留 5：boxDomain 的上下界正好压在须端与异常值上，
// 压在边界上的那半个方块会被裁掉。留白多少是调用方的决定（框架只负责把画到 plot 外的东西裁掉），
// 这里按 10 取整到 [50, 120]
const [boxLow, boxHigh] = boxDomain(boxes);
const yScale = linearScale({domain: [Math.floor((boxLow - 5) / 10) * 10, Math.ceil((boxHigh + 5) / 10) * 10], range: [plot.height, 0]});

const chart = chartPlugin({
  data: boxes,
  key: row => row.x,
  channels: {
    x: {field: 'x', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.45})},
    // 五个统计量共用同一个值标度实例，箱子、须、异常点才不会各按各的域错位
    ...boxValueChannels(boxes, {scale: yScale}),
  },
  coord: cartesian(plot),
  children: [
    {type: 'box', id: 'box'},
    // 均值点：共用同一个 y 标度实例，只换字段——子层覆盖只影响它声明过的通道
    {type: 'point', id: 'mean', channels: {y: {field: 'mean', scale: yScale}}},
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = '#56606d') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// y 轴网格与刻度：位置从同一个 yScale 来，所以和箱子的五数对齐
for (const value of [50, 60, 70, 80, 90, 100, 110]) {
  const y = plot.y + yScale.map(value);
  if (y < plot.y - 0.5 || y > plot.y + plot.height + 0.5) continue;
  const grid = Node.create('rect', {fill: '#eef1f6'});
  grid.shape.from(plot.x, y, plot.width, 1);
  app.scene.add(grid);
  text(String(value), plot.x - 16, y, 10, '#98a2b3');
}

// x 轴类别标签：类别中心由同一个 band 标度给出
const xScale = chart.scalesOf('box').x;
for (const box of boxes) text(String(box.x), plot.x + xScale.map(box.x), plot.y + plot.height + 18);

app.render();

return app;
