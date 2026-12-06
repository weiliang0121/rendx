// 数据集长度变化：同一份数据、同一组过渡参数，三块面板只差 reflow / exitOnReflow
//   A 冻结：域一变几何当场重排，离场的柱子留在旧位置淡出
//   B 跟随：几何从旧标度插到新标度，离场的仍在旧位置淡出
//   C 摘除：几何照样当场重排，但离场的柱子直接摘掉，不留幽灵柱
// 长度一变，band 的带宽和 y 的上界都会变——这正是「重排」与「值变化」叠在一起的地方
import {App, Node} from 'rendx-engine';
import {bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale} from 'rendx-chart-plugin';

const PANEL = {width: 190, height: 300};
const PLOT = {x: 16, y: 42, width: 158, height: 206};

const FEW = [42, 68, 35, 88];
const MANY = [42, 68, 35, 88, 54, 72, 61, 120];
// 类别用字母：全数字字符串会被判成连续通道（域里没有 key），这里要的是类别轴
const rowsOf = values => values.map((v, i) => ({id: String.fromCharCode(65 + i), v}));

const MODES = [
  {title: 'A 冻结', caption: '重排瞬移 · 淡出', reflow: 'freeze', exitOnReflow: 'fade'},
  {title: 'B 跟随', caption: '重排补间 · 淡出', reflow: 'follow', exitOnReflow: 'fade'},
  {title: 'C 摘除', caption: '重排瞬移 · 摘除', reflow: 'freeze', exitOnReflow: 'remove'},
];

// 三块面板各是一个 App：节点、层、帧循环都独立，互不干扰
const wrap = document.createElement('div');
wrap.style.cssText = 'display:flex;gap:8px;justify-content:center;padding:4px 0';
container.appendChild(wrap);

const views = MODES.map(mode => {
  const app = new App({width: PANEL.width, height: PANEL.height});
  app.mount(wrap);

  // 文字按锚点居中：位置是给的，不量宽度
  const text = (content, x, y, size, fill) => {
    const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: 'middle', dominantBaseline: 'middle'});
    node.shape.from(content, x, y);
    app.scene.add(node);
    return node;
  };

  text(mode.title, PANEL.width / 2, 16, 12, '#1f2937');
  text(mode.caption, PANEL.width / 2, PANEL.height - 14, 10, '#8a94a6');

  const frame = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
  frame.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
  app.scene.add(frame);

  const count = text(`n = ${FEW.length}`, PLOT.x + PLOT.width / 2, PLOT.y - 14, 10, '#98a2b3');

  const chart = chartPlugin({
    data: rowsOf(FEW),
    key: row => row.id,
    channels: {
      // 两个标度都是工厂（域跟着数据走）：这条演示要看的正是「长度变 → 带宽与 y 上界一起变」
      x: {field: 'id', scale: domain => bandScale({domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.24})},
      y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [PLOT.height, 0]})},
    },
    coord: cartesian(PLOT),
    transition: {
      enter: {duration: 300, easing: 'outCubic'},
      exit: {duration: 300, easing: 'inCubic'},
      update: {duration: 600, easing: 'inOutCubic'},
      reflow: mode.reflow,
      exitOnReflow: mode.exitOnReflow,
    },
  });
  app.use(chart);
  app.render();

  return {app, chart, count};
});

// 4 ⇄ 8，每 900ms 换一次，跑完停在 8 根
const SCENES = [MANY, FEW, MANY, FEW, MANY];
let last = -1;
let elapsed = 0;
let next = 0;

views[0].app.onFrame(time => {
  if (last < 0) last = time;
  elapsed += time - last;
  last = time;
  if (elapsed < 900) return true;
  elapsed = 0;
  if (next >= SCENES.length) return false;
  const values = SCENES[next];
  next += 1;
  for (const view of views) {
    view.count.shape.from(`n = ${values.length}`, PLOT.x + PLOT.width / 2, PLOT.y - 14);
    view.count.setDirty(true);
    view.chart.setData(rowsOf(values)).render();
  }
  return true;
});
