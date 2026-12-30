// 用误差棒表示光速读数均值的近似 95% 置信区间。
import { App, Node } from '@weiliang0121/rendx-engine';
import { bandScale, cartesian, chartPlugin, domainKeys, groupError, linearScale } from '@weiliang0121/rendx-chart-plugin';
// 真实数据：Morley 1882 年的光速测量（5 次实验 × 20 次），来源见 shared/src/data/morley.js
import morley from './data/morley.js';

// 配色跟随 playground 的明暗主题：值是 shared/src/base.css 里的 --chart-*
const C = chartTheme();

const WIDTH = 640;
const HEIGHT = 348;
// 左边 48 给 y 轴（三位数标签 + 间距），下边 30 给 x 轴
const PLOT = { x: 48, y: 26, width: WIDTH - 80, height: HEIGHT - 84 };

// ── 数据：Morley 1882 年的光速测量 ──
// 每组包含 20 个读数。speed 为光速读数减去 299000 后的值，单位为千米每秒。
const rows = morley.map((row) => ({ experiment: `第 ${row.experiment} 次`, speed: row.speed }));

// 区间上下界取均值加减 1.96 倍标准误。
const bars = groupError(rows, { x: 'experiment', y: 'speed', type: 'ci' });

// 值域盖住所有区间端点，向外取整到 50 的倍数：压在边界上的端帽会被裁掉
const low = Math.min(...bars.map((bar) => bar.lo));
const high = Math.max(...bars.map((bar) => bar.hi));
const yDomain = [Math.floor(low / 50) * 50, Math.ceil(high / 50) * 50];
const yScale = linearScale({ domain: yDomain, range: [PLOT.height, 0] });

const app = new App({ width: WIDTH, height: HEIGHT });
app.mount(container);

const backdrop = Node.create('rect', { fill: C.plot, stroke: C.ring });
backdrop.shape.from(PLOT.x, PLOT.y, PLOT.width, PLOT.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: bars,
  key: (row) => row.x,
  channels: {
    x: { field: 'x', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.5 }) },
    // 值轴：中心点与区间端点共用这个实例，否则两者各按各的域量
    y: { field: 'center', scale: yScale },
    lo: { field: 'lo' },
    hi: { field: 'hi' },
  },
  coord: cartesian(PLOT),
  // 分别绘制均值的置信区间和均值点。
  children: [
    { type: 'errorbar', id: 'bar' },
    { type: 'point', id: 'mean' },
  ],
});
app.use(chart);

function text(content, x, y, size = 11, fill = C.muted, anchor = 'middle') {
  const node = Node.create('text', { fill, fontSize: size, fontFamily: 'system-ui, sans-serif', textAnchor: anchor, dominantBaseline: 'middle' });
  node.shape.from(content, x, y);
  app.scene.add(node);
}

// y 轴网格与刻度
for (let value = yDomain[0]; value <= yDomain[1]; value += 50) {
  const y = PLOT.y + yScale.map(value);
  if (y < PLOT.y - 0.5 || y > PLOT.y + PLOT.height + 0.5) continue;
  const grid = Node.create('rect', { fill: C.hilite });
  grid.shape.from(PLOT.x, y, PLOT.width, 1);
  app.scene.add(grid);
  text(String(value), PLOT.x - 16, y, 10, C.faint);
}

// 标出各组样本量。这里每组都有 20 个读数，区间宽度随组内标准差变化。
const xScale = chart.scalesOf('bar').x;
for (const bar of bars) {
  text(String(bar.x), PLOT.x + xScale.map(bar.x), PLOT.y + PLOT.height + 16);
  text(`n=${bar.count}`, PLOT.x + xScale.map(bar.x), PLOT.y + PLOT.height + 30, 9, C.faint);
}

text('每组 20 个读数。圆点表示均值，误差棒表示均值的近似 95% 置信区间。', PLOT.x, PLOT.y + PLOT.height + 50, 10, C.faint, 'start');

app.render();

return app;
