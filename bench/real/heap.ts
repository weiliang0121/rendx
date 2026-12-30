import { cdp } from 'vitest/browser';

/** Chromium 主动 GC 后的 JS 堆使用量（字节），包含测试框架，不含 GPU 等进程内存。 */
export async function sampleHeap() {
  const session = cdp();
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize } = await session.send('Runtime.getHeapUsage');
  return usedSize;
}
