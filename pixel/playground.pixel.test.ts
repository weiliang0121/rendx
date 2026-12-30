import { expect, it } from 'vitest';

import brushSource from '../playground/chart/src/charts/brush.js?raw';
import { runExample } from '../playground/shared/src/example/runtime';

it('Playground 刷选示例能拖出区间并在绘图区外清除', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const example = await runExample(brushSource, host);
  try {
    const layers = Array.from(host.querySelectorAll('canvas'));
    const surface = layers.at(-1)!;
    const { left, top } = surface.getBoundingClientRect();
    const fire = (type: string, x: number) => surface.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: left + x, clientY: top + 90, bubbles: true }));
    // 固定读取区间内部的一点。在提示行以外比较，避免把文字变化当成刷选成功。
    const pixels = () => layers.map((layer) => Array.from(layer.getContext('2d')!.getImageData((200 * layer.width) / example.width, (90 * layer.height) / example.height, 1, 1).data));
    const initial = pixels();
    fire('pointerdown', 100);
    fire('pointermove', 300);
    fire('pointerup', 300);
    await expect.poll(pixels, { timeout: 1200 }).not.toEqual(initial);
    fire('pointerdown', 12);
    fire('pointerup', 12);
    await expect.poll(pixels).toEqual(initial);
  } finally {
    example.dispose();
    host.remove();
  }
});
