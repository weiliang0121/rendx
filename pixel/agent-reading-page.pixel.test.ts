import { expect, it } from 'vitest';

import page from '../playground/agent/reading.html?raw';
import { studyOrder } from '../playground/agent/src/reading-order';
import { READING_VERSION } from '../playground/agent/src/reading-results';
import { PRACTICE_TASK, READING_TASKS } from '../playground/agent/src/reading-tasks';

async function mount(query: string) {
  const frame = document.createElement('iframe');
  frame.width = '1100';
  frame.height = '900';
  const requests: string[] = [];
  Object.assign(frame, {
    respond: (url: string) => {
      requests.push(url);
      return Promise.resolve(Response.error());
    },
  });
  // srcdoc 无法把 about:srcdoc 改成页面地址，用 base 记录实际写入的 URL。
  frame.srcdoc = page.replace(
    '<script src="../theme-boot.js"></script>',
    `<base href="/playground/agent/reading.html?${query}"><script>
      window.fetch = frameElement.respond;
      window.__vitest_browser_runner__ = parent.__vitest_browser_runner__;
      history.replaceState = (_, title, url) => document.querySelector('base').href = url;
      HTMLAnchorElement.prototype.click = function () { frameElement.dataset.download = this.download };
    </script>`,
  );
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const visible = () => expect.poll(() => !get('trial').hidden && get('trial').style.visibility === 'visible').toBe(true);
  const key = (n: number, repeat = false) => doc.dispatchEvent(new KeyboardEvent('keydown', { key: String(n + 1), repeat }));
  const toggle = (mode: string) =>
    get('compare')
      .querySelector<HTMLButtonElement>('[data-mode=' + mode + ']')!
      .click();
  return { frame, doc, get, visible, key, requests, toggle };
}

it('练习不计分，暂停后继续同题，九题结束才显示得分与同题对照', async ({ onTestFinished }) => {
  const { frame, doc, get, visible, key, requests, toggle } = await mount('group=3');
  onTestFinished(() => frame.remove());
  await visible();
  expect(get('group').textContent).toBe('第 3 组');
  expect(get('review').hidden).toBe(true);
  expect(get('skip').hidden).toBe(true);
  expect(get('pause').hidden).toBe(true);
  key(PRACTICE_TASK.correct);
  expect(get('notice').textContent).toBe(PRACTICE_TASK.explanation);
  const order = studyOrder(3);
  for (const [i, { task, mode }] of order.entries()) {
    get('continue').click();
    await visible();
    expect(get('progress').getAttribute('aria-valuenow')).toBe(String(i));
    expect(get('question').textContent).toBe(task.question);
    expect(get('results').hidden).toBe(true);
    expect(get('review').hidden).toBe(true);
    expect(get('figure').querySelectorAll('.reading-lead')).toHaveLength(mode === 'adaptive' ? 1 : 0);
    if (i === 0 || i === 1) {
      if (i === 0) get('pause').click();
      else frame.contentWindow!.dispatchEvent(new Event('blur'));
      expect(get('trial').hidden).toBe(true);
      expect(get('figure').childElementCount).toBe(0);
      key(0);
      expect(get('notice').textContent).toBe('已暂停');
      get('continue').click();
      await visible();
      expect(get('question').textContent).toBe(task.question);
    }
    key(task.correct, true);
    expect(get('trial').hidden).toBe(false);
    if (i === 2) get('skip').click();
    else if (i === 3) key((task.correct + 1) % 4);
    else get('choices').querySelectorAll('button')[task.correct].click();
    if (i < 8) {
      expect(get('notice').textContent).toBe(i === 2 ? '本题已跳过' : '答案已记录');
      expect(get('reason').textContent).toBe('');
    }
  }
  expect(get('results').hidden).toBe(false);
  expect(get('review').hidden).toBe(false);
  get('download').click();
  expect(frame.dataset.download).toMatch(new RegExp('^rendx-reading-v' + READING_VERSION + '-3-[a-f0-9]{8}\\.json$'));
  expect(get('summary').textContent).toContain('跳过 1 题，2 题计时中断');
  expect(get('score').textContent).toBe('答对 7 / 9 题');
  const rows = Array.from(get('stats').querySelectorAll('tr'));
  expect(rows).toHaveLength(3);
  expect(rows.reduce((n, row) => n + Number(row.cells[2].textContent), 0)).toBe(5);
  expect(get('reason').textContent).toBe(order[2].task.explanation);
  const select = get('review-question') as HTMLSelectElement;
  select.selectedIndex = 0;
  select.dispatchEvent(new Event('change'));
  expect(get('reason').textContent).toBe(order[0].task.explanation);
  const host = get('comparison');
  toggle('plain');
  expect(host.querySelector('[data-chart-focus]')).toBeNull();
  expect(host.querySelector('.reading-lead')).toBeNull();
  toggle('annotated');
  expect(host.querySelector('[data-chart-focus]')).not.toBeNull();
  expect(host.querySelectorAll('[role=listbox]')).toHaveLength(1);
  toggle('adaptive');
  expect(host.querySelector('.reading-amount')).not.toBeNull();
  expect(host.querySelector('[role=listbox]')).toBeNull();
  expect(get('score').textContent).toBe('答对 7 / 9 题');
  frame.width = '320';
  await expect.poll(() => doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  expect(requests).toEqual([]);
});

it('组号越界时不开始计时，不静默替换组号', async ({ onTestFinished }) => {
  const { frame, get } = await mount('group=7');
  onTestFinished(() => frame.remove());
  await expect.poll(() => get('status').textContent).toBe('组号无效');
  expect(get('trial').hidden).toBe(true);
  expect(get('continue').textContent).toBe('随机分组');
});

it('预览直达第 8 题标注图，切题保留呈现方式并同步网址，不进入答题和判分流程', async ({ onTestFinished }) => {
  const { frame, doc, get, requests, key, toggle } = await mount('review=8');
  onTestFinished(() => frame.remove());
  const select = get('review-question') as HTMLSelectElement;
  const host = get('comparison');
  const query = () => new URL(doc.baseURI).search;
  await expect.poll(() => get('review-title').textContent).toBe(READING_TASKS[7].question);
  expect(get('review').hidden).toBe(false);
  expect(get('group').textContent).toContain('仅预览');
  expect(select.options).toHaveLength(READING_TASKS.length);
  expect(select.value).toBe('8');
  const layout = doc.querySelector<HTMLAnchorElement>('.review-head a')!;
  expect(layout.href).toContain('annotations.html?sample=energy');
  expect(host.querySelector('[data-chart-focus]')).not.toBeNull();
  expect(host.querySelector('.reading-lead')).toBeNull();
  toggle('plain');
  expect(host.querySelector('[data-chart-focus]')).toBeNull();
  expect(query()).toBe('?review=8&mode=plain');
  select.value = '1';
  select.dispatchEvent(new Event('change'));
  expect(get('review-title').textContent).toBe(READING_TASKS[0].question);
  expect(host.querySelector('[data-chart-focus]')).toBeNull();
  expect(query()).toBe('?review=1&mode=plain');
  expect(layout.href).toContain('annotations.html?sample=museum');
  toggle('adaptive');
  expect(host.querySelector('.reading-amount')).not.toBeNull();
  expect(query()).toBe('?review=1&mode=adaptive');
  toggle('annotated');
  expect(query()).toBe('?review=1');
  key(0);
  frame.contentWindow!.dispatchEvent(new Event('blur'));
  frame.contentWindow!.dispatchEvent(new Event('rendx:theme'));
  expect(host.querySelectorAll('[role=listbox]')).toHaveLength(1);
  expect(get('review-title').textContent).toBe(READING_TASKS[0].question);
  for (const id of ['intro', 'policy', 'progress', 'trial', 'break', 'results']) expect(get(id).hidden).toBe(true);
  for (const id of ['answers', 'reason', 'original', 'score', 'stats', 'choices']) expect(get(id).textContent).toBe('');
  expect(get('download').onclick).toBeNull();
  frame.width = '320';
  await expect.poll(() => doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  expect(requests).toEqual([]);
});

it.for(['plain', 'adaptive'])('预览链接可指定 %s 呈现', async (mode, { onTestFinished }) => {
  const { frame, get } = await mount('review=1&mode=' + mode);
  onTestFinished(() => frame.remove());
  await expect.poll(() => get('compare').querySelector<HTMLButtonElement>('[aria-pressed=true]')?.dataset.mode).toBe(mode);
  expect(get('comparison').querySelectorAll('.reading-amount')).toHaveLength(mode === 'adaptive' ? 1 : 0);
});

it('预览参数无效时仍停留在预览，回到第 1 题标注图', async ({ onTestFinished }) => {
  const { frame, doc, get } = await mount('review=10&mode=unknown');
  onTestFinished(() => frame.remove());
  await expect.poll(() => get('review-title').textContent).toBe(READING_TASKS[0].question);
  expect(new URL(doc.baseURI).search).toBe('?review=1');
  expect(get('comparison').querySelector('[data-chart-focus]')).not.toBeNull();
  expect(get('trial').hidden).toBe(true);
});
