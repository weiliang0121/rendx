// 折线的数据过渡：同一个 key 的点从旧值走到新值，中间帧画的是「真实中间值连成的线」，
// 不是两条路径的加权平均——插的是值，几何仍由标度现算。
// 每一幕只换数据：点位会滑动、月份轴会重排（reflow 缺省 follow），都不用自己写动画
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, createLineMark, createPointMark, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

// 560 是「页面上放得下」的给定宽度：用例页的预览栏在 1280 视口里约 580 宽，
// 画布比它宽的话右侧会被裁掉，而新点正好从右边进来
const WIDTH = 560;
const HEIGHT = 320;
// 左边留 44 给 y 轴（刻度线 + 间距 + 三位数标签），下边留 26 给 x 轴
const PLOT = { x: 44, y: 20, width: WIDTH - 76, height: HEIGHT - 96 };

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月'];

const rowsOf = (values) => values.map((v, i) => ({ m: MONTHS[i], v }));

// 四幕：换一组值 → 再多一个月 → 少两个月 → 值换回来。
// 值变化走 update 补间；加的点没有「上一次的值」，直接落在目标值上；走了的点当场离场
const SCENES = [
  { note: '换一组值：每个点从旧高度走到新高度，中间帧是真实中间值连成的线', values: [42, 68, 35, 88, 54, 72, 61, 95] },
  { note: '再多一个月：新点直接落在目标值上（它没有过去），其余点同时滑动', values: [42, 68, 35, 88, 54, 72, 61, 95, 78] },
  { note: '少两个月：走掉的点当场离开路径——行集合不插中间态', values: [60, 45, 80, 52, 90, 66] },
  { note: '值换回来：长度没变，六个点全部走补间', values: [30, 85, 50, 70, 40, 92] },
];

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const ACCENT = C.series[1];

const chart = chartPlugin({
  data: rowsOf(SCENES[0].values),
  key: (row) => row.m,
  channels: {
    // 域跟着数据走：长度一变，band 带宽与 y 上界都会跟着变（这就是重排）
    x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
    y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [PLOT.height, 0] }) },
  },
  coord: cartesian(PLOT),
  guides: [
    { type: 'grid', ...C.guide.grid, axis: 'y', tick: { count: 4 } },
    { type: 'axis', ...C.guide.axis, axis: 'y', size: 40, tick: { count: 4 }, title: { text: '单量' } },
    { type: 'axis', ...C.guide.axis, axis: 'x', size: 26 },
  ],
  // 线是系列 mark（整条一个节点），点是逐行 mark（一个点一个节点）：
  // 两种 mark 吃的是同一条 update 过渡，点跟着线一起动就是这么来的
  marks: [
    { ...createLineMark({ stroke: ACCENT, strokeWidth: 2.5 }), type: 'trend' },
    { ...createPointMark({ r: 3, fill: ACCENT }), type: 'dot' },
  ],
  children: [
    { type: 'trend', id: 'line' },
    { type: 'dot', id: 'dot' },
  ],
  // 三个时长各管一类变化：节点进出、值补间、标度重排
  transition: {
    enter: { duration: 300, easing: 'outCubic', from: 0 },
    update: { duration: 620, easing: 'inOutCubic' },
    stagger: 20,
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
say(SCENES[0].note);
app.scene.add(caption);

// 循环用帧时间计时：过渡本来就走 App.onFrame，这里不需要另开定时器
const INTERVAL = 1500;
let last = -1;
let elapsed = 0;
// 从第 1 幕开始：初始数据就是第 0 幕，第一次切换若再画一遍等于空转
let scene = 1;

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
