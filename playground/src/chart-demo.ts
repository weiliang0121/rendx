import {App, Node} from 'rendx-engine';
import {
  bandScale,
  boxDomain,
  boxValueChannels,
  cartesian,
  chartPlugin,
  createAreaMark,
  createBarMark,
  createLineMark,
  createPointMark,
  domainKeys,
  domainRange,
  groupBox,
  linearScale,
  scaleResolution,
  CHART_LAYERS,
} from 'rendx-chart-plugin';

import type {Layer, TextShape} from 'rendx-engine';
import type {BoxDatum, PlotRect} from 'rendx-chart-plugin';

// ── 页面骨架 ──

const grid = document.getElementById('grid') as HTMLElement;
const statsEl = document.getElementById('stats') as HTMLPreElement;
const stats: string[] = [];
let panelIndex = 0;

function panel(caption: string, width: number, height: number): App {
  panelIndex += 1;
  const figure = document.createElement('figure');
  // 给面板挂 id：可以直接用 `chart.html#p8` 这种锚点跳到单个面板看
  figure.id = `p${panelIndex}`;
  const figcaption = document.createElement('figcaption');
  figcaption.textContent = caption;
  const box = document.createElement('div');
  box.className = 'canvas-box';
  box.style.width = `${width}px`;
  box.style.height = `${height}px`;
  figure.append(figcaption, box);
  grid.append(figure);
  const app = new App({width, height});
  app.mount(box);
  return app;
}

/** 给 plot 垫一层浅底：demo 自己画的，不属于 chart 插件 */
function backdrop(app: App, plot: PlotRect): void {
  const bg = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
  bg.shape.from(plot.x, plot.y, plot.width, plot.height);
  app.scene.add(bg);
}

function text(app: App, content: string, x: number, y: number, size = 11, fill = '#56606d'): void {
  const node = Node.create('text', {
    fill,
    fontSize: size,
    fontFamily: 'system-ui, sans-serif',
    textAnchor: 'middle',
    dominantBaseline: 'middle',
  });
  (node.shape as TextShape).from(content, x, y);
  app.scene.add(node);
}

const marksLayer = (app: App): Layer => app.getLayer(CHART_LAYERS.marks) as Layer;

// ── 1. 柱状图：类别轴 + 基线 0 ──

interface MonthRow {
  m: string;
  v: number;
}

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];
const barRows: MonthRow[] = MONTHS.map((m, i) => ({m, v: VALUES[i]}));

const W1 = 640;
const H1 = 300;
const plot1: PlotRect = {x: 44, y: 20, width: W1 - 76, height: H1 - 64};
const app1 = panel('bar · 12 根柱 · 基线 0 · band paddingInner 0.25 · y 域由数据聚合', W1, H1);
backdrop(app1, plot1);
const chart1 = chartPlugin<MonthRow>({
  data: barRows,
  key: row => row.m,
  channels: {
    x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot1.width], paddingInner: 0.25})},
    y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot1.height, 0]})},
  },
  coord: cartesian(plot1),
});
app1.use(chart1);

// 标签位置由标度算：既看清柱心对齐，也是一次真实环境下的 map 校验
for (const row of barRows) {
  const cx = plot1.x + chart1.scales.x.map(row.m);
  const cy = plot1.y + chart1.scales.y.map(row.v);
  text(app1, row.m, cx, plot1.y + plot1.height + 14);
  text(app1, String(row.v), cx, cy - 9, 10, '#98a2b3');
}
app1.render();

stats.push(`bar 12 根：marks 层节点 ${marksLayer(app1).getQueue().length}，第 1 根柱中心 x=${(plot1.x + chart1.scales.x.map('1月')).toFixed(1)}，带宽 ${(chart1.scales.x.bandwidth?.() ?? 0).toFixed(1)}px`);

// ── 2. 折线图：单系列 + 缺值断开 ──

interface SeriesRow {
  t: number;
  v: number | null;
  s: string;
}

const lineRows: SeriesRow[] = [];
for (let t = 0; t < 24; t += 1) {
  const wave = 50 + 30 * Math.sin((t / 23) * Math.PI * 2);
  lineRows.push({t, v: t === 8 || t === 9 ? null : Math.round(wave), s: 'alpha'});
}

const W2 = 640;
const H2 = 300;
const plot2: PlotRect = {x: 44, y: 20, width: W2 - 76, height: H2 - 64};
const app2 = panel('line · 单系列 24 点 · t=8、9 连续缺值 → 断成 2 段（一个系列 1 个节点）', W2, H2);
backdrop(app2, plot2);
const chart2 = chartPlugin<SeriesRow>({
  data: lineRows,
  key: row => `${row.s}-${row.t}`,
  channels: {
    x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot2.width]})},
    y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot2.height, 0]})},
    series: {field: 's'},
  },
  coord: cartesian(plot2),
  markType: 'line',
  marks: [createLineMark({stroke: '#5b8ff9', lineWidth: 2})],
});
app2.use(chart2);
app2.render();

stats.push(`line 24 行：marks 层节点 ${marksLayer(app2).getQueue().length} 个（系列 mark，一个系列一个节点）`);

// ── 3. 面积图：同一份数据换 mark ──

const W3 = 640;
const H3 = 300;
const plot3: PlotRect = {x: 44, y: 20, width: W3 - 76, height: H3 - 64};
const app3 = panel('area · 同一份数据换 markType · 上边界沿 y、下边界沿基线 0 · 缺值处上下一起断', W3, H3);
backdrop(app3, plot3);
const chart3 = chartPlugin<SeriesRow>({
  data: lineRows,
  key: row => `${row.s}-${row.t}`,
  channels: {
    x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot3.width]})},
    y: {field: 'v', baseline: 0, scale: () => linearScale({domain: [0, 100], range: [plot3.height, 0]})},
    series: {field: 's'},
  },
  coord: cartesian(plot3),
  markType: 'area',
  marks: [createAreaMark({fill: 'rgba(91,143,249,0.35)', stroke: '#5b8ff9', lineWidth: 1.5})],
});
app3.use(chart3);
app3.render();

// ── 4. 点图：逐行 mark ──

const W4 = 640;
const H4 = 300;
const plot4: PlotRect = {x: 44, y: 20, width: W4 - 76, height: H4 - 64};
const app4 = panel('point · 逐行 mark · 同一份数据 24 行 = 24 个节点 · 缺值处不画', W4, H4);
backdrop(app4, plot4);
const chart4 = chartPlugin<SeriesRow>({
  data: lineRows,
  key: row => `${row.s}-${row.t}`,
  channels: {
    x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot4.width]})},
    y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot4.height, 0]})},
    series: {field: 's'},
  },
  coord: cartesian(plot4),
  markType: 'point',
  marks: [createPointMark({r: 4, fill: '#5b8ff9'})],
});
app4.use(chart4);
app4.render();

stats.push(`point 24 行：marks 层节点 ${marksLayer(app4).getQueue().length} 个，其中 2 个（t=8、9）不可见`);

// ── 5. 横向条形图：valueAxis: 'x' ──

interface DeptRow {
  dept: string;
  n: number;
}

const DEPTS = ['研发', '设计', '市场', '运营', '客服', '财务'];
const COUNTS = [128, 36, 52, 44, 30, 18];
const deptRows: DeptRow[] = DEPTS.map((dept, i) => ({dept, n: COUNTS[i]}));

const W5 = 640;
const H5 = 300;
const plot5: PlotRect = {x: 60, y: 20, width: W5 - 96, height: H5 - 64};
const app5 = panel('bar · valueAxis x · 横向条形 · 类别轴走 y', W5, H5);
backdrop(app5, plot5);
const chart5 = chartPlugin<DeptRow>({
  data: deptRows,
  key: row => row.dept,
  channels: {
    x: {field: 'n', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [0, plot5.width]})},
    y: {field: 'dept', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot5.height], paddingInner: 0.3})},
  },
  coord: cartesian(plot5),
  marks: [createBarMark({valueAxis: 'x', fill: '#9270ca'})],
});
app5.use(chart5);
for (const row of deptRows) {
  const cy = plot5.y + chart5.scales.y.map(row.dept);
  text(app5, row.dept, plot5.x - 26, cy, 11);
  text(app5, String(row.n), plot5.x + chart5.scales.x.map(row.n) + 16, cy, 10, '#98a2b3');
}
app5.render();

// ── 6. 真实浏览器里的 10k 柱：首帧 / 增量 / 全量重算 / 清空 ──

interface BigRow {
  i: number;
  v: number;
}

function bigRows(count: number, offset = 0): BigRow[] {
  return Array.from({length: count}, (_, k) => {
    const i = k + offset;
    return {i, v: 40 + 55 * Math.abs(Math.sin(i * 0.017))};
  });
}

const W6 = 900;
const H6 = 260;
const plot6: PlotRect = {x: 16, y: 14, width: W6 - 32, height: H6 - 34};
const app6 = panel('10k 柱 · 真实 canvas 绘制 · 用于测首帧 / 增量 / 全量重算 / 清空', W6, H6);

const t0 = performance.now();
const big0 = bigRows(10000);
const chart6 = chartPlugin<BigRow>({
  data: big0,
  key: row => row.i,
  channels: {
    x: {field: 'i', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot6.width]})},
    y: {field: 'v', baseline: 0, scale: () => linearScale({domain: [0, 100], range: [plot6.height, 0]})},
  },
  coord: cartesian(plot6),
  performance: {maxParked: 4000},
});
app6.use(chart6);
const t1 = performance.now();
app6.render();
const t2 = performance.now();

stats.push('');
stats.push(`10k 柱首帧：建节点 + 几何 ${(t1 - t0).toFixed(1)}ms，canvas 绘制 ${(t2 - t1).toFixed(1)}ms，合计 ${(t2 - t0).toFixed(1)}ms（节点 ${marksLayer(app6).getQueue().length} 个）`);

const t3 = performance.now();
chart6.setData(big0.concat(bigRows(10, 10000))).render();
app6.render();
const t4 = performance.now();
stats.push(`增量 10k → 10.01k：${(t4 - t3).toFixed(2)}ms`);

const t5 = performance.now();
chart6.setData(bigRows(10010).map((row, k) => ({i: row.i, v: 40 + 55 * Math.abs(Math.sin((k + 3) * 0.017))}))).render();
app6.render();
const t6 = performance.now();
stats.push(`全量重算 10.01k（key 不变、值全变）：${(t6 - t5).toFixed(2)}ms`);

const t7 = performance.now();
chart6.setData([]).render();
app6.render();
const t8 = performance.now();
stats.push(`清空 10.01k（批量摘除）：${(t8 - t7).toFixed(2)}ms，marks 层剩余 ${marksLayer(app6).getQueue().length} 个`);

// ── 7. 像素可表达性：同样的宽度，12 个 vs 400 个类别 ──

interface DenseRow {
  k: number;
  v: number;
}

const DENSE = 2000;
const W7 = 640;
const H7 = 240;
const plot7: PlotRect = {x: 24, y: 16, width: W7 - 48, height: H7 - 46};
const denseRows: DenseRow[] = Array.from({length: DENSE}, (_, i) => ({k: i, v: 40 + 55 * Math.abs(Math.sin(i * 0.37))}));

const app7 = panel(`band · ${DENSE} 个类别 / ${plot7.width}px · 每类 ${(plot7.width / DENSE).toFixed(2)}px，已经画不出单根柱`, W7, H7);
backdrop(app7, plot7);
const chart7 = chartPlugin<DenseRow>({
  data: denseRows,
  key: row => row.k,
  channels: {
    // 数字当类别时必须显式 type: 'ordinal'，否则会被判成连续通道、交给 bandScale 的空 key 列表
    x: {field: 'k', type: 'ordinal', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot7.width]})},
    y: {field: 'v', baseline: 0, scale: () => linearScale({domain: [0, 100], range: [plot7.height, 0]})},
  },
  coord: cartesian(plot7),
  marks: [createBarMark({fill: '#7b9ee8'})],
});
app7.use(chart7);
app7.render();

// 判定读的是真实 dpr，不是写死的 1
const res7 = chart7.resolution().x;
const probe7 = scaleResolution(bandScale({domain: Array.from({length: 12}, (_, i) => i), range: [0, plot7.width]}));
const hit7 = chart7.scales.x.invert(chart7.scales.x.map(123));

stats.push('');
stats.push(`2000 类 / ${plot7.width}px：level=${res7.level}，step ${res7.stepDevicePx.toFixed(2)} 设备像素，expressible=${res7.expressible}，visible=${res7.visible} → ${res7.reasons.join('；')}`);
stats.push(`  只是警告：仍然画了 ${marksLayer(app7).getQueue().length} 根柱，不做截断也不做聚合`);
stats.push(`  同样宽度 12 类：step ${probe7.stepDevicePx.toFixed(1)} 设备像素，expressible=${probe7.expressible}（dpr=${window.devicePixelRatio}）`);
stats.push(`  亚像素仍然可寻址：map(123) → ${chart7.scales.x.map(123).toFixed(3)} → invert → ${String(hit7)}`);

// ── 8. mark 组合：柱看左轴，线看右轴 ──

interface ComboRow {
  m: string;
  v: number;
  rate: number;
}

const comboRows: ComboRow[] = MONTHS.map((m, i) => ({m, v: VALUES[i], rate: 12 + (i % 4) * 9 + i * 1.5}));

const W8 = 640;
const H8 = 300;
const plot8: PlotRect = {x: 44, y: 20, width: W8 - 108, height: H8 - 64};
const app8 = panel('compose · bar 读 v 看左轴，line 读 rate 看右轴 · 两个子层各自的节点表与 join', W8, H8);
backdrop(app8, plot8);
const chart8 = chartPlugin<ComboRow>({
  data: comboRows,
  key: row => row.m,
  channels: {
    x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot8.width], paddingInner: 0.25})},
    y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot8.height, 0]})},
  },
  coord: cartesian(plot8),
  children: [
    {type: 'bar', id: 'bar'},
    {
      type: 'line',
      id: 'rate',
      channels: {y: {field: 'rate', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot8.height, 0]})}},
    },
  ],
});
app8.use(chart8);
app8.render();

// 左轴抽 4 个刻度：两个轴的域不同，所以标签也各算各的
const axisLeft = chart8.scalesOf('bar').y;
const axisRight = chart8.scalesOf('rate').y;
for (const value of [0, 25, 50, 75, 100]) {
  text(app8, String(value), plot8.x - 12, plot8.y + axisLeft.map(value), 10, '#98a2b3');
}
for (const value of [0, 10, 20, 30]) {
  const y = plot8.y + axisRight.map(value);
  if (y < 0 || y > plot8.y + plot8.height) continue;
  text(app8, String(value), plot8.x + plot8.width + 22, y, 10, '#7b9ee8');
}
// 轴标签是在第一次 render 之后才加进 scene 的（标度得先有），所以要再画一遍才会上屏
app8.render();

const layer8 = marksLayer(app8);
stats.push('');
stats.push(`compose：子层 ${chart8.children.join(' + ')}，marks 层共 ${layer8.getQueue().length} 个节点（柱 ${chart8.nodesOf('bar').size} + 线 ${chart8.seriesNodesOf('rate').size}）`);
stats.push(`  左轴域 ${JSON.stringify(domainRange(chart8.domainsOf('bar').y))}，右轴域 ${JSON.stringify(domainRange(chart8.domainsOf('rate').y))}，x 轴是同一个实例：${chart8.scalesOf('bar').x === chart8.scalesOf('rate').x}`);

// ── 9. 箱线图：五数概括 + 一个节点画完整箱 + 均值点叠加 ──

interface ScoreRow {
  team: string;
  score: number;
}

const SCORES: Record<string, number[]> = {
  A: [62, 68, 70, 72, 74, 76, 78, 80, 82, 84],
  B: [55, 60, 62, 64, 66, 68, 70, 72, 74, 108],
  C: [70, 72, 74, 76, 78, 80],
};
const scoreRows: ScoreRow[] = Object.entries(SCORES).flatMap(([team, values]) => values.map(score => ({team, score})));
const {boxes} = groupBox(scoreRows, {x: 'team', y: 'score'});

const W9 = 640;
const H9 = 320;
const plot9: PlotRect = {x: 52, y: 24, width: W9 - 96, height: H9 - 84};
const app9 = panel('box · groupBox 五数概括 · 一个节点一条 path 画完箱 / 须 / 中位线 / 异常点 · 第二个子层叠均值点', W9, H9);
backdrop(app9, plot9);

const yScale9 = linearScale({domain: boxDomain(boxes), range: [plot9.height, 0]});
const chart9 = chartPlugin<BoxDatum>({
  data: boxes,
  key: row => row.x,
  channels: {
    x: {field: 'x', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot9.width], paddingInner: 0.45})},
    ...boxValueChannels(boxes, {scale: yScale9}),
  },
  coord: cartesian(plot9),
  children: [
    {type: 'box', id: 'box'},
    // 均值点：同一个值标度实例，只换字段——子层覆盖只影响它声明过的通道
    {type: 'point', id: 'mean', channels: {y: {field: 'mean', scale: yScale9}}},
  ],
});
app9.use(chart9);
app9.render();

// y 轴网格与刻度：域是 [50, 110]，每 10 一格
for (const value of [50, 60, 70, 80, 90, 100, 110]) {
  const y = plot9.y + yScale9.map(value);
  if (y < plot9.y - 0.5 || y > plot9.y + plot9.height + 0.5) continue;
  const grid = Node.create('rect', {fill: '#eef1f6'});
  grid.shape.from(plot9.x, y, plot9.width, 1);
  app9.scene.add(grid);
  text(app9, String(value), plot9.x - 16, y, 10, '#98a2b3');
}

// x 轴类别标签：类别中心由同一个 band 标度给出
const xScale9 = chart9.scalesOf('box').x;
for (const box of boxes) text(app9, String(box.x), plot9.x + xScale9.map(box.x), plot9.y + plot9.height + 18, 11);
// 同上：网格与刻度都在 render 之后才加，补一次绘制
app9.render();

stats.push('');
stats.push(`box：${boxes.length} 组，marks 层 ${marksLayer(app9).getQueue().length} 个节点（箱 ${chart9.nodesOf('box').size} + 均值点 ${chart9.nodesOf('mean').size}）`);
for (const box of boxes) {
  stats.push(`  ${box.x}: n=${box.count} 五数 ${box.min} / ${box.q1} / ${box.q2} / ${box.q3} / ${box.max}，均值 ${box.mean.toFixed(1)}，异常 ${JSON.stringify(box.outliers)}`);
}

// ── 汇总 ──

stats.unshift(`画布：canvas 2D · 9 个 App · devicePixelRatio=${window.devicePixelRatio}`);
stats.unshift(`环境：${navigator.userAgent.replace(/^Mozilla\/5\.0\s*/, '').slice(0, 88)}`);
statsEl.textContent = stats.join('\n');

// 给截图 / 外部核对留一个钩子
(globalThis as unknown as {__chartDemo: unknown}).__chartDemo = {stats, done: true};
