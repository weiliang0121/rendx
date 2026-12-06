// 过渡：一批柱子同时进场 / 退场，逐根错开。只改 opacity，几何仍然只由数据与标度决定
import {App, Node} from 'rendx-engine';
import {bandScale, cartesian, chartPlugin, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 340;

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];

const ALL = MONTHS.map((m, i) => ({m, v: VALUES[i]}));
// 开局 4 根，之后每次一次性多出 / 少掉 8 根：一次只动一根，错开的时间差根本看不出来
const FEW = 4;

const plot = {x: 44, y: 24, width: WIDTH - 76, height: HEIGHT - 96};

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: ALL.slice(0, FEW),
  key: row => row.m,
  channels: {
    // 两个标度都给实例：x 固定 12 个槽位、y 固定 0–100。
    // 域若跟着数据走，多出 8 根的那一刻其余 4 根会一起变宽变矮（band 的带宽、y 的上界都变了），
    // 画面里两种变化叠在一起，就分不清哪些是「正在进场」的了
    x: {field: 'm', scale: bandScale({domain: MONTHS, range: [0, plot.width], paddingInner: 0.25})},
    y: {field: 'v', baseline: 0, scale: linearScale({domain: [0, 100], range: [plot.height, 0]})},
  },
  coord: cartesian(plot),
  // 时长、缓动、起止不透明度都是给定的；stagger 让同一批按顺序错开
  transition: {
    enter: {duration: 420, easing: 'outCubic', from: 0},
    exit: {duration: 260, easing: 'inCubic', to: 0},
    stagger: 45,
  },
  guides: [
    {type: 'grid', axis: 'y', tick: {count: 4}},
    {type: 'axis', axis: 'y', size: 40, tick: {count: 4}, title: {text: '万元'}},
    {type: 'axis', axis: 'x', size: 26},
  ],
});
app.use(chart);

// 一句说明：文字按锚点摆放，不量宽度
const caption = Node.create('text', {
  fill: '#6b7684',
  fontSize: 11,
  fontFamily: 'system-ui, sans-serif',
  textAnchor: 'middle',
  dominantBaseline: 'middle',
});
caption.shape.from('每 1.1s 一次：4 根 ↔ 12 根，8 根一批同时进出（进场 420ms、退场 260ms、stagger 45ms）', WIDTH / 2, HEIGHT - 14);
app.scene.add(caption);

app.render();

// 循环用帧时间计时：过渡本来就走 App.onFrame，这里不需要另开定时器
const INTERVAL = 1100;
// 3 轮后停在 12 根：最后一帧是完整的图，不是半张
const ROUNDS = 3;
let last = -1;
let elapsed = 0;
let round = 0;

app.onFrame(time => {
  if (last < 0) last = time;
  elapsed += time - last;
  last = time;
  if (elapsed < INTERVAL) return true;

  elapsed = 0;
  round += 1;
  // 跑完就停：返回 false 之后这条 rAF 链不再为演示空转
  if (round > ROUNDS) return false;
  chart.setData(round % 2 === 1 ? ALL : ALL.slice(0, FEW)).render();
  return true;
});

return app;
