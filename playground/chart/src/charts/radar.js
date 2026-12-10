// 雷达图：极坐标里的一圈闭合折线
// 角度轴是类别轴（五个维度各占一段），半径轴是 0–100 的值——和柱状图同一套通道，只是坐标换了
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, chartPlugin, createLineMark, createPointMark, linearScale, polar } from '@weiliang0121/rendx-chart-plugin';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 560;
const HEIGHT = 340;
const TAU = Math.PI * 2;

// 圆的外接方框：外半径取短边的一半。
// 示例页的预览区高约 286px（下面接着 console 面板），所以圆的上下留白都要算进去
const SIZE = 220;
const PLOT = { x: (WIDTH - SIZE) / 2, y: 42, width: SIZE, height: SIZE };
const R = SIZE / 2;
const START = Math.PI / 2; // 第一根轴朝正上（polar 里角度 0 指正右、π/2 指正上）

// ── 数据：五个维度，0–100 ──
const CATS = ['性能', '稳定', '生态', '文档', '上手'];
const VALUES = [82, 68, 74, 58, 90];
const rows = CATS.map((dim, i) => ({ dim, v: VALUES[i] }));

// ── 画布 ──
const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const coord = polar({ plot: PLOT, startAngle: START, endAngle: START + TAU });

// band 的「中心」在半格之后：整体回退半格，第一个维度才落在正上方
const STEP = TAU / CATS.length;

const chart = chartPlugin({
  data: rows,
  key: (row) => row.dim,
  channels: {
    // 角度轴：类别轴铺满一圈。顶点落在每一格的中心
    x: { field: 'dim', scale: (domain) => bandScale({ domain: CATS, range: [START - STEP / 2, START - STEP / 2 + TAU] }) },
    // 半径轴：0–100 映射到 0–R 像素
    y: { field: 'v', scale: linearScale({ domain: [0, 100], range: [0, R] }) },
  },
  coord,
  children: [{ type: 'line' }, { type: 'point', clip: false }],
  marks: [
    // 闭合折线：最后一个点连回第一个点，画出来的才是一个多边形
    createLineMark({ closed: true, stroke: C.series[0], strokeWidth: 2, fill: 'rgba(91, 143, 249, 0.16)' }),
    createPointMark({ r: 3.5, fill: C.series[0], stroke: C.paper, strokeWidth: 2 }),
  ],
  // 半径超出 100 的墨迹没有：裁到 plot 里。点有半径，所以它自己关掉裁剪
  tooltip: {
    width: 132,
    lineHeight: 18,
    hit: { axis: 'x' },
    format: (hit) => [`${hit.datum.dim}`, `得分 ${hit.datum.v}`],
  },
});
app.use(chart);

// ── 下面都是示例自己的装饰：极坐标的网格与轴还没做，这几圈线是自己画的 ──
const [cx, cy] = coord.map(0, 0);

for (const radius of [R / 3, (R * 2) / 3, R]) {
  const ring = Node.create('circle', { fill: 'none', stroke: C.grid, strokeWidth: 1 });
  ring.shape.from(cx, cy, radius);
  app.scene.add(ring);
}

function text(content, x, y, size = 11, fill = C.muted, anchor = 'middle') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

for (const cat of CATS) {
  // 角度取自图表自己的标度：轴、顶点、标签用的是同一个数
  const angle = chart.scales.x.map(cat);
  const [vx, vy] = coord.map(angle, R);
  const spoke = Node.create('line', { stroke: C.grid, strokeWidth: 1 });
  spoke.shape.from(cx, cy, vx, vy);
  app.scene.add(spoke);

  const [lx, ly] = coord.map(angle, R + 16);
  const cos = Math.cos(angle);
  text(cat, lx, ly, 11, C.muted, cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle');
}

// 刻度：只有三圈参考环，不写数值——极坐标的 guide 还没做，
// 数值读写在悬停提示里（指针停在那一段角度就报那一维的得分）
app.render();

// 返回 app：重跑前 playground 会先调 dispose()
return app;
