// 小提琴图：密度是统计量，几何只负责把 (value, density) 摊成一条闭合轮廓
import {App, Node} from 'rendx-engine';
import {bandScale, boxValueChannels, cartesian, chartPlugin, createBoxMark, domainKeys, groupViolin, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 340;
// 左边 44 给 y 轴（三位数标签 + 间距），下边 30 给 x 轴
const PLOT = {x: 44, y: 26, width: WIDTH - 76, height: HEIGHT - 84};

// ── 确定性伪随机：同一份代码每次跑出的图一模一样，截图才可比（不用 Math.random）──
function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    // 32 位 LCG：Math.imul 做精确的 32 位乘法，结果不会因双精度丢低位
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
// Box–Muller：均匀 → 标准正态
function normal(rand) {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
const draws = (seed, count, make) => {
  const rand = makeRandom(seed);
  return Array.from({length: count}, () => make(rand));
};
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// ── 数据：四个班的分数，形状各不相同 ──
// 双峰用两簇交替排（各 25 个），不靠“随机数判簇”：那会引入成批偏差，
// 一半样本变成三分之一，中位数就跑偏了，双峰也不再对称
const bimodal = (lowSeed, highSeed, half, meanLow, meanHigh, sd) => {
  const low = draws(lowSeed, half, rand => meanLow + sd * normal(rand));
  const high = draws(highSeed, half, rand => meanHigh + sd * normal(rand));
  return low.flatMap((value, index) => [value, high[index]]);
};

const GROUPS = [
  // 双峰：一次小测一次大考，两簇之间没有过渡——箱线图看不出这件事，小提琴一眼能看出
  {team: 'A 班', values: bimodal(11, 12, 25, 36, 80, 4)},
  // 单峰居中
  {team: 'B 班', values: draws(23, 40, rand => 58 + 9 * normal(rand))},
  // 右偏：密度最大的地方在低分一侧，长尾拖到高分（指数分布的形状）
  {team: 'C 班', values: draws(37, 40, rand => 42 + 16 * -Math.log(1 - rand()))},
  // 窄峰：方差小，峰高最高（同一把尺子下就是最宽的那根）
  {team: 'D 班', values: draws(51, 40, rand => 70 + 8 * normal(rand))},
];
const rows = GROUPS.flatMap(({team, values}) => values.map(score => ({team, score: Math.round(clamp(score, 0, 100))})));

// ── 统计：一组观测 → 密度轮廓 + 五数概括（同一份数据，喂给两个 mark）──
const {violins, extent} = groupViolin(rows, {x: 'team', y: 'score', steps: 40});

// 值域要盖住网格的两端：密度在数据端点之外还有尾巴，轴只覆盖到观测极值会把轮廓切掉
const yDomain = [Math.floor(extent[0] / 10) * 10, Math.ceil(extent[1] / 10) * 10];
const yScale = linearScale({domain: yDomain, range: [PLOT.height, 0]});

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: violins,
  key: row => row.x,
  channels: {
    // paddingInner 小一点：轮廓的最大宽度来自 bandwidth()，间隙太大就只剩一根细针
    x: {field: 'x', scale: domain => bandScale({domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.2})},
    // 五数 + 值轴共用同一个标度实例；points / maxDensity 没有标度，只是数据搬运
    ...boxValueChannels(violins, {scale: yScale}),
    points: {field: 'points'},
    maxDensity: {field: 'maxDensity'},
  },
  coord: cartesian(PLOT),
  // 轮廓与内箱是两个子层：同一批行、各自的节点，叠起来才是完整的小提琴
  children: [
    {type: 'violin', id: 'shape'},
    {type: 'box', id: 'inner'},
  ],
  // 内箱换成细线：默认那个箱宽 0.6 会把轮廓整个盖住
  marks: [createBoxMark({width: 0.12, fill: 'none', stroke: '#334155', strokeWidth: 1, outlierRadius: 0})],
});
app.use(chart);

function text(content, x, y, size = 11, fill = '#56606d', anchor = 'middle') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// y 轴网格与刻度：位置从同一个 yScale 来，所以和轮廓、内箱对齐
for (let value = yDomain[0]; value <= yDomain[1]; value += 10) {
  const y = PLOT.y + yScale.map(value);
  if (y < PLOT.y - 0.5 || y > PLOT.y + PLOT.height + 0.5) continue;
  const grid = Node.create('rect', {fill: '#eef1f6'});
  grid.shape.from(PLOT.x, y, PLOT.width, 1);
  app.scene.add(grid);
  text(String(value), PLOT.x - 16, y, 10, '#98a2b3');
}

// x 轴类别标签：中心由同一个 band 标度给出
const xScale = chart.scalesOf('shape').x;
for (const violin of violins) text(String(violin.x), PLOT.x + xScale.map(violin.x), PLOT.y + PLOT.height + 18);

text('同一个 y 轴、同一把宽度尺子：宽窄只反映密度（峰越高＝越集中），不是样本量', PLOT.x, PLOT.y + PLOT.height + 34, 10, '#98a2b3', 'start');

app.render();

return app;
