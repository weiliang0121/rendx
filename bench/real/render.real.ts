/**
 * 真实后端的整帧与命中基准（Chromium）：`pnpm bench:real`。
 *
 * `pnpm bench` 用的是空渲染器，量的是引擎自己的开销；光栅化、`Path2D` 解析、
 * SVG 的 DOM 写入都不在里面。这里量的是「一帧到底多久」。
 * 数字受机器与 GPU 影响，只看同一台机器上的前后对比。
 *
 * 每个整帧用例先把层标脏再 `render()`：量的是「这一层整帧重画」的成本。
 */
import { afterAll, it } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';

const W = 1200;
const H = 800;

const rows: { name: string; 'mean (ms)': string; 'p75 (ms)': string; runs: number }[] = [];

/** 预热后连续跑满 ~400ms，报均值与 p75 */
function measure(name: string, fn: () => void) {
  for (let i = 0; i < 5; i++) fn();
  const samples: number[] = [];
  const end = performance.now() + 400;
  while (performance.now() < end || samples.length < 10) {
    const t = performance.now();
    fn();
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  rows.push({ name, 'mean (ms)': mean.toFixed(3), 'p75 (ms)': samples[Math.floor(samples.length * 0.75)].toFixed(3), runs: samples.length });
}

function mount(renderer: 'canvas' | 'svg') {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ width: W, height: H, renderer });
  app.mount(host);
  return app;
}

/** 均匀铺满画布的 n 个节点 */
function fill(app: App, n: number, make: (x: number, y: number) => Node) {
  const cols = Math.ceil(Math.sqrt((n * W) / H));
  const step = W / cols;
  for (let i = 0; i < n; i++) app.scene.add(make((i % cols) * step, Math.floor(i / cols) * step));
  app.render();
  return app;
}

const rectNode = (x: number, y: number) => {
  const node = Node.create('rect', { fill: '#4e79a7', stroke: '#1f2d3d', strokeWidth: 1 });
  node.shape.from(x, y, 8, 8);
  return node;
};

const pathNode = (x: number, y: number) => {
  const node = Node.create('path', { fill: '#e15759', stroke: '#1f2d3d', strokeWidth: 1 });
  node.shape.from(`M${x} ${y}l8 0l0 8l-4 3l-4 -3Z`);
  return node;
};

const clippedPathNode = (x: number, y: number) => {
  const node = pathNode(x, y);
  node.attrs.clip({ id: 'plot', path: `M0 0H${W}V${H}H0Z` });
  return node;
};

function frame(app: App) {
  app.getLayer('default')!.setDirty(true);
  app.render();
}

afterAll(() => {
  // 逐行 log：浏览器模式下 console.table 不会转发回终端
  for (const row of rows) console.log(`[bench:real] ${row.name.padEnd(36)} mean ${row['mean (ms)'].padStart(8)} ms   p75 ${row['p75 (ms)'].padStart(8)} ms   (${row.runs} runs)`);
});

it('canvas 整帧', () => {
  const rects = fill(mount('canvas'), 5000, rectNode);
  measure('canvas · 5k rect 整帧', () => frame(rects));
  rects.dispose();

  const paths = fill(mount('canvas'), 5000, pathNode);
  measure('canvas · 5k path 整帧', () => frame(paths));
  paths.dispose();

  const clipped = fill(mount('canvas'), 5000, clippedPathNode);
  measure('canvas · 5k path + 共用裁剪 整帧', () => frame(clipped));
  clipped.dispose();
});

it('svg 整帧', () => {
  const rects = fill(mount('svg'), 2000, rectNode);
  measure('svg · 2k rect 整帧（场景不变）', () => frame(rects));
  rects.dispose();

  const paths = fill(mount('svg'), 2000, pathNode);
  measure('svg · 2k path 整帧（场景不变）', () => frame(paths));
  paths.dispose();
});

it('命中检测', () => {
  const app = fill(mount('canvas'), 5000, pathNode);
  let hits = 0;
  measure('pick · 5k path 未命中（扫完队列）', () => {
    if (app.scene.pick([W - 0.5, H - 0.5])) hits++;
  });
  measure('pick · 5k path 命中最底下的节点', () => {
    if (app.scene.pick([4, 4])) hits++;
  });
  if (hits === 0) throw new Error('命中用例一次都没命中，基准没在量它声称的东西');
  app.dispose();
});
