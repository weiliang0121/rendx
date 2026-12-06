/**
 * playground 的图表示例页：只放「图」，不放测量。
 *
 * 这条边界是有意的：
 * - 计时、节点数、map/invert 探针这类过程性验证在 `.local/lab`（不进版本库）；
 * - 真浏览器性能在 `bench/browser`；
 * - 这里留给使用者抄的，是「数据 + 通道 + 坐标 + mark」怎么组装。
 *
 * 所以本文件里不出现 performance.now / getQueue / getBoundingClientRect，
 * 每个示例最后只有一次 `app.render()`。
 */
import {App, Node} from 'rendx-engine';
import {bandScale, boxDomain, boxValueChannels, cartesian, chartPlugin, createAreaMark, createBarMark, createLineMark, createPointMark, domainKeys, domainRange, groupBox, linearScale} from 'rendx-chart-plugin';

import type {TextShape} from 'rendx-engine';
import type {BoxDatum, PlotRect} from 'rendx-chart-plugin';

// ── 页面骨架 ──

const grid = document.getElementById('grid') as HTMLElement;

/** 一个面板 = 一个独立的 App。`id` 用来 `chart.html#box` 这样直接跳到某个示例。 */
function panel(id: string, caption: string, width: number, height: number): App {
  const figure = document.createElement('figure');
  figure.id = id;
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

/** 给 plot 垫一层浅底：示例自己画的，不属于 chart 插件 */
function backdrop(app: App, plot: PlotRect): void {
  const bg = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
  bg.shape.from(plot.x, plot.y, plot.width, plot.height);
  app.scene.add(bg);
}

/** 画一个居中锚点的文字：坐标由标度算，示例不依赖字体宽度 */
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

// ── 1. 柱状图：类别轴 + 基线 0 ──

interface MonthRow {
  m: string;
  v: number;
}

const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];

function barExample(): void {
  const rows: MonthRow[] = MONTHS.map((m, i) => ({m, v: VALUES[i]}));
  const W = 640;
  const H = 300;
  const plot: PlotRect = {x: 44, y: 20, width: W - 76, height: H - 64};
  const app = panel('bar', '柱状图 · 类别轴 + 基线 0 · band paddingInner 0.25 · y 域由数据聚合', W, H);
  backdrop(app, plot);

  const chart = chartPlugin<MonthRow>({
    data: rows,
    key: row => row.m,
    channels: {
      x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25})},
      y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})},
    },
    coord: cartesian(plot),
  });
  app.use(chart);

  // 标签位置由标度算出：既对上柱心，也示范「拿到 scale 之后自己画装饰」
  for (const row of rows) {
    const cx = plot.x + chart.scales.x.map(row.m);
    const cy = plot.y + chart.scales.y.map(row.v);
    text(app, row.m, cx, plot.y + plot.height + 14);
    text(app, String(row.v), cx, cy - 9, 10, '#98a2b3');
  }

  app.render();
}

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

function lineExample(): void {
  const W = 640;
  const H = 300;
  const plot: PlotRect = {x: 44, y: 20, width: W - 76, height: H - 64};
  const app = panel('line', '折线图 · 单系列 24 点 · t=8、9 连续缺值 → 断成 2 段（一个系列 1 个节点）', W, H);
  backdrop(app, plot);

  const chart = chartPlugin<SeriesRow>({
    data: lineRows,
    key: row => `${row.s}-${row.t}`,
    channels: {
      x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
      y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
      series: {field: 's'},
    },
    coord: cartesian(plot),
    markType: 'line',
    marks: [createLineMark({stroke: '#5b8ff9', lineWidth: 2})],
  });
  app.use(chart);

  app.render();
}

// ── 3. 面积图：同一份数据换 mark ──

function areaExample(): void {
  const W = 640;
  const H = 300;
  const plot: PlotRect = {x: 44, y: 20, width: W - 76, height: H - 64};
  const app = panel('area', '面积图 · 同一份数据换 markType · 上边界沿 y、下边界沿基线 0 · 缺值处上下一起断', W, H);
  backdrop(app, plot);

  const chart = chartPlugin<SeriesRow>({
    data: lineRows,
    key: row => `${row.s}-${row.t}`,
    channels: {
      x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
      y: {field: 'v', baseline: 0, scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
      series: {field: 's'},
    },
    coord: cartesian(plot),
    markType: 'area',
    marks: [createAreaMark({fill: 'rgba(91,143,249,0.35)', stroke: '#5b8ff9', lineWidth: 1.5})],
  });
  app.use(chart);

  app.render();
}

// ── 4. 点图：逐行 mark ──

function pointExample(): void {
  const W = 640;
  const H = 300;
  const plot: PlotRect = {x: 44, y: 20, width: W - 76, height: H - 64};
  const app = panel('point', '点图 · 逐行 mark · 同一份数据 24 行 = 24 个节点 · 缺值处不画', W, H);
  backdrop(app, plot);

  const chart = chartPlugin<SeriesRow>({
    data: lineRows,
    key: row => `${row.s}-${row.t}`,
    channels: {
      x: {field: 't', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
      y: {field: 'v', scale: () => linearScale({domain: [0, 100], range: [plot.height, 0]})},
      series: {field: 's'},
    },
    coord: cartesian(plot),
    markType: 'point',
    marks: [createPointMark({r: 4, fill: '#5b8ff9'})],
  });
  app.use(chart);

  app.render();
}

// ── 5. 横向条形图：值轴在 x ──

interface DeptRow {
  dept: string;
  n: number;
}

const DEPTS = ['研发', '设计', '市场', '运营', '客服', '财务'];
const COUNTS = [128, 36, 52, 44, 30, 18];

function horizontalBarExample(): void {
  const rows: DeptRow[] = DEPTS.map((dept, i) => ({dept, n: COUNTS[i]}));
  const W = 640;
  const H = 300;
  const plot: PlotRect = {x: 60, y: 20, width: W - 96, height: H - 64};
  const app = panel('bar-horizontal', '横向条形图 · valueAxis: x · 类别轴走 y', W, H);
  backdrop(app, plot);

  const chart = chartPlugin<DeptRow>({
    data: rows,
    key: row => row.dept,
    channels: {
      x: {field: 'n', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [0, plot.width]})},
      y: {field: 'dept', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.height], paddingInner: 0.3})},
    },
    coord: cartesian(plot),
    marks: [createBarMark({valueAxis: 'x', fill: '#9270ca'})],
  });
  app.use(chart);

  for (const row of rows) {
    const cy = plot.y + chart.scales.y.map(row.dept);
    text(app, row.dept, plot.x - 26, cy, 11);
    text(app, String(row.n), plot.x + chart.scales.x.map(row.n) + 16, cy, 10, '#98a2b3');
  }

  app.render();
}

// ── 6. mark 组合：柱看左轴，线看右轴 ──

interface ComboRow {
  m: string;
  v: number;
  rate: number;
}

function composeExample(): void {
  const rows: ComboRow[] = MONTHS.map((m, i) => ({m, v: VALUES[i], rate: 12 + (i % 4) * 9 + i * 1.5}));
  const W = 640;
  const H = 300;
  const plot: PlotRect = {x: 44, y: 20, width: W - 108, height: H - 64};
  const app = panel('compose', '组合图 · bar 读 v 看左轴，line 读 rate 看右轴 · 两个子层各自的节点表与 join', W, H);
  backdrop(app, plot);

  const chart = chartPlugin<ComboRow>({
    data: rows,
    key: row => row.m,
    channels: {
      x: {field: 'm', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.25})},
      y: {field: 'v', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})},
    },
    coord: cartesian(plot),
    children: [
      {type: 'bar', id: 'bar'},
      {
        type: 'line',
        id: 'rate',
        channels: {y: {field: 'rate', baseline: 0, scale: domain => linearScale({domain: [0, domainRange(domain)[1]], range: [plot.height, 0]})}},
      },
    ],
  });
  app.use(chart);

  // 左右两个轴各画一条刻度：域不同，所以位置也各算各的
  const left = chart.scalesOf('bar').y;
  const right = chart.scalesOf('rate').y;
  for (const value of [0, 25, 50, 75, 100]) {
    text(app, String(value), plot.x - 12, plot.y + left.map(value), 10, '#98a2b3');
  }
  for (const value of [0, 10, 20, 30]) {
    const y = plot.y + right.map(value);
    if (y < 0 || y > plot.y + plot.height) continue;
    text(app, String(value), plot.x + plot.width + 22, y, 10, '#7b9ee8');
  }

  app.render();
}

// ── 7. 箱线图：五数概括 + 均值点叠一层 ──

interface ScoreRow {
  team: string;
  score: number;
}

const SCORES: Record<string, number[]> = {
  A: [62, 68, 70, 72, 74, 76, 78, 80, 82, 84],
  B: [55, 60, 62, 64, 66, 68, 70, 72, 74, 108],
  C: [70, 72, 74, 76, 78, 80],
};

function boxExample(): void {
  const rows: ScoreRow[] = Object.entries(SCORES).flatMap(([team, values]) => values.map(score => ({team, score})));
  const {boxes} = groupBox(rows, {x: 'team', y: 'score'});

  const W = 640;
  const H = 320;
  const plot: PlotRect = {x: 52, y: 24, width: W - 96, height: H - 84};
  const app = panel('box', '箱线图 · groupBox 五数概括 · 一个节点一条 path 画完箱 / 须 / 中位线 / 异常点 · 第二个子层叠均值点', W, H);
  backdrop(app, plot);

  const yScale = linearScale({domain: boxDomain(boxes), range: [plot.height, 0]});
  const chart = chartPlugin<BoxDatum>({
    data: boxes,
    key: row => row.x,
    channels: {
      x: {field: 'x', scale: domain => bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.45})},
      ...boxValueChannels(boxes, {scale: yScale}),
    },
    coord: cartesian(plot),
    children: [
      {type: 'box', id: 'box'},
      // 均值点：共用同一个值标度实例，只换字段——子层覆盖只影响它声明过的通道
      {type: 'point', id: 'mean', channels: {y: {field: 'mean', scale: yScale}}},
    ],
  });
  app.use(chart);

  // y 轴网格与刻度
  for (const value of [50, 60, 70, 80, 90, 100, 110]) {
    const y = plot.y + yScale.map(value);
    if (y < plot.y - 0.5 || y > plot.y + plot.height + 0.5) continue;
    const grid = Node.create('rect', {fill: '#eef1f6'});
    grid.shape.from(plot.x, y, plot.width, 1);
    app.scene.add(grid);
    text(app, String(value), plot.x - 16, y, 10, '#98a2b3');
  }

  // x 轴类别标签：类别中心由同一个 band 标度给出
  const xScale = chart.scalesOf('box').x;
  for (const box of boxes) text(app, String(box.x), plot.x + xScale.map(box.x), plot.y + plot.height + 18);

  app.render();
}

// ── 拼页面 ──

barExample();
lineExample();
areaExample();
pointExample();
horizontalBarExample();
composeExample();
boxExample();
