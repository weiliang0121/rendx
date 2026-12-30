// 按地区分面，每个面板独立绘制柱子和网格，坐标轴只显示在外侧。
// 地区数从六个减至三个再恢复，面板的高度和标度同步过渡。
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

// 560 是「页面上放得下」的给定宽度：用例页的预览栏在 1280 视口里约 580 宽
const WIDTH = 560;
const HEIGHT = 360;
// 左边 40 给第一列的 y 轴，下边 30 给最后一行的 x 轴，顶部 22 给面板标题带
const PLOT = { x: 40, y: 26, width: WIDTH - 56, height: HEIGHT - 92 };

const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
// 六个地区 × 四个季度：值都在 0–100 之间，共享标度才可比
const REGIONS = [
  { q: '华东', v: [88, 72, 95, 64] },
  { q: '华南', v: [62, 81, 70, 88] },
  { q: '华北', v: [45, 58, 52, 70] },
  { q: '西南', v: [30, 44, 38, 52] },
  { q: '东北', v: [22, 35, 28, 41] },
  { q: '西北', v: [12, 20, 18, 26] },
];

const rowsOf = (regions) => regions.flatMap((region) => QUARTERS.map((m, i) => ({ q: region.q, m, v: region.v[i] })));

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

// 背景画满整块 plot：格子之间的间隙因此是「露出来的背景」，不是白色缝隙
const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rowsOf(REGIONS),
  // 用地区和季度共同标识每一行。
  key: (row) => `${row.q}/${row.m}`,
  channels: {
    // 位置标度的工厂第二个参数是**这一格的 plot**：格宽不同，range 也就不同
    x: { field: 'm', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.24 }) },
    y: { field: 'v', baseline: 0, scale: (domain, plot) => linearScale({ domain: [0, domainRange(domain)[1]], range: [plot.height, 0] }) },
  },
  coord: cartesian(PLOT),
  facet: {
    field: 'q',
    // 每行显示三个面板，水平和竖直方向分别指定间距。
    columns: 3,
    gap: { x: 14, y: 18 },
    titleHeight: 16,
    // 各面板共享数据域，便于比较各地区的柱高。
    scales: 'shared',
    // 第一列显示纵轴，最后一行显示横轴，每个面板都保留网格。
    guides: 'edge',
  },
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { interval: 25 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 34, tick: { interval: 25 } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 22 },
  ],
  transition: {
    enter: { duration: 320, easing: 'outCubic' },
    exit: { duration: 240, easing: 'inCubic' },
    update: { duration: 620, easing: 'inOutCubic' },
    stagger: 20,
  },
});
app.use(chart);

const caption = Node.create('text', {
  fill: C.series[0],
  fontSize: 11,
  fontFamily: 'system-ui, sans-serif',
  textAnchor: 'middle',
  dominantBaseline: 'middle',
});
const say = (text) => {
  caption.shape.from(text, WIDTH / 2, HEIGHT - 14);
};
app.scene.add(caption);

// 切换数据时重新计算面板数量、尺寸、标度和坐标轴。
const SCENES = [
  { note: '六个地区分两行显示，每个面板绘制四个季度的柱子。', regions: REGIONS },
  { note: '三个地区排成一行，面板逐渐增高。', regions: REGIONS.slice(0, 3) },
  { note: '恢复六个地区，面板高度随行数调整。', regions: REGIONS },
];

say('六个地区排成两行三列。');
app.render();

const INTERVAL = 1600;
let last = -1;
let elapsed = 0;
let scene = 0;

app.onFrame((time) => {
  if (last < 0) last = time;
  elapsed += time - last;
  last = time;
  if (elapsed < INTERVAL) return true;

  elapsed = 0;
  // 跑完就停：返回 false 之后这条 rAF 链不再为演示空转
  if (scene >= SCENES.length) return false;
  const next = SCENES[scene];
  scene += 1;
  say(next.note);
  chart.setData(rowsOf(next.regions)).render();
  return true;
});

return app;
