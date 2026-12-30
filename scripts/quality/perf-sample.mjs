// 每个样本都在独立进程中运行。基准脚本始终来自当前版本，cwd 指向要测的构建。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = (name) => import(pathToFileURL(resolve('packages', name, 'dist/main.js')));
const { Node, Scene } = await load('engine');
const { bandScale } = await load('chart-plugin');

// 与 bench/scene.bench.ts 共用输入规模。建树和校验不计时。
const scene = new Scene();
for (let i = 0; i < 10000; i++) {
  const node = Node.create('rect', { fill: '#4c8dff', stroke: '#1f3b73' });
  node.shape.from(0, 0, 10, 10);
  node.translate((i % 100) * 12, Math.floor(i / 100) * 12);
  scene.add(node);
}
scene.update();
function queue() {
  scene.setDirty(true);
  return scene.getQueue();
}
const pick = () => scene.pick([1, 601]);
const nodes = queue();
assert.equal(nodes.length, 10000);
assert.equal(pick(), nodes[5000]);

// bench/chart.bench.ts 的标度映射，按每万次映射计。
const domain = Array.from({ length: 10000 }, (_, i) => 'c' + i);
const scale = bandScale({ domain, range: [0, 900], paddingInner: 0.2 });
function band() {
  let sum = 0;
  for (const key of domain) sum += scale.map(key);
  return sum;
}
assert.equal(Math.round(band()), 4500000);

// 计时窗口控制采样成本，不参与判定。每次至少执行一次。
function measure(run, duration) {
  const start = performance.now();
  let count = 0;
  let elapsed;
  do {
    run();
    count++;
    elapsed = performance.now() - start;
  } while (elapsed < duration);
  return elapsed / count;
}

function sample(run) {
  measure(run, 120);
  return measure(run, 200);
}
console.log(JSON.stringify({ queue: sample(queue), pick: sample(pick), band: sample(band) }));
