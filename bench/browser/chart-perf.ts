/**
 * 真浏览器下的图表性能页。
 *
 * 归属 `bench/browser`：这个文件只做测量，不画示例、不做断言。
 * - 示例页：`playground/chart/`
 * - 过程性验证（可表达性判定、跨后端属性对比、清空后恢复）：`.local/lab`（不进版本库）
 *
 * 运行：`pnpm bench:browser:dev` 起 dev server，或 `pnpm bench:browser` 构建到 `bench/browser/dist`。
 *
 * 口径：
 * - `build` = 「声明 + 建节点 + 算几何」（chartPlugin + app.use）；
 * - `firstPaint` = 一次 `app.render()`。
 * 分开量是因为二者差一个量级，混在一起看不出瓶颈在引擎还是光栅化。
 *
 * 为什么用 point 而不是 bar：柱宽来自 `bandwidth()`，x 是连续轴时带宽为 0，
 * 1 万个零宽矩形的绘制成本接近空转——那量出来的不是「画 10k 个 mark」。
 * 点用圆半径而不是带宽，画得出来，也才是「很多 mark」的真实样子。
 */
import { App } from '@weiliang0121/rendx-engine';
import { cartesian, chartPlugin, createPointMark, domainRange, linearScale, CHART_LAYERS } from '@weiliang0121/rendx-chart-plugin';

import type { Layer } from '@weiliang0121/rendx-engine';
import type { PlotRect } from '@weiliang0121/rendx-chart-plugin';

interface Row {
  i: number;
  v: number;
}

const TOTAL = 10_000;
const RUNS = 3;
const WIDTH = 900;
const HEIGHT = 260;
const PLOT: PlotRect = { x: 16, y: 14, width: WIDTH - 32, height: HEIGHT - 34 };

function rowsOf(count: number, offset = 0, phase = 0): Row[] {
  return Array.from({ length: count }, (_, k) => {
    const i = k + offset;
    return { i, v: 40 + 55 * Math.abs(Math.sin((i + phase) * 0.017)) };
  });
}

/** 数画布上不透明像素：自检「真的画出来了」，比数节点可靠（节点可以是零宽、不可见） */
function inkedPixels(host: HTMLElement): number {
  let inked = 0;
  for (const canvas of host.querySelectorAll('canvas')) {
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) inked += 1;
  }
  return inked;
}

interface Sample {
  /** 声明 + 建节点 + 算几何（chartPlugin + app.use） */
  build: number;
  /** 首帧 app.render()：光栅化 10k 个 mark */
  firstPaint: number;
  /** 10k → 10.01k，只新建 10 个节点 */
  append: number;
  /** key 不变、值全变，全量重算几何 */
  recompute: number;
  /** 清空 */
  clear: number;
  /** 首帧后 marks 层的节点数 */
  nodes: number;
  /** 只有 keep 那一轮有：恢复后的节点数 + 画布不透明像素 */
  restored?: { nodes: number; inked: number };
}

/** 跑一遍完整场景；`keep` 为 true 时把画布留在页面上，方便肉眼确认真的画出来了。 */
function runOnce(stage: HTMLElement, keep: boolean): Sample {
  const host = document.createElement('div');
  host.className = 'canvas-box';
  host.style.width = `${WIDTH}px`;
  host.style.height = `${HEIGHT}px`;
  stage.append(host);

  const app = new App({ width: WIDTH, height: HEIGHT });
  app.mount(host);
  const data = rowsOf(TOTAL);

  const t0 = performance.now();
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.i,
    channels: {
      x: { field: 'i', scale: (domain) => linearScale({ domain: domainRange(domain), range: [0, PLOT.width] }) },
      y: { field: 'v', scale: () => linearScale({ domain: [0, 100], range: [PLOT.height, 0] }) },
    },
    coord: cartesian(PLOT),
    markType: 'point',
    marks: [createPointMark({ r: 2, fill: '#5b8ff9' })],
    performance: { maxParked: 4000 },
  });
  app.use(chart);
  const t1 = performance.now();

  app.render();
  const t2 = performance.now();
  const nodes = (app.getLayer(CHART_LAYERS.marks) as Layer).getQueue().length;

  chart.setData(data.concat(rowsOf(10, TOTAL))).render();
  app.render();
  const t3 = performance.now();

  chart.setData(rowsOf(TOTAL + 10, 0, 3)).render();
  app.render();
  const t4 = performance.now();

  chart.setData([]).render();
  app.render();
  const t5 = performance.now();

  // 最后一轮要把画布还原成有数据的样子，否则留在页面上的是一块空白画布：
  // 上面刚跑完 clear，人看到的“没画出来”和真实状态（画得出来）对不上。这一步不计时。
  let restored: { nodes: number; inked: number } | undefined;
  if (keep) {
    chart.setData(data).render();
    app.render();
    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    restored = { nodes: layer.getQueue().length, inked: inkedPixels(host) };
  } else {
    // App 没有 destroy：摘掉 DOM，让这一轮的对象随作用域释放
    host.remove();
  }

  return { build: t1 - t0, firstPaint: t2 - t1, append: t3 - t2, recompute: t4 - t3, clear: t5 - t4, nodes, restored };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const envEl = document.getElementById('env') as HTMLPreElement;
const tbody = document.querySelector('#result tbody') as HTMLTableSectionElement;
const stage = document.getElementById('stage') as HTMLElement;

const samples: Sample[] = [];
for (let run = 0; run < RUNS; run += 1) samples.push(runOnce(stage, run === RUNS - 1));

const fields = ['build', 'firstPaint', 'append', 'recompute', 'clear'] as const;
const medians = Object.fromEntries(fields.map((field) => [field, median(samples.map((sample) => sample[field]))])) as Record<(typeof fields)[number], number>;
const last = samples[samples.length - 1];

function row(label: string, values: number[], nodes: string, className = ''): HTMLTableRowElement {
  const tr = document.createElement('tr');
  if (className) tr.className = className;
  for (const content of [label, ...values.map((value) => `${value.toFixed(2)}ms`), nodes]) {
    const td = document.createElement('td');
    td.textContent = content;
    tr.append(td);
  }
  return tr;
}

samples.forEach((sample, index) =>
  tbody.append(
    row(
      `第 ${index + 1} 次`,
      fields.map((field) => sample[field]),
      String(sample.nodes),
    ),
  ),
);
tbody.append(
  row(
    '中位数',
    fields.map((field) => medians[field]),
    String(last.nodes),
    'median',
  ),
);

envEl.textContent = [`画布：canvas 2D · ${WIDTH}×${HEIGHT} · devicePixelRatio=${window.devicePixelRatio}`, `环境：${navigator.userAgent.replace(/^Mozilla\/5\.0\s*/, '').slice(0, 96)}`, `数据：${TOTAL} 行 → 增量到 ${TOTAL + 10} → 全量重算 → 清空；每场景 ${RUNS} 次`, `自检：最后一轮恢复后节点 ${last.restored?.nodes ?? 0}，画布不透明像素 ${last.restored?.inked ?? 0}`].join('\n');

// 给外部核对（截图 / 断言）留一个钩子
(globalThis as unknown as { __chartPerf: unknown }).__chartPerf = { samples, medians, total: TOTAL, runs: RUNS, done: true };
