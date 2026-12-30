/**
 * 图表层基准：标度、刻度生成、整帧 join。
 *
 * 运行 `pnpm bench`。和 scene/render 两个基准不同，这里量的是「数据 → 像素」这一段：
 * 标度是每行都要过的热路径，join 是每次数据变化都要全量重跑的路径。
 *
 * 标度部分直接 import 源码（`../packages/chart-plugin/src`），因为它们是纯函数，
 * 不需要构建产物；整帧部分与单元测试一致地用 App + 假 Canvas2D 上下文，
 * 只量 chart 自己的开销，不含光栅化。
 */
import { test, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, channelDomain, chartPlugin, domainKeys, domainRange, indexByValue, Join, linearScale, logicalHit, timeScale } from '../packages/chart-plugin/src/main';
import { formatNumber } from '../packages/chart-plugin/src/format';
import { declareTextWidth } from '../packages/chart-plugin/src/text';

import type { Layer, Node } from '@weiliang0121/rendx-engine';
import type { HitQuery } from '../packages/chart-plugin/src/main';

// ── happy-dom 没有 Canvas2D，App 建层时会拿上下文，这里给个空实现 ──
const noop = () => {};
const mockCtx = {
  save: noop,
  restore: noop,
  scale: noop,
  translate: noop,
  rotate: noop,
  transform: noop,
  setTransform: noop,
  clearRect: noop,
  beginPath: noop,
  closePath: noop,
  moveTo: noop,
  lineTo: noop,
  rect: noop,
  fillRect: noop,
  strokeRect: noop,
  arc: noop,
  fill: noop,
  stroke: noop,
  clip: noop,
  fillText: noop,
  strokeText: noop,
  measureText: () => ({ width: 0 }),
  createLinearGradient: () => ({ addColorStop: noop }),
  createRadialGradient: () => ({ addColorStop: noop }),
  drawImage: noop,
  canvas: null as unknown as HTMLCanvasElement,
  globalAlpha: 1,
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  miterLimit: 10,
  lineDashOffset: 0,
  font: '',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  globalCompositeOperation: 'source-over',
  shadowColor: '',
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  setLineDash: noop,
  getLineDash: () => [],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx) as any;

// 画折线要 Path2D：真推进一帧（app.advance）会走一遍 build → fill/stroke，happy-dom 没有这个类
if (typeof globalThis.Path2D === 'undefined') {
  vi.stubGlobal('Path2D', class Path2DStub {});
}

/**
 * 防止 V8 把整段计算判成死代码：所有基准的返回值都累加到这里。
 * 没有它的话，“构造一个标度”“生成一次刻度”这类只分配不返回的结果会被优化掉，
 * 量出来的百万 Hz 是假的。
 */
let sink = 0;

/** 1k / 10k 个类别的 domain（真实场景里相当于逐条记录的类目轴） */
const CATEGORIES_1K = Array.from({ length: 1000 }, (_, i) => `c${i}`);
const CATEGORIES_10K = Array.from({ length: 10000 }, (_, i) => `c${i}`);
const VALUES_10K = Array.from({ length: 10000 }, (_, i) => (i * 7919) % 1000);
const PLOT = { x: 20, y: 10, width: 900, height: 400 };

test('标度构造', async ({ bench }) => {
  await bench('band，1k 类别', () => {
    bandScale({ domain: CATEGORIES_1K, range: [0, PLOT.width], paddingInner: 0.2 });
  }).run();

  await bench('band，10k 类别', () => {
    bandScale({ domain: CATEGORIES_10K, range: [0, PLOT.width], paddingInner: 0.2 });
  }).run();

  await bench('linear', () => {
    const scale = linearScale({ domain: [0, 1000], range: [PLOT.height, 0] });
    sink += scale.map(500);
  }).run();
});

test('标度映射（每行一次）', async ({ bench }) => {
  const band = bandScale({ domain: CATEGORIES_10K, range: [0, PLOT.width], paddingInner: 0.2 });
  const linear = linearScale({ domain: [0, 1000], range: [PLOT.height, 0] });

  await bench('band.map × 10k', () => {
    let sum = 0;
    for (let i = 0; i < 10000; i += 1) sum += band.map(CATEGORIES_10K[i]);
    return sum;
  }).run();

  await bench('linear.map × 10k', () => {
    let sum = 0;
    for (let i = 0; i < 10000; i += 1) sum += linear.map(VALUES_10K[i]);
    return sum;
  }).run();

  await bench('linear.invert × 10k', () => {
    let sum = 0;
    for (let i = 0; i < 10000; i += 1) sum += Number(linear.invert(i % 400));
    return sum;
  }).run();
});

test('刻度生成（每次数据变化或 resize 一次）', async ({ bench }) => {
  const linear = linearScale({ domain: [0, 987654], range: [PLOT.width, 0] });
  const time = timeScale({ domain: [Date.UTC(2024, 0, 1), Date.UTC(2024, 11, 31)], range: [0, PLOT.width] });

  await bench('linear.ticks(10)', () => {
    sink += (linear.ticks?.(10) ?? []).length;
  }).run();

  await bench('linear.nice(10)', () => {
    sink += linear.nice?.(10).range[0] ?? 0;
  }).run();

  await bench('time.ticks(12)', () => {
    sink += (time.ticks?.(12) ?? []).length;
  }).run();

  await bench('time.nice(12)', () => {
    sink += time.nice?.(12).range[0] ?? 0;
  }).run();
});

test('标签文本（不做字体测量）', async ({ bench }) => {
  await bench('declareTextWidth × 10k', () => {
    let sum = 0;
    for (let i = 0; i < 10000; i += 1) sum += declareTextWidth(16, 12);
    return sum;
  }).run();

  await bench('formatNumber × 10k', () => {
    let sum = 0;
    for (let i = 0; i < 10000; i += 1) sum += formatNumber(VALUES_10K[i] * 1000, { thousands: true }).length;
    return sum;
  }).run();
});

// ── 整帧：插件层 ──

interface Row {
  cat: string;
  value: number;
}

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({ cat: `c${i}`, value: (i * 7919) % 1000 }));
}

function setup(count: number) {
  const rows = makeRows(count);
  const app = new App({ width: 960, height: 480 });
  const chart = chartPlugin<Row>({
    data: rows,
    key: (datum) => datum.cat,
    encoding: { x: 'cat', y: 'value' },
    scales: {
      x: bandScale({ domain: rows.map((row) => row.cat), range: [0, PLOT.width], paddingInner: 0.2 }),
      y: linearScale({ domain: [0, 1000], range: [PLOT.height, 0] }),
    },
    coord: cartesian(PLOT),
  });
  app.use(chart);
  const layer = app.getLayer('chart:marks') as Layer;
  return { app, chart, layer, rows };
}

// 先更新矩阵和包围盒，避免把尚未布局或落在柱间隙的情况计入命中耗时。
function barCenter(app: App, target: Node | undefined) {
  if (!target) throw new Error('未找到基准柱子');
  app.scene.update();
  const { cx, cy } = target.shape.boundingBox;
  const point = target.localToWorld([cx, cy]);
  if (app.scene.pick(point) !== target) throw new Error('柱心没有命中目标节点');
  return point;
}

test('整帧 join', async ({ bench }) => {
  const { app, chart, layer, rows } = setup(10000);

  await bench('全量重算 10k 行（节点复用，不动数据）', () => {
    chart.render();
  }).run();

  await bench('全量重算 10k + 重建渲染队列', () => {
    chart.render();
    layer.setDirty(true);
    sink += layer.getQueue().length;
  }).run();

  await bench('全量重建 1k 行（exit 全部 + enter 全部）', () => {
    chart.setData([]).render();
    chart.setData(rows.slice(0, 1000)).render();
  }).run();

  await bench('全量重建 10k 行（exit 全部 + enter 全部）', () => {
    chart.setData([]).render();
    chart.setData(rows).render();
  }).run();

  const point = barCenter(app, chart.nodes.get('c5001'));
  await bench('命中一个柱子（scene.pick）', () => {
    sink += app.scene.pick(point) ? 1 : 0;
  }).run();

  // 跑完后层里应当恰好是 10k 个节点，避免基准测的是空循环
  chart.setData(rows).render();
  if (layer.getQueue().length !== 10000) throw new Error(`队列节点数异常: ${layer.getQueue().length}`);
  if (!Number.isFinite(sink)) throw new Error('sink 异常');
  app.dispose();
});

test('复用与重排', async ({ bench }) => {
  const { app, chart, layer, rows } = setup(10000);
  const reverse = rows.slice().reverse();
  chart.render();
  const first = chart.nodes.get(rows[0].cat);
  const last = chart.nodes.get(reverse[0].cat);
  chart.setData(reverse).render();
  if (!first || !last || layer.children[0] !== last || layer.children[rows.length - 1] !== first) throw new Error('重排后的节点顺序或身份错误');
  let reversed = true;
  await bench('10k 柱，反转行序并复用全部节点', () => {
    reversed = !reversed;
    chart.setData(reversed ? reverse : rows).render();
  }).run();
  app.dispose();
});

// ── P2：channel 派发与 join ──

interface TimeRow {
  t: number;
  value: number;
}

function makeTimeRows(count: number): TimeRow[] {
  return Array.from({ length: count }, (_, i) => ({ t: i, value: (i * 7919) % 1000 }));
}

test('channel 派发（10 万行）', async ({ bench }) => {
  const rows = makeTimeRows(100000);

  await bench('channelDomain 连续 × 100k', () => {
    const domain = channelDomain({ field: 'value' }, rows);
    sink += domain?.type === 'continuous' ? domain.max : 0;
  }).run();

  await bench('channelDomain 类别 × 100k', () => {
    const domain = channelDomain({ field: 't', type: 'ordinal' }, rows);
    sink += domain?.type === 'ordinal' ? domain.keys.length : 0;
  }).run();

  await bench('indexByValue × 100k（输入已有序）', () => {
    sink += indexByValue(rows, (row) => row.t).values.length;
  }).run();
});

test('join compare（每次数据变化一次）', async ({ bench }) => {
  const keys = Array.from({ length: 100000 }, (_, i) => i);
  const shifted = keys.map((i) => i + 1);

  const steady = new Join<number>();
  steady.compare(keys, () => true);
  await bench('10 万 key，同一份 → 全 update', () => {
    sink += steady.compare(keys, () => true).update.length;
  }).run();

  let flip = false;
  const panning = new Join<number>();
  panning.compare(keys, () => true);
  await bench('10 万 key，平移 1 位 → 各 1 个 enter / park', () => {
    flip = !flip;
    const result = panning.compare(flip ? shifted : keys, () => true);
    sink += result.enter.length + result.park.length;
  }).run();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});

test('join compare（窗口内：图表真正的热路径）', async ({ bench }) => {
  const windowed = Array.from({ length: 200 }, (_, i) => i);
  const shifted = windowed.map((i) => i + 1);
  const join = new Join<number>();
  join.compare(windowed, () => true);

  let flip = false;
  await bench('200 个 key，平移 1 位 → 各 1 个 enter / park', () => {
    flip = !flip;
    const result = join.compare(flip ? shifted : windowed, () => true);
    sink += result.enter.length + result.park.length;
  }).run();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});

// ── P3：mark 几何与节点池 ──

test('首帧与增量（节点池的直接证据）', async ({ bench }) => {
  // 首帧：从空到 10k 柱，全部 enter（create + update），不含任何销毁
  await bench('首帧 10k 柱（全 enter）', () => {
    const { app, chart, layer } = setup(10000);
    sink += layer.getQueue().length;
    chart.dispose();
    app.dispose();
  }).run();

  // 增量：100 → 110 只有 10 个新节点，已存在的 100 个复用
  const { app, chart, rows } = setup(100);
  const more = rows.concat(makeRows(10));
  await bench('增量 100 → 110（10 个新节点）', () => {
    chart.setData(more).render();
    chart.setData(rows).render();
  }).run();
  app.dispose();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});

interface PointRow {
  t: number;
  v: number;
  s: string;
}

function seriesSetup(points: number, seriesCount: number) {
  const rows: PointRow[] = [];
  for (let s = 0; s < seriesCount; s += 1) {
    for (let i = 0; i < points; i += 1) rows.push({ t: i, v: (i * 7919) % 100, s: `s${s}` });
  }
  const app = new App({ width: 960, height: 480 });
  const chart = chartPlugin<PointRow>({
    data: rows,
    key: (row) => `${row.s}-${row.t}`,
    channels: {
      x: { field: 't', scale: () => linearScale({ domain: [0, Math.max(1, points - 1)], range: [0, PLOT.width] }) },
      y: { field: 'v', scale: () => linearScale({ domain: [0, 100], range: [PLOT.height, 0] }) },
      series: { field: 's' },
    },
    coord: cartesian(PLOT),
    markType: 'line',
  });
  app.use(chart);
  return { app, chart };
}

test('系列 mark 的数据过渡：每帧重建整条路径', async ({ bench }) => {
  // 过渡中的一个点要重算整组行：行表按 key 查起点、每行一份插值后的 values。
  // 这里把时长拉到很长，量的是「中间帧」这一条路径，不是收尾。
  const points = 10000;
  const base: PointRow[] = Array.from({ length: points }, (_, i) => ({ t: i, v: (i * 7919) % 100, s: 's0' }));
  const next: PointRow[] = Array.from({ length: points }, (_, i) => ({ t: i, v: 100 - ((i * 7919) % 100), s: 's0' }));
  const app = new App({ width: 960, height: 480 });
  const chart = chartPlugin<PointRow>({
    data: base,
    key: (row) => `${row.s}-${row.t}`,
    channels: {
      x: { field: 't', scale: () => linearScale({ domain: [0, points - 1], range: [0, PLOT.width] }) },
      y: { field: 'v', scale: () => linearScale({ domain: [0, 100], range: [PLOT.height, 0] }) },
      series: { field: 's' },
    },
    coord: cartesian(PLOT),
    markType: 'line',
    transition: { update: { duration: 1e9, easing: 'linear' } },
  });
  app.use(chart);
  chart.setData(next).render();
  let t = 0;
  await bench('1 系列 × 10k 点，过渡中间帧', () => {
    t += 1;
    app.advance(t);
  }).run();
  app.dispose();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});

test('系列 mark（折线）：几何随点数线性增长', async ({ bench }) => {
  const one = seriesSetup(10000, 1);
  await bench('1 个系列 × 10k 点，重算几何', () => {
    one.chart.render();
  }).run();
  one.app.dispose();

  const many = seriesSetup(1000, 10);
  await bench('10 个系列 × 1k 点，重算几何', () => {
    many.chart.render();
  }).run();
  many.app.dispose();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});

// ── P7：逻辑命中（每次 pointermove 一次，不是每帧一次） ──

interface HitDatum {
  cat: string;
  value: number;
  region: string;
}

/**
 * 命中用的行。开 facet 时**各格共享同一批类别**（每格 1k 条、类别都是 c0..c999）：
 * facet 的正经用法就是「每格同一套类别、只是数据不同」，这时任一像素都能在该格找到那一行。
 * 若让每格的类别互不相同，共享域会给它们排成一条 6k 长的轴，指针落到的类别多半不属于这一格，
 * 命中就是 null——那是数据口径的问题，不是这里要量的路径。
 */
const hitRows = (count: number, regions = 1): HitDatum[] => (regions > 1 ? Array.from({ length: count }, (_, i) => ({ cat: `c${i % 1000}`, value: (i * 7919) % 1000, region: `r${Math.floor(i / 1000)}` })) : Array.from({ length: count }, (_, i) => ({ cat: `c${i}`, value: (i * 7919) % 1000, region: 'r0' })));

/** 命中用的图：类别轴 + 连续轴；`regions > 1` 时按 region 切格（facet） */
function hitSetup(count: number, regions = 1) {
  const rows = hitRows(count, regions);
  const app = new App({ width: 960, height: 480 });
  const chart = chartPlugin<HitDatum>({
    data: rows,
    key: (row) => `${row.region}/${row.cat}`,
    channels: {
      // 两个标度都从 plot 拿尺寸：facet 打开时 plot 是格，不是整块画布
      x: { field: 'cat', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, Math.max(1, plot.width)], paddingInner: 0.2 }) },
      y: { field: 'value', baseline: 0, scale: (domain, plot) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1] ?? 1)], range: [plot.height, 0] }) },
    },
    coord: cartesian(PLOT),
    facet: regions > 1 ? { field: 'region', columns: 3, gap: { x: 8, y: 12 }, titleHeight: 14 } : undefined,
  });
  app.use(chart);
  return { app, chart, rows };
}

test('逻辑命中：像素 → 行', async ({ bench }) => {
  const rows10k = hitRows(10000);
  const band = bandScale({ domain: rows10k.map((row) => row.cat), range: [0, PLOT.width], paddingInner: 0.2 });
  const linear = linearScale({ domain: [0, 1000], range: [PLOT.height, 0] });
  const midX = PLOT.x + PLOT.width / 2;
  const midY = PLOT.y + PLOT.height / 2;

  // 纯函数：行表已备好，量的是扫描本身（band 轴走 invert + filter，不做像素距离）
  const bandQuery: HitQuery = {
    coord: cartesian(PLOT),
    scales: { x: band, y: linear },
    rows: rows10k.map((row, index) => ({ key: row.cat, index, values: { x: row.cat, y: row.value } })),
  };
  await bench('logicalHit，band 轴 10k 行', () => {
    sink += logicalHit(bandQuery, midX, midY)?.rows.length ?? 0;
  }).run();

  // 连续轴是这里唯一 O(n) 的扫描：逐行算像素距离取最近
  const linearQuery: HitQuery = {
    coord: cartesian(PLOT),
    scales: { x: linearScale({ domain: [0, 9999], range: [0, PLOT.width] }), y: linear },
    rows: rows10k.map((row, index) => ({ key: row.cat, index, values: { x: index, y: row.value } })),
  };
  await bench('logicalHit，连续轴 10k 行（逐行比距离）', () => {
    sink += logicalHit(linearQuery, midX, midY)?.rows.length ?? 0;
  }).run();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});

test('命中端到端（插件层：建行表 + values + 吸附）', async ({ bench }) => {
  const midX = PLOT.x + PLOT.width / 2;
  const midY = PLOT.y + PLOT.height / 2;

  const one = hitSetup(1000);
  one.chart.render();
  // 基准必须命中：落在空白处量到的是「提前 return」，不是命中路径
  if (!one.chart.hitTest(midX, midY)) throw new Error('1k 行的基准坐标没命中');
  await bench('chart.hitTest，1k 行', () => {
    sink += one.chart.hitTest(midX, midY)?.keys.length ?? 1;
  }).run();
  one.app.dispose();

  const ten = hitSetup(10000);
  ten.chart.render();
  if (!ten.chart.hitTest(midX, midY)) throw new Error('10k 行的基准坐标没命中');
  await bench('chart.hitTest，10k 行', () => {
    sink += ten.chart.hitTest(midX, midY)?.keys.length ?? 1;
  }).run();

  // 类别吸附可以命中柱间隙。节点拾取则必须精确落在几何内部。
  const point = barCenter(ten.app, ten.chart.nodes.get('r0/c5001'));
  await bench('scene.pick，10k 节点（对照）', () => {
    sink += ten.app.scene.pick(point) ? 1 : 0;
  }).run();
  ten.app.dispose();

  const faceted = hitSetup(6000, 6);
  faceted.chart.render();
  // 3 列 2 行：y 取第一行的中间，否则会落在两行之间的 gap 上（`#panelAt` 判定为空）
  const inCell = PLOT.y + 60;
  if (!faceted.chart.hitTest(midX, inCell)) throw new Error('facet 的基准坐标没命中');
  await bench('chart.hitTest，facet 6 格 × 1k 行', () => {
    sink += faceted.chart.hitTest(midX, inCell)?.keys.length ?? 1;
  }).run();
  faceted.app.dispose();

  if (!Number.isFinite(sink)) throw new Error('sink 异常');
});
