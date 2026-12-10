// 玫瑰图：角度等分、半径由值决定——同一个 arc mark，把 radius 换成 'value' 就是从饼图变成玫瑰图
import { App, Node } from '@weiliang0121/rendx-engine';
import { chartPlugin, createArcMark, linearScale, polar } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 560;
const HEIGHT = 340;
const TAU = Math.PI * 2;

// 圆的外接方框与半径都是给定的像素：圆心在方框中心，OUTER 比半边长少 6 给描边留位
const SIZE = 240;
const PLOT = { x: 34, y: 50, width: SIZE, height: SIZE };
const OUTER = SIZE / 2 - 6;
const START = Math.PI / 2; // 从 12 点钟开始

// 八个品类：角度都一样（每片 45°），差别只在半径
const ITEMS = [
  { name: '电子', value: 92 },
  { name: '汽车', value: 78 },
  { name: '医药', value: 64 },
  { name: '食品', value: 55 },
  { name: '化工', value: 47 },
  { name: '纺织', value: 38 },
  { name: '建材', value: 29 },
  { name: '其他', value: 20 },
];
const COLORS = [C.series[0], C.series[1], C.series[2], C.series[3], C.series[4], C.series[5], C.series[6], C.faint];
const MAX = Math.max(...ITEMS.map((item) => item.value));

// 角度按序等分：x0 是这一片的起点，x 是终点——和饼图同一套口径，只是半径另算
const rows = ITEMS.map((item, index) => ({ ...item, start: index / ITEMS.length, end: (index + 1) / ITEMS.length }));

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const coord = polar({ plot: PLOT, startAngle: START, endAngle: START - TAU });

const chart = chartPlugin({
  data: rows,
  key: (row) => row.name,
  channels: {
    x0: { field: 'start' },
    x: { field: 'end', scale: linearScale({ domain: [0, 1], range: [START, START - TAU] }) },
    // 半径：域是 [0, 最大值]，range 是像素——map 出来的数就是这一片的外半径
    y: { field: 'value', scale: linearScale({ domain: [0, MAX], range: [0, OUTER] }) },
  },
  coord,
  children: [{ type: 'arc' }],
  // radius: 'value' 让外半径来自 y 值；padAngle 是弧度（同一圈上内窄外宽，用像素给会各缺一块）
  marks: [createArcMark({ palette: COLORS, radius: 'value', padAngle: 0.02, stroke: C.paper, strokeWidth: 1 })],
  guides: [
    {
      type: 'legend',
      ...C.guide.legend,
      x: 296,
      y: 78,
      itemWidth: 110,
      itemHeight: 24,
      columns: 2,
      swatchWidth: 12,
      swatchHeight: 12,
      title: { text: '品类 · 订单' },
      items: ITEMS.map((item, index) => ({ label: `${item.name} ${item.value}`, color: COLORS[index] })),
    },
  ],
});
app.use(chart);

// 三圈参考线是示例自己画的：半径标尺不画出来，就只能比“谁更长”，读不出具体倍数
const [cx, cy] = coord.map(0, 0);
for (const ratio of [1 / 3, 2 / 3, 1]) {
  const ring = Node.create('circle', { fill: 'none', stroke: C.grid, strokeWidth: 1 });
  ring.shape.from(cx, cy, OUTER * ratio);
  app.scene.add(ring);
}

function text(content, x, y, size = 11, fill = C.muted, anchor = 'middle') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// 半径刻度标在 12 点钟左侧：位置取自同一个比例，不是估出来的
for (const ratio of [1 / 3, 2 / 3, 1]) {
  text(String(Math.round(MAX * ratio)), cx + 4, cy - OUTER * ratio, 9, C.faint, 'start');
}
text('角度都是 45°，长度才是数值：这张图比较的是半径，不是面积', PLOT.x, HEIGHT - 14, 10, C.faint, 'start');

app.render();

// 返回 app：重跑前 playground 会先调它的 dispose()
return app;
