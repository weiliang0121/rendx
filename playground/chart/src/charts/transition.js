// 过渡：进场逐根淡入、退场淡出。只改 opacity，几何仍然只由数据与标度决定
import {App, Node} from 'rendx-engine';
import {bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 340;

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月'];
const VALUES = [42, 68, 35, 88, 54, 72];

const ALL = MONTHS.map((m, i) => ({m, v: VALUES[i]}));
// 开局只画 5 根：第 6 根留给下面的循环加回来 / 拿走，正好演示 enter 与 exit
const SHOWN = 5;

const plot = {x: 44, y: 24, width: WIDTH - 76, height: HEIGHT - 96};

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: ALL.slice(0, SHOWN),
  key: row => row.m,
  channels: {
    x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25})},
    y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})},
  },
  coord: cartesian(plot),
  // 时长、缓动、起始 / 结束不透明度都是给定的；stagger 让同一批按顺序错开
  transition: {
    enter: {duration: 420, easing: 'outCubic', from: 0},
    exit: {duration: 240, easing: 'inCubic', to: 0},
    stagger: 55,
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
caption.shape.from('每 900ms 加回 / 拿走最后一根：进场 420ms、退场 240ms、stagger 55ms', WIDTH / 2, HEIGHT - 14);
app.scene.add(caption);

app.render();

// 循环用帧时间计时：过渡本来就走 App.onFrame，这里不需要另开定时器
const INTERVAL = 900;
const ROUNDS = 4;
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
  chart.setData(round % 2 === 1 ? ALL : ALL.slice(0, SHOWN)).render();
  return true;
});

return app;
