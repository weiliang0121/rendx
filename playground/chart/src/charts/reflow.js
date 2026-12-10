// 数据集长度变化：4 根 ⇄ 8 根来回。两个标度都是工厂（域跟着数据走），
// 所以每次换长度，band 带宽与 y 上界都会一起变——重排与值变化叠在同一帧里。
// transition.reflow 不写就是默认的 follow：柱子一边变宽变窄一边滑到新槽位，
// 轴、网格、刻度标签用同一份混合标度跟着走（guides 不是另一套动画）
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

// 560 是「页面上放得下」的给定宽度：用例页的预览栏在 1280 视口里约 580 宽，
// 画布比它宽的话右侧（正是新柱进场的地方）会被裁掉，看不到完整效果
const WIDTH = 560;
const HEIGHT = 320;
// 左边留 44 给 y 轴（刻度线 + 间距 + 三位数标签），下边留 26 给 x 轴
const PLOT = { x: 44, y: 20, width: WIDTH - 76, height: HEIGHT - 96 };

const FEW = [42, 68, 35, 88];
const MANY = [42, 68, 35, 88, 54, 72, 61, 120];
// 类别用字母：全数字字符串会被判成连续通道（域里没有 key），这里要的是类别轴
const rowsOf = (values) => values.map((v, i) => ({ id: String.fromCharCode(65 + i), v }));

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rowsOf(FEW),
  key: (row) => row.id,
  channels: {
    x: { field: 'id', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.24 }) },
    y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [PLOT.height, 0] }) },
  },
  coord: cartesian(PLOT),
  // 轴与网格读的是同一套标度：柱子滑动时它们必须一起走，否则刻度与柱高对不上
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 40, tick: { count: 4 }, title: { text: '件' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
  ],
  // 三个时长各管一类变化：节点进出、值补间、标度重排；reflow 缺省就是 follow
  transition: {
    enter: { duration: 300, easing: 'outCubic', from: 0 },
    exit: { duration: 300, easing: 'inCubic', to: 0 },
    update: { duration: 600, easing: 'inOutCubic' },
    stagger: 30,
  },
});
app.use(chart);

// 说明按锚点居中：位置是给的，不量宽度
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

// 每一幕只换数据：几何、轴、网格全是算出来的，过渡不碰它们
const SCENES = [
  { note: '4 → 8 根：新柱淡入，其余柱子一边变窄一边滑到新槽位', values: MANY },
  { note: '8 → 4 根：离场柱淡完才摘，留下的柱子滑开、变宽', values: FEW },
  { note: '再长回 8 根：起步帧是上一帧画面，收尾正好落在新布局上', values: MANY },
];

say('4 根：随后长到 8 根');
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
  // 跑完就停：返回 false 之后这条 rAF 链不再为演示空转
  if (scene >= SCENES.length) return false;
  const next = SCENES[scene];
  scene += 1;
  say(next.note);
  chart.setData(rowsOf(next.values)).render();
  return true;
});

return app;
