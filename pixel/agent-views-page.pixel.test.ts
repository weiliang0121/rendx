import { expect, it } from 'vitest';

import page from '../playground/agent/views.html?raw';

it('多视图同步日期、分流比例和主题，切换时丢弃迟到的模块，窄屏重排并导出当前结果', async ({ onTestFinished }) => {
  const frame = document.createElement('iframe');
  frame.width = '980';
  frame.height = '1080';
  const downloads: Blob[] = [];
  Object.assign(frame, { downloads });
  frame.srcdoc = page.replace(
    '<script src="../theme-boot.js"></script>',
    `<base href="/playground/agent/"><script>
      window.__vitest_browser_runner__ = parent.__vitest_browser_runner__;
      window.__rendxAppearance = { dark: false, appearance: 'light' };
      HTMLAnchorElement.prototype.click = () => {};
      URL.createObjectURL = blob => { frameElement.downloads.push(blob); return 'blob:preview'; };
    </script>`,
  );
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  onTestFinished(() => frame.remove());
  await loaded;
  const doc = frame.contentDocument!;
  const get = (selector: string) => doc.querySelector<HTMLElement>(selector)!;
  const route = get('#route');
  const press = (element: HTMLElement, key: string) => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  const flow = () => get('button[data-mode=diagram]').click();
  const dispatch = () => get('button[data-mode=dispatch]').click();
  await expect.poll(() => get('#total')?.textContent).toBe('764');
  const mini = get('#app-chart svg');
  const canvas = get('#plot canvas');
  expect(get('#app-total').textContent).toBe('443');
  get('[data-period=weekend]').click();
  expect(get('#total').textContent).toBe('232');
  expect(get('#app-total').textContent).toBe('125');
  expect(get('#web-total').textContent).toBe('107');
  const slider = get('[role=slider]');
  press(slider, 'ArrowUp');
  expect(slider.getAttribute('aria-valuenow')).toBe('61');
  get('#save-route').click();
  flow();
  dispatch();
  expect(slider.isConnected).toBe(false);
  expect(get('[role=slider]').getAttribute('aria-valuenow')).toBe('61');
  flow();
  // 首次按需加载包含 Mermaid 解析器，等待模块就绪。加载失败时显示页面给出的原因。
  await expect.poll(() => route.querySelector('svg')?.textContent ?? get('#hint').textContent, { timeout: 5000 }).toContain('142 单 · 61%');
  expect(route.childElementCount).toBe(1);
  expect(get('[role=slider]')).toBeNull();
  const old = get('#route svg');
  frame.contentWindow!.dispatchEvent(new CustomEvent('rendx:theme', { detail: { dark: true, appearance: 'dark' } }));
  expect(old.isConnected).toBe(false);
  expect(get('#app-chart svg')).toBe(mini);
  expect(get('#plot canvas')).toBe(canvas);
  expect(get('#app-chart svg').outerHTML).toContain('#49d2bd');
  const label = (text: string) =>
    Array.from(route.querySelectorAll('text'))
      .find((node) => node.textContent === text)!
      .getBoundingClientRect();
  expect(label('App').right).toBeLessThan(label('订单汇总').left);
  expect(label('订单汇总').right).toBeLessThan(label('一号仓').left);
  frame.width = '360';
  await expect
    .poll(() => {
      const svg = route.querySelector('svg')!;
      return label('App').bottom < label('订单汇总').top && label('订单汇总').bottom < label('一号仓').top && Number(svg.getAttribute('width')) === route.clientWidth;
    })
    .toBe(true);
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  for (const id of ['chart', 'app', 'web', 'route']) get('#save-' + id).click();
  const exported = await Promise.all(downloads.map((blob) => blob.text()));
  expect(exported).toHaveLength(5);
  for (const svg of exported) expect(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement.localName).toBe('svg');
  expect(exported[0]).toContain('142 单');
  expect(exported[1]).toContain('周六');
  expect(exported[2]).toContain('71 单');
  expect(exported[3]).toContain('52 单');
  expect(exported[4]).toContain('142 单 · 61%');
  const plot = get('[role=listbox]');
  press(plot, 'Home');
  press(plot, 'Enter');
  expect(get('#total').textContent).toBe('78');
  expect(get('#app-share').textContent).toBe('51.3%');
  expect(mini.getAttribute('height')).toBe('12');
  expect(route.textContent).toContain('48 单 · 61%');
  dispatch();
  expect(route.childElementCount).toBe(1);
  expect(get('[role=slider]').getAttribute('aria-valuenow')).toBe('61');
  press(plot, 'Escape');
  expect(get('#total').textContent).toBe('764');
  const observer = (frame.contentWindow as Window & typeof globalThis).ResizeObserver.prototype;
  const observe = observer.observe;
  observer.observe = () => {
    throw new Error('无法监听尺寸');
  };
  flow();
  await expect.poll(() => get('#hint').textContent).toContain('视图加载失败');
  expect(route.childElementCount).toBe(0);
  expect(get('#save-route').hasAttribute('disabled')).toBe(true);
  observer.observe = observe;
  flow();
  await expect.poll(() => route.textContent).toContain('764 单');
  expect(route.childElementCount).toBe(1);
  frame.contentWindow!.dispatchEvent(new Event('pagehide'));
  expect(doc.querySelector('#route svg, #plot canvas, .spark svg')).toBeNull();
});
