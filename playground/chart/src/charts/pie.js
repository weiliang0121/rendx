// 饼图 / 环形图：极坐标 + 扇形 mark
// 角度来自 x 通道的 [x0, x]（累计起点 → 累计终点），半径取 y 标度 range 的两端
import {App, Node} from '@weiliang0121/rendx-engine';
import {chartPlugin, createArcMark, linearScale, polar, polarRadiusRange} from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 560;
const HEIGHT = 340;
const TAU = Math.PI * 2;

// 圆的外接方框：外半径取短边的一半，圆心在它的中心。尺寸全是给定的像素
const SIZE = 220;
const PLOT = {x: 36, y: 58, width: SIZE, height: SIZE};
const INNER = 52; // 环孔半径
const START = Math.PI / 2; // 从 12 点钟开始（polar 里角度 0 指正右、π/2 指正上）

// ── 数据：五个地区的销售额 ──
const ITEMS = [
  {name: '华东', value: 38},
  {name: '华北', value: 27},
  {name: '华南', value: 21},
  {name: '西南', value: 14},
  {name: '其他', value: 8},
];
const COLORS = [C.series[0], C.series[1], C.series[2], C.series[3], C.series[4]];
const TOTAL = ITEMS.reduce((sum, item) => sum + item.value, 0);

// 累计和是数据的事：框架不替谁求和，它只认行上的 start / end
let acc = 0;
const rows = ITEMS.map(item => {
  const start = acc / TOTAL;
  acc += item.value;
  return {...item, share: item.value / TOTAL, start, end: acc / TOTAL};
});

// ── 画布 ──
const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

// 极坐标：圆心取方框中心，角度 0 指正右、增大是逆时针
const coord = polar({plot: PLOT, startAngle: START, endAngle: START - TAU});

const chart = chartPlugin({
  data: rows,
  key: row => row.name,
  channels: {
    // 累计起点单独一个通道：`baselineOf` 读的就是行上的 x0
    x0: {field: 'start'},
    // range 反着给：12 点钟起、顺时针排，读起来和钟表一致
    x: {field: 'end', scale: linearScale({domain: [0, 1], range: [START, START - TAU]})},
    // 半径是给定的像素区间（polarRadiusRange 的返回值），与数据无关
    y: {field: () => 1, scale: linearScale({domain: [0, 1], range: polarRadiusRange({plot: PLOT, innerRadius: INNER})})},
  },
  coord,
  children: [{type: 'arc'}],
  // cornerRadius 是给定的像素半径：窄片放不下时按几何上限收缩，不会画到邻片上去
  marks: [createArcMark({palette: COLORS, stroke: C.paper, strokeWidth: 1, cornerRadius: 8})],
  // 图例的色块颜色由调用方给：和上面的 palette 是同一份常量，不是框架猜出来的
  guides: [
    {
      type: 'legend',
      ...C.guide.legend,
      x: 300,
      y: 86,
      itemWidth: 208,
      itemHeight: 26,
      swatchWidth: 12,
      swatchHeight: 12,
      title: {text: '地区 · 销售额'},
      items: ITEMS.map((item, index) => ({label: `${item.name} ${Math.round((item.value / TOTAL) * 100)}%`, color: COLORS[index]})),
    },
  ],
  tooltip: {
    width: 150,
    lineHeight: 18,
    hit: {axis: 'x'},
    format: hit => [`${hit.datum.name}`, `销售额 ${hit.datum.value} 万`, `占比 ${(hit.datum.share * 100).toFixed(1)}%`],
  },
});
app.use(chart);

// 文字按锚点居中：位置由标度和同一个 coord 算出，不量文本
function text(content, x, y, size = 11, fill = C.muted, anchor = 'middle') {
  const node = Node.create('text', {fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle'});
  node.shape.from(content, x, y);
  app.scene.add(node);
}

const [cx, cy] = coord.map(0, 0);
text(`${TOTAL} 万`, cx, cy - 6, 15, C.ink);
text('合计', cx, cy + 12, 10, C.faint);

// 每片的外侧标签：角度取这一片的中点，半径比外沿多 14px
const outer = SIZE / 2;
for (const row of rows) {
  const mid = (row.start + row.end) / 2;
  const [lx, ly] = coord.map(chart.scales.x.map(mid), outer + 14);
  text(row.name, lx, ly, 10, C.muted);
}

app.render();

// 返回 app：重跑前 playground 会先调 dispose()
return app;
