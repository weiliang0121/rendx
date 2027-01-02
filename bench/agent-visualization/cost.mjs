// 从仓库根目录执行 pnpm build，再运行 node bench/agent-visualization/cost.mjs。
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import process from 'node:process';
import { gzipSync } from 'node:zlib';

import { buildSync, version } from 'esbuild';
import { chromium } from 'playwright';

import { chartPatchSchema, chartRequestSchema, chartStreamEventSchema, parseChartRequest } from '@weiliang0121/rendx-chart-plugin';

// 对发布入口按组合做 tree shaking，浏览器依赖只计一次。分开打包的结果不能相加。
const app = "export { App } from './packages/engine/dist/main.js';";
const chart = "export { createChartStream } from './packages/chart-plugin/dist/main.js';";
const svg = "export { renderChartSVG } from './packages/chart-plugin/dist/main.js';";
const diagram = "export { renderDiagram } from './packages/diagram/dist/main.js';";
const mini = "export { createMiniChart } from './packages/mini-chart/dist/main.js';";

function bundle(contents, format = 'esm') {
  const stdin = { contents, resolveDir: process.cwd() };
  return buildSync({ stdin, platform: 'browser', format, globalName: format === 'iife' ? 'RendxBench' : undefined, bundle: true, target: 'es2020', minify: true, write: false, logLevel: 'error' }).outputFiles[0];
}

console.log(process.version, cpus()[0].model, 'esbuild', version);
const entries = { app, mini, diagram, chart: app + chart, exportSVG: app + chart + svg, all: app + chart + svg + diagram + mini };
for (const [key, source] of Object.entries(entries)) {
  const bytes = bundle(source).contents;
  console.log(key, 'minified B', bytes.length, 'gzip B', gzipSync(bytes, { level: 9 }).length);
}

const size = { width: 760, height: 280 };
const data = Array.from({ length: 512 }, (_, x) => ({ x, n: (x * 37) % 130 }));
const request = { id: 'orders', key: 'x', data, mark: 'line', channels: { x: { field: 'x', scale: 'linear' }, y: 'n' } };
const reference = { ...request, data: { dataset: 'orders-v1' } };
const datasets = new Map([['orders-v1', data]]);
assert.deepEqual(parseChartRequest(request, { size }), parseChartRequest(reference, { size, datasets }));
// 仅供订单样例使用的两种意图，不能表示任意 ChartRequest。
const orderTool = { type: 'object', properties: { view: { type: 'string', enum: ['daily', 'by_channel'] } }, required: ['view'], additionalProperties: false };
const tokenizer = process.argv.includes('--tokens') ? createRequire(resolve('.local/agent-visualization/tokenizer/package.json'))('js-tiktoken').getEncoding('o200k_base') : null;
for (const [key, value] of Object.entries({ chartRequestSchema, chartPatchSchema, chartStreamEventSchema, orderTool, request, reference })) {
  const json = JSON.stringify(value);
  console.log(key, 'compact JSON B', Buffer.byteLength(json), tokenizer ? 'o200k_base tokens ' + tokenizer.encode(json).length : '');
}

// 同一突发批次的 64 个不同键。三种粒度都只在最后绘制一次，隔离重复提交的成本。
const expected = data.map(({ x, n }) => ({ x, n: x < 64 ? n + 1 : n }));
const sizes = [1, 8, 64];
const inputs = sizes.map((count) => {
  let text = '';
  for (let i = 0; i < 64; i += count) {
    text += JSON.stringify({ op: 'patch', id: request.id, patch: { upsert: expected.slice(i, i + count) } }) + '\n';
  }
  return { count, text, bytes: Buffer.byteLength(text) };
});

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.addScriptTag({ content: bundle(app + chart, 'iife').text });
  console.log('Chromium', browser.version());
  const results = await page.evaluate(
    ({ request, expected, size, inputs }) => {
      const { document, performance, TextEncoder } = globalThis;
      const { App, createChartStream } = globalThis.RendxBench;
      const create = JSON.stringify({ op: 'create', id: request.id, spec: request }) + '\n';
      const finalRows = JSON.stringify(expected);
      function measure(text) {
        const host = document.body.appendChild(document.createElement('div'));
        const app = new App({ ...size, renderer: 'canvas', lazyLayers: true });
        try {
          app.mount(host);
          const stream = createChartStream({
            size,
            onError(error) {
              throw Error(JSON.stringify(error));
            },
          });
          const initial = performance.now();
          stream.write(create);
          app.use(stream.session.chart).render();
          const initialMs = performance.now() - initial;
          const start = performance.now();
          stream.write(text);
          app.render();
          const elapsed = performance.now() - start;
          stream.write('{"op":"done","id":"orders"}\n');
          if (stream.status !== 'done' || JSON.stringify(stream.session.current.spec.data) !== finalRows) throw Error('Unexpected final rows');
          return { initialMs, elapsed };
        } finally {
          app.dispose();
          host.remove();
        }
      }
      const samples = inputs.map(() => []);
      const createTimes = [];
      for (let i = 0; i < 36; i++) {
        for (let j = 0; j < inputs.length; j++) {
          const index = (i + j) % inputs.length;
          const { initialMs, elapsed } = measure(inputs[index].text);
          if (i >= 6) {
            createTimes.push(initialMs);
            samples[index].push(elapsed);
          }
        }
      }
      return [createTimes, ...samples].map((values, index) => {
        const { count, bytes } = inputs[index - 1] ?? { count: 'create', bytes: new TextEncoder().encode(create).length };
        values.sort((a, b) => a - b);
        const percentile = (p) => Number(values[Math.ceil(values.length * p) - 1].toFixed(2));
        return { rowsPerPatch: count, bytes, runs: values.length, p50ms: percentile(0.5), p95ms: percentile(0.95) };
      });
    },
    { request, expected, size, inputs },
  );
  console.table(results);
} finally {
  await browser.close();
}
