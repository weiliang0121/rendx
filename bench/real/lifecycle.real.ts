import { it } from 'vitest';
import { cdp } from 'vitest/browser';
import { App, Node } from '@weiliang0121/rendx-engine';

const COUNT = 2000;

// 弱引用用来区分场景节点与测试框架自身的堆开销。单独的函数避免局部变量留到下一次 GC。
function populate(app: App) {
  const refs = [];
  for (let i = 0; i < COUNT; i++) {
    const rect = Node.create('rect', { fill: '#2680eb' });
    rect.shape.from((i % 50) * 10, Math.floor(i / 50) * 10, 8, 8);
    app.scene.add(rect);
    refs.push(new WeakRef(rect));
  }
  const layer = app.getLayer('default')!;
  layer.spatialIndex = true;
  layer.dirtyRect = true;
  app.render();
  // 保留待重绘的节点，再建拾取索引。清场时两份缓存都应释放。
  const first = layer.getQueue()[0];
  first.translate(1, 0).update();
  if (app.scene.pick([4, 4]) !== first) throw new Error('Unexpected indexed hit');
  if (app.scene.getQueue().length !== COUNT) throw new Error('Unexpected scene size');
  return refs;
}

async function sample() {
  const session = cdp();
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize } = await session.send('Runtime.getHeapUsage');
  return usedSize;
}

const mib = (bytes: number) => (bytes / (1024 * 1024)).toFixed(2);

it.each(['canvas', 'svg'] as const)('%s 渲染和清场后的节点与 JS 堆', async (renderer) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ renderer, width: 500, height: 400 });
  app.mount(host);
  try {
    const empty = await sample();
    const refs = populate(app);
    const rendered = await sample();
    app.clear();
    const cleared = await sample();
    const retained = refs.filter((ref) => ref.deref() !== undefined).length;
    if (renderer === 'svg' && host.querySelector('svg rect')) throw new Error('清场后仍有矩形');
    console.log(`[bench:real] ${renderer} · ${COUNT} rect · JS 堆相对空场景，绘制后 ${mib(rendered - empty)} MiB，清场后 ${mib(cleared - empty)} MiB，仍可达节点 ${retained}/${COUNT}`);
  } finally {
    app.dispose();
    host.remove();
  }
});
