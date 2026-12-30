// 移动横轴的显示范围，为同一条折线选取窗口内的记录和相邻采样点。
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
const SPAN = 240; // 横轴跨度为 240，计入两端共有 241 个采样点。
// 数据充足时每侧额外保留四行，让折线延伸到窗口边界。
// 绘图区外的线段由默认裁剪隐藏。
const EXTRA = { overscan: 2, pad: 2 };

// 4000 行数据按 t 递增排列，整个系列共用一个折线路径节点。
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
    // 横轴标度的定义域指定当前窗口。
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
  caption.shape.from(`窗口 [${start}, ${start + SPAN}] · 候选 ${built} 行 / 共 ${TOTAL} 行`, PLOT.x, HEIGHT - 12);
};
say(0);

app.render();

// 每隔至少 60 毫秒将横轴范围向后移动 40 个单位。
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
  // 下一步超出数据范围时停止平移。
  if (start + SPAN >= TOTAL) return false;
  chart.setScales({ x: windowScale(start) }).render();
  say(start);
  return true;
});

// 返回 app：重跑前 playground 会先调它的 dispose()
return app;
