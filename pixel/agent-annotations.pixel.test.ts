import { expect, it } from 'vitest';

import page from '../playground/agent/annotations.html?raw';

async function mount(query = 'sample=dense') {
  const frame = document.createElement('iframe');
  frame.width = '1150';
  frame.height = '1080';
  frame.srcdoc = page.replace('<script src="../theme-boot.js"></script>', '<base href="/playground/agent/?' + query + '"><script>window.__vitest_browser_runner__=parent.__vitest_browser_runner__</script>');
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const set = (id: string, value: string) => {
    const el = get(id) as HTMLSelectElement;
    el.value = value;
    el.dispatchEvent(new Event('change'));
  };
  const mode = (name: string) => doc.querySelector<HTMLButtonElement>('[data-mode=' + name + ']')!.click();
  await expect.poll(() => get('metrics').textContent).toContain('px');
  return { frame, doc, get, set, mode };
}

it('切换原图、原标注和自动布局时共享数据，局部窗口沿用全图的转折', async ({ onTestFinished }) => {
  const { frame, doc, get, mode } = await mount();
  onTestFinished(() => frame.remove());
  const answer = get('answer').textContent;
  expect(answer).toContain('11:00 由升转降');
  expect(get('range').textContent).toBe('10:50 — 11:10');
  expect(get('plot').querySelectorAll('[data-annotation-label]')).toHaveLength(3);
  expect(get('detail').querySelectorAll('[data-annotation-arrow]')).toHaveLength(2);
  mode('legacy');
  expect(get('plot').querySelectorAll('[data-chart-focus]')).toHaveLength(2);
  expect(doc.querySelector('[data-annotation-label]')).toBeNull();
  mode('plain');
  expect(get('answer').textContent).toBe('');
  expect(doc.querySelector('[data-chart-focus]')).toBeNull();
  mode('auto');
  const root = get('plot').querySelector('[role=listbox]')!;
  for (const key of ['Home', 'Enter']) root.dispatchEvent(new KeyboardEvent('keydown', { key }));
  expect(get('range').textContent).toBe('10:00 — 10:20');
  expect(get('detail').querySelector('[data-annotation-label]')).toBeNull();
  expect(get('answer').textContent).toBe(answer);
  expect((get('prev') as HTMLButtonElement).disabled).toBe(true);
  get('next').click();
  expect(get('range').textContent).toBe('10:05 — 10:25');
  get('reset').click();
  expect(get('range').textContent).toBe('10:50 — 11:10');
  get('zoom').click();
  expect(doc.querySelectorAll('[role=listbox]')).toHaveLength(1);
  expect(get('detail').style.getPropertyValue('--annotation-top')).toBe('');
  get('zoom').click();
  expect(doc.querySelectorAll('[role=listbox]')).toHaveLength(2);
  expect(get('detail').querySelectorAll('[data-annotation-label]')).toHaveLength(3);
});

it('窄屏分组柱的外置标签完整可见，恢复宽度后释放上方留白', async ({ onTestFinished }) => {
  const { frame, doc, get, mode, set } = await mount('sample=signed&width=260&mode=legacy');
  onTestFinished(() => frame.remove());
  expect(get('metrics').textContent).toContain('260 px');
  expect(get('metrics').parentElement!.dataset.blocked).toBe('true');
  mode('auto');
  expect(get('metrics').textContent).toContain('外置增高 68 px');
  expect(get('metrics').parentElement!.dataset.blocked).toBe('false');
  expect(get('scale').textContent).toContain('零基线');
  const check = () => {
    const sheet = get('sheet').getBoundingClientRect();
    const labels = get('plot').querySelectorAll('[data-annotation-label] rect');
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      const rect = label.getBoundingClientRect();
      expect(rect.top).toBeGreaterThanOrEqual(sheet.top);
      expect(rect.bottom).toBeLessThanOrEqual(get('plot').getBoundingClientRect().top);
      expect(rect.left).toBeGreaterThanOrEqual(sheet.left);
      expect(rect.right).toBeLessThanOrEqual(sheet.right);
    }
  };
  check();
  set('width', '');
  expect(get('metrics').textContent).toContain('图内标注');
  expect(get('plot').style.getPropertyValue('--annotation-top')).toBe('0px');
  frame.width = '320';
  await expect.poll(() => get('metrics').textContent).toContain('外置增高');
  check();
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(321);
  set('sample', 'recycling');
  expect(get('answer').textContent).toContain('连续下降 3 次');
  expect(get('plot').querySelector('[data-annotation-range]')).not.toBeNull();
  expect(get('detail').querySelector('[data-annotation-gap]')).toBeNull();
});
