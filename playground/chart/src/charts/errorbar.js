// 误差棒：区间由统计口径决定，几何只画「中心 + 上下界」
import {App, Node} from 'rendx-engine';
import {bandScale, cartesian, chartPlugin, domainKeys, groupError, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 348;
// 左边 48 给 y 轴（三位数标签 + 间距），下边 30 给 x 轴
const PLOT = {x: 48, y: 26, width: WIDTH - 80, height: HEIGHT - 84};

// ── 确定性伪随机：同一份代码每次跑出的图一模一样（不用 Math.random）──
function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    // 32 位 LCG：Math.imul 做精确的 32 位乘法，结果不会因双精度丢低位
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function normal(rand) {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// ── 数据：σ 固定 12，样本量从 4 涨到 49 ──
// 每组的「离散度」其实一样，只有样本量在变：区间宽度跟着 √n 收缩，
// 这件事在小提琴图里看不出来（形状一样宽），在误差棒上一眼可见
const PLAN = [
  {month: '1月', n: 4, mean: 55},
  {month: '2月', n: 9, mean: 57},
  {month: '3月', n: 16, mean: 59},
  {month: '4月', n: 25, mean: 61},
  {month: '5月', n: 36, mean: 63},
  {month: '6月', n: 49, mean: 65},
];

const rows = PLAN.flatMap(({month, n, mean}, index) => {
  const rand = makeRandom(97 + index * 31);
  return Array.from({length: n}, () => ({month, score: mean + 12 * normal(rand)}));
});

// ── 统计：每组 → 均值 + 95% 置信区间（1.96 · se）──
const bars = groupError(rows, {x: 'month', y: 'score', type: 'ci'});

// 值域盖住所有区间端点，向外取整到 5 的倍数：压在边界上的端帽会被裁掉
const low = Math.min(...bars.map(bar => bar.lo));
const high = Math.max(...bars.map(bar => bar.hi));
const yDomain = [Math.floor(low / 5) * 5, Math.ceil(high / 5) * 5];
const yScale = linearScale({domain: yDomain, range: [PLOT.height, 0]});

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: bars,
  key: row => row.x,
  channels: {
    x: {field: 'x', scale: domain => bandScale({domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.5})},
    // 值轴：中心点与区间端点共用这个实例，否则两者各按各的域量
    y: {field: 'center', scale: yScale},
    lo: {field: 'lo'},
    hi: {field: 'hi'},
  },
  coord: cartesian(PLOT),
  // 两根子层：区间是描边，均值是点——一条 path 只有一个 fill，混在一起会把线段填成多边形
  children: [
    {type: 'errorbar', id: 'bar'},
    {type: 'point', id: 'mean'},
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = '#56606d', anchor = 'middle') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// y 轴网格与刻度
for (let value = yDomain[0]; value <= yDomain[1]; value += 5) {
  const y = PLOT.y + yScale.map(value);
  if (y < PLOT.y - 0.5 || y > PLOT.y + PLOT.height + 0.5) continue;
  const grid = Node.create('rect', {fill: '#eef1f6'});
  grid.shape.from(PLOT.x, y, PLOT.width, 1);
  app.scene.add(grid);
  text(String(value), PLOT.x - 16, y, 10, '#98a2b3');
}

// x 轴标签带上样本量：区间宽度的一半信息在 n 里，不写出来只能看到“有的宽有的窄”
const xScale = chart.scalesOf('bar').x;
for (const bar of bars) {
  const plan = PLAN.find(item => item.month === bar.x);
  text(String(bar.x), PLOT.x + xScale.map(bar.x), PLOT.y + PLOT.height + 16);
  text(`n=${plan ? plan.n : bar.count}`, PLOT.x + xScale.map(bar.x), PLOT.y + PLOT.height + 30, 9, '#98a2b3');
}

text('σ 都是 12，只有样本量在变：95% 区间宽度按 1/√n 收缩', PLOT.x, PLOT.y + PLOT.height + 50, 10, '#98a2b3', 'start');

app.render();

return app;
