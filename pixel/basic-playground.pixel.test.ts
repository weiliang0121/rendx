import { expect, it } from 'vitest';

import { findBasicExample } from '../playground/basic/src/registry';
import { runExample } from '../playground/shared/src/example/runtime';

it('Canvas 局部重绘示例在同一张画布上切换模式，显示清除范围并保留画面', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  host.style.cssText = 'width:560px; height:340px';
  const example = await runExample(findBasicExample('dirty-regions')!.code, host);
  try {
    const canvas = host.querySelector('canvas')!;
    const report = () => host.querySelector('output')!.textContent!;
    const click = (selector: string) => host.querySelector<HTMLElement>(selector)!.click();
    const full = (canvas.width * canvas.height).toLocaleString();
    const initial = canvas.toDataURL();
    click('[data-one]');
    expect(report()).toContain('清除 1 处');
    expect(report()).not.toContain(full);
    const single = canvas.toDataURL();
    expect(single).not.toBe(initial);
    click('[data-two]');
    expect(report()).toContain('清除 2 处');
    const both = canvas.toDataURL();
    expect(both).not.toBe(single);
    click('input');
    expect(canvas.toDataURL()).toBe(both);
    click('[data-two]');
    expect(report()).toContain(full);
    expect(canvas.toDataURL()).toBe(single);
    click('input');
    click('[data-all]');
    expect(report()).toContain(full);
    expect(canvas.toDataURL()).not.toBe(single);
    host.style.width = '250px';
    await expect.poll(() => canvas.clientWidth).toBeLessThanOrEqual(250);
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  } finally {
    example.dispose();
    host.remove();
  }
});
