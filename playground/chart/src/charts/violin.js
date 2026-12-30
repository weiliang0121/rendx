// 小提琴图：密度是统计量，几何只负责把 (value, density) 摊成一条闭合轮廓
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, boxValueChannels, cartesian, chartPlugin, createBoxMark, createViolinMark, domainKeys, groupViolin, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：三个物种的鳍长（mm），来源见 shared/src/data/penguins.js
import penguins from './data/penguins.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 340;
// 左边 44 给 y 轴（三位数标签 + 间距），下边 30 给 x 轴
const PLOT = { x: 44, y: 26, width: WIDTH - 76, height: HEIGHT - 84 };

// ── 数据：三个物种的鳍长 ──
// 缺测量的行先滤掉：密度的分母是样本量，混进 null 会得到一个不属于任何一只企鹅的峰
const rows = penguins.filter((row) => row.flipper !== null).map((row) => ({ species: row.species, flipper: row.flipper }));

// ── 统计：一组观测 → 密度轮廓 + 五数概括（同一份数据，喂给两个 mark）──
const { violins, extent } = groupViolin(rows, { x: 'species', y: 'flipper', steps: 40 });

// 值域要盖住网格的两端：密度在数据端点之外还有尾巴，轴只覆盖到观测极值会把轮廓切掉
const yDomain = [Math.floor((extent[0] - 2) / 10) * 10, Math.ceil((extent[1] + 2) / 10) * 10];
const yScale = linearScale({ domain: yDomain, range: [PLOT.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: violins,
  key: (row) => row.x,
  channels: {
    // paddingInner 小一点：轮廓的最大宽度来自 bandwidth()，间隙太大就只剩一根细针
    x: { field: 'x', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.2 }) },
    // 五数 + 值轴共用同一个标度实例；points / maxDensity 没有标度，只是数据搬运
    ...boxValueChannels(violins, { scale: yScale }),
    points: { field: 'points' },
    maxDensity: { field: 'maxDensity' },
  },
  coord: cartesian(PLOT),
  // 轮廓与内箱是两个子层：同一批行、各自的节点，叠起来才是完整的小提琴
  children: [
    { type: 'violin', id: 'shape' },
    { type: 'box', id: 'inner' },
  ],
  // 内箱换成细线：默认那个箱宽 0.6 会把轮廓整个盖住
  marks: [createViolinMark({ fill: C.series[3], stroke: C.series[3], strokeWidth: 1 }), createBoxMark({ width: 0.12, fill: 'none', stroke: C.ink, strokeWidth: 1, outlierRadius: 0 })],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted, anchor = 'middle') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// y 轴网格与刻度：位置从同一个 yScale 来，所以和轮廓、内箱对齐
for (let value = yDomain[0]; value <= yDomain[1]; value += 10) {
  const y = PLOT.y + yScale.map(value);
  if (y < PLOT.y - 0.5 || y > PLOT.y + PLOT.height + 0.5) continue;
  const grid = Node.create('rect', { fill: C.hilite });
  grid.shape.from(PLOT.x, y, PLOT.width, 1);
  app.scene.add(grid);
  text(String(value), PLOT.x - 16, y, 10, C.faint);
}

// x 轴类别标签：中心由同一个 band 标度给出
const xScale = chart.scalesOf('shape').x;
for (const violin of violins) text(String(violin.x), PLOT.x + xScale.map(violin.x), PLOT.y + PLOT.height + 18);

text('同一把宽度尺子：宽窄只反映密度（峰越高＝越集中），不是样本量', PLOT.x, PLOT.y + PLOT.height + 34, 10, C.faint, 'start');

app.render();

return app;
