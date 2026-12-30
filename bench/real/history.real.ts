/** pnpm bench:real history */
import { it } from 'vitest';
import { App, Node } from '@weiliang0121/rendx-engine';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import { historyPlugin } from '@weiliang0121/rendx-history-plugin';

import { sampleHeap } from './heap';

const STEPS = 20;
const RUNS = 3;
const block = createNode(({ group }) => {
  const rect = Node.create('rect', { fill: 'steelblue' });
  rect.shape.from(0, 0, 12, 12);
  group.add(rect);
});

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return (values[middle] + values[values.length - 1 - middle]) / 2;
}

function time(values: number[]) {
  // 浏览器时钟分辨率有限，过短的调用只能给出量级。
  const ms = median(values).toFixed(1);
  return ms === '0.0' ? '<0.1' : ms;
}

async function measure(count: number, mode: 'push' | 'record') {
  const record: number[] = [];
  const undo: number[] = [];
  const redo: number[] = [];
  const dispose: number[] = [];
  const growth: number[] = [];

  // 首轮预热。每轮新建场景，保留全部历史直到销毁。
  for (let run = 0; run <= RUNS; run++) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = new App({ renderer: 'canvas', width: 960, height: 540 });
    const graph = graphPlugin();
    const history = historyPlugin();
    const move = (x: number) => graph.get('n0')!.update({ x });

    // 在计时外核对所有元素与渲染队列，兼容快照恢复后节点身份改变。
    function check(step: number) {
      const queue = app.scene.getQueue();
      if (graph.count !== count || queue.length !== count) throw new Error('图元素或绘制节点数量不符');
      for (let i = 0; i < count; i++) {
        const element = graph.get('n' + i)!;
        const x = i === 0 ? step : (i % 50) * 18;
        const y = Math.floor(i / 50) * 22;
        const [wx, wy] = queue[i].localToWorld([0, 0]);
        if (queue[i].parent !== element.group || element.data.x !== x || element.data.y !== y || wx !== x || wy !== y) throw new Error(`${mode} 第 ${step} 步 n${i} 的位置或顺序不符`);
      }
    }

    try {
      app.mount(host).use(graph).use(history);
      graph.register('block', block);
      graph.batch(() => {
        for (let i = 0; i < count; i++) graph.add('block', { id: 'n' + i, x: (i % 50) * 18, y: Math.floor(i / 50) * 22 });
      });
      app.render();
      check(0);
      const before = await sampleHeap();
      for (let from = 0; from < STEPS; from++) {
        const to = from + 1;
        // 只计保存历史的耗时，快照在移动前保存，操作在移动后记录。
        if (mode === 'record') move(to);
        const start = performance.now();
        if (mode === 'push') history.push();
        else if (!history.record({ undo: () => move(from), redo: () => move(to) })) throw new Error('位移记录失败');
        if (run) record.push(performance.now() - start);
        if (mode === 'push') move(to);
        app.render();
        check(to);
      }
      const after = await sampleHeap();
      if (run) growth.push((after - before) / (1024 * 1024));

      for (const action of ['undo', 'redo'] as const) {
        for (let i = 1; i <= STEPS; i++) {
          const start = performance.now();
          const ok = history[action]();
          if (run) (action === 'undo' ? undo : redo).push(performance.now() - start);
          const step = action === 'undo' ? STEPS - i : i;
          if (!ok || history.undoCount !== step || history.redoCount !== STEPS - step) throw new Error(`${mode} ${action} 第 ${i} 次历史栈不符`);
          check(step);
        }
      }
    } finally {
      const start = performance.now();
      app.dispose();
      if (run) dispose.push(performance.now() - start);
      host.remove();
    }
    if (history.canUndo || history.canRedo || graph.count || host.childElementCount) throw new Error('销毁后仍有历史、图元素或挂载节点');
  }

  console.log(`[bench:real] canvas · ${count} elements · ${STEPS} steps × ${RUNS} · median · JS 堆增量 ${median(growth).toFixed(3)} MiB · ${mode} ${time(record)} ms · undo ${time(undo)} ms · redo ${time(redo)} ms · dispose ${time(dispose)} ms`);
}

it.each([200, 1000])(
  '移动一个图元素，比较快照与操作记录（共 %i 个）',
  async (count) => {
    await measure(count, 'push');
    await measure(count, 'record');
  },
  60_000,
);
