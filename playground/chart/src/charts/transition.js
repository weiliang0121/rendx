// 过渡：进出淡入淡出，数据变化按值补间。几何始终由数据 + 标度算出，过渡不碰它
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 340;

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const BASE = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
// 另一组高度：柱子从旧值走到新值，中间画出来的是真实的中间值
const NEXT = [88, 35, 72, 42, 95, 48, 77, 54, 68, 83, 61, 66];

const rowsOf = (values) => MONTHS.map((m, i) => ({ m, v: values[i] }));
const ALL = rowsOf(BASE);
const SHIFTED = rowsOf(NEXT);

const plot = { x: 44, y: 24, width: WIDTH - 76, height: HEIGHT - 96 };

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: ALL,
  key: (row) => row.m,
  channels: {
    // 两个标度都给实例：x 固定 12 个槽位、y 固定 0–100。
    // 域若跟着数据走，数据一变其余柱子会一起变宽变矮，和「值在变」混在一起看不出来
    x: { field: 'm', scale: bandScale({ domain: MONTHS, range: [0, plot.width], paddingInner: 0.25 }) },
    y: { field: 'v', baseline: 0, scale: linearScale({ domain: [0, 100], range: [plot.height, 0] }) },
  },
  coord: cartesian(plot),
  // 三种过渡各管各的：进出只改不透明度，值变化只改喂给 mark 的数据
  transition: {
    enter: { duration: 420, easing: 'outCubic', from: 0 },
    exit: { duration: 260, easing: 'inCubic', to: 0 },
    update: { duration: 600, easing: 'inOutCubic' },
    stagger: 45,
  },
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 40, tick: { count: 4 }, title: { text: '万元' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
  ],
});
app.use(chart);

// 一句说明：文字按锚点摆放，不量宽度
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

// 每一幕：换数据 + 换说明。几何怎么变全由数据与标度决定
// 开场那 12 根本身就是一次进场（420ms、逐根错开 45ms），所以第一幕直接换值
const SCENES = [
  { note: '值变了：12 根从旧高度走到新高度（600ms 补间）', data: SHIFTED },
  { note: '8 根退场：淡完才摘，剩下 4 根不动', data: SHIFTED.slice(0, 4) },
  { note: '8 根一批重新进场', data: SHIFTED },
  { note: '再变一次值：回到原来那组高度', data: ALL },
];

say('12 根进场，随后换一组值');
app.render();

// 循环用帧时间计时：过渡本来就走 App.onFrame，这里不需要另开定时器
const INTERVAL = 1100;
let last = -1;
let elapsed = 0;
let scene = 0;

app.onFrame((time) => {
  if (last < 0) last = time;
  elapsed += time - last;
  last = time;
  if (elapsed < INTERVAL) return true;

  elapsed = 0;
  if (scene >= SCENES.length) return false;
  // 跑完就停：返回 false 之后这条 rAF 链不再为演示空转
  const next = SCENES[scene];
  scene += 1;
  say(next.note);
  chart.setData(next.data).render();
  return true;
});

return app;
