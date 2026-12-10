// 窗口：只给窗口内的行建节点——缩放换的是 x 标度的 domain，场景矩阵始终不动
import { App, Node } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createLineMark, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

// 560 是「页面上放得下」的给定宽度：预览栏在 1280 视口里约 580 宽
const WIDTH = 560;
const HEIGHT = 300;
// 左边留 46 给 y 轴，下边留 26 给 x 轴，底下留 20 写计数
const PLOT = { x: 46, y: 22, width: WIDTH - 78, height: HEIGHT - 88 };

const TOTAL = 4000;
const SPAN = 240; // 一屏 240 行
// 两侧各多带 2 + 2 行：折线跨过窗口边界时两端都要有邻点，否则边缘会断在最外面那个点上。
// 多带的这些会画到 plot 之外——靠默认的 plot 裁剪切掉，所以「多取」不会露出画布外
const EXTRA = { overscan: 2, pad: 2 };

// 4000 行里只有窗口内那 240 多行会建节点：数据量涨十倍，节点数不变
const rows = Array.from({ length: TOTAL }, (_, t) => ({ t, v: Math.round(50 + 28 * Math.sin(t / 55) + 12 * Math.sin(t / 6)) }));
const windowScale = (start) => linearScale({ domain: [start, start + SPAN], range: [0, PLOT.width] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: (row) => row.t,
  channels: {
    // 传实例：x 的域就是「这一屏显示哪一段」，缩放改的就是它
    x: { field: 't', scale: windowScale(0) },
    y: { field: 'v', scale: () => linearScale({ domain: [0, 100], range: [PLOT.height, 0] }) },
  },
  coord: cartesian(PLOT),
  window: EXTRA,
  markType: 'line',
  marks: [createLineMark({ stroke: C.series[0], strokeWidth: 1.6 })],
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 44, tick: { count: 4 }, title: { text: '指标' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26, tick: { count: 4 } },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted, anchor = 'start') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
  // 计数的那一行要逐帧改文字，所以要拿到节点
  return node;
}

const caption = text('', PLOT.x, HEIGHT - 12, 10, C.faint);
const say = (start) => {
  const range = chart.windowRange;
  const built = range ? range.end - range.start : 0;
  caption.shape.from(`窗口 [${start}, ${start + SPAN}) · 建了 ${built} 行节点 / 共 ${TOTAL} 行`, PLOT.x, HEIGHT - 12);
};
say(0);

app.render();

// 平移：每帧把 domain 往后挪 40 行。换标度就是换 domain，几何是标度现算的
const INTERVAL = 60;
let start = 0;
let last = -1;
let elapsed = 0;

app.onFrame((time) => {
  if (last < 0) last = time;
  elapsed += time - last;
  last = time;
  if (elapsed < INTERVAL) return true;

  elapsed = 0;
  start += 40;
  // 走到头就停：演示不空转，最后一帧停在数据末端
  if (start + SPAN >= TOTAL) return false;
  chart.setScales({ x: windowScale(start) }).render();
  say(start);
  return true;
});

// 返回 app：重跑前 playground 会先调它的 dispose()
return app;
