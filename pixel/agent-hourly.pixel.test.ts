import { expect, it } from 'vitest';

import page from '../playground/agent/hourly.html?raw';
import { HOURLY_PATH } from '../playground/agent/src/hourly-transport';
import { API_PATH } from '../playground/agent/src/protocol';

async function mount(respond: (url: string, init?: RequestInit) => Promise<Response> = async () => Response.json({ model: null })) {
  const frame = document.createElement('iframe');
  frame.width = '1150';
  frame.height = '1100';
  Object.assign(frame, { respond });
  frame.srcdoc = page.replace('<script src="../theme-boot.js"></script>', '<base href="/playground/agent/"><script>window.fetch=frameElement.respond;window.__vitest_browser_runner__=parent.__vitest_browser_runner__</script>');
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const select = (id: string, value: string) => {
    (get(id) as HTMLSelectElement).value = value;
    get(id).dispatchEvent(new Event('change'));
  };
  const click = (selector: string) => doc.querySelector(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const send = (question: string) => {
    (get('question') as HTMLInputElement).value = question;
    get('send').click();
  };
  const targets = () => Array.from(doc.querySelectorAll('[data-target]'), (el) => el.getAttribute('data-target'));
  await expect.poll(() => get('model').dataset.ready).toBeDefined();
  return { frame, doc, get, select, click, send, targets };
}

it('本地模式能选小时、比较、看依据和返回。切换日期对全天问题重新排名', async ({ onTestFinished }) => {
  const { frame, doc, get, select, click, targets } = await mount();
  onTestFinished(() => frame.remove());
  expect(get('model-form').hidden).toBe(true);
  expect(get('scope').textContent).toContain('4,032');
  expect(doc.querySelectorAll('[data-hour]')).toHaveLength(24);
  expect(targets()).toEqual(['9', '14']);
  click('[data-intent="spread"]');
  get('compare').click();
  expect(targets()).toEqual(['8', '9']);
  expect(get('headline').textContent).toContain('高 0.06');
  get('evidence').click();
  expect((get('records') as HTMLDetailsElement).open).toBe(true);
  expect(doc.querySelectorAll('#rows td')).toHaveLength(168);
  click('#tabs button[value="8"]');
  expect(get('records').textContent).toContain('08:55');
  get('back').click();
  expect((get('records') as HTMLDetailsElement).open).toBe(false);
  get('back').click();
  expect(targets()).toEqual(['9']);
  select('day', '2026-06-02');
  expect(targets()).toEqual(['10']);
  expect(get('headline').textContent).toContain('0.555');
  expect((get('back') as HTMLButtonElement).disabled).toBe(true);
  expect(doc.querySelectorAll('#rows td')).toHaveLength(12);
  click('[data-hour="0"]');
  expect((get('compare') as HTMLButtonElement).disabled).toBe(true);
  select('other', '23');
  expect(targets()).toEqual(['0', '23']);
  select('day', 'all');
  expect(targets()).toEqual(['0', '23']);
});

it('离群读数带测量时间，切到无离群的一天会清除选区，键盘和窄屏仍能浏览', async ({ onTestFinished }) => {
  const { frame, doc, get, select, click, targets } = await mount();
  onTestFinished(() => frame.remove());
  click('[data-intent="outliers"]');
  expect(targets()).toEqual(['18']);
  expect(get('timestamps').textContent).toContain('06-04 18:45 · 5.46 ℃');
  expect(doc.querySelectorAll('td[data-outlier]')).toHaveLength(3);
  select('day', '2026-06-01');
  expect(targets()).toEqual([]);
  expect(get('basis').hidden).toBe(true);
  expect(doc.querySelectorAll('#plot circle')).toHaveLength(0);
  for (const key of ['ArrowRight', 'Enter']) get('plot').dispatchEvent(new KeyboardEvent('keydown', { key }));
  expect(targets()).toEqual(['1']);
  frame.width = '320';
  await expect.poll(() => doc.querySelector('#plot svg')?.getAttribute('width')).toBe('720');
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  expect(get('sheet').scrollWidth).toBeGreaterThan(get('sheet').clientWidth);
});

it('模型追问只收到当前日期、选区和问题。澄清和过期响应均不替换用户选择', async ({ onTestFinished }) => {
  let finish!: (reply: Response) => void;
  let signal: AbortSignal | null | undefined;
  const requests: unknown[] = [];
  const { frame, get, click, select, send, targets } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'mock' });
    expect(url).toBe(HOURLY_PATH);
    requests.push(JSON.parse(String(init?.body)));
    if (requests.length === 1) return Response.json({ plan: { intent: 'compare' } });
    if (requests.length === 2) return Response.json({ question: '单看温度无法判断原因。' });
    signal = init?.signal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  onTestFinished(() => frame.remove());
  click('[data-hour="9"]');
  send('和前一小时比呢？');
  await expect.poll(targets).toEqual(['8', '9']);
  expect(get('cancel').hidden).toBe(true);
  send('是门没关好吗？');
  await expect.poll(() => get('feedback').textContent).toContain('无法判断');
  expect(targets()).toEqual(['8', '9']);
  expect(requests).toEqual([
    { question: '和前一小时比呢？', context: { day: 'all', intent: 'explain', hour: 9 } },
    { question: '是门没关好吗？', context: { day: 'all', intent: 'compare', hour: 9, other: 8 } },
  ]);
  send('哪个小时波动最大？');
  expect(get('send').hidden).toBe(true);
  select('day', '2026-06-02');
  expect(signal?.aborted).toBe(true);
  finish(Response.json({ plan: { intent: 'spread' } }));
  await new Promise((r) => setTimeout(r, 20));
  expect(targets()).toEqual(['8', '9']);
  expect(get('asked').hidden).toBe(true);
});

it('按小时找规律，换图保留日期、区间和读数，核对依据后回到原来一段', async ({ onTestFinished }) => {
  const { frame, get, click, doc, select, targets } = await mount();
  onTestFinished(() => frame.remove());
  get('discover').click();
  expect(targets()).toEqual(['18']);
  expect(get('detail').textContent).toContain('06-11 18:55');
  click('[data-pattern=recurring]');
  expect(targets()).toEqual(['13']);
  expect(doc.querySelectorAll('#dates button:enabled')).toHaveLength(5);
  expect(doc.querySelectorAll('#dates [data-match]')).toHaveLength(15);
  get('later').click();
  const title = get('trace-title').textContent;
  expect(title).toContain('2026-06-03');
  const columns = () => Array.from(doc.querySelectorAll('#trace [data-slot]'), (e) => e.getAttribute('data-slot'));
  for (const mark of ['line', 'bar', 'area']) {
    click('[data-mark=' + mark + ']');
    expect(get('trace-title').textContent).toBe(title);
    expect(columns()).toEqual(['8', '9', '10']);
    expect(doc.querySelector('#trace [data-boundary]')?.getAttribute('data-boundary')).toBe('4.54');
  }
  get('evidence').click();
  expect(doc.querySelectorAll('#rows td[data-trace]')).toHaveLength(3);
  expect(doc.querySelector('td[data-trace]')?.parentElement?.firstElementChild?.textContent).toBe('2026-06-03');
  get('back').click();
  expect(get('trace-title').textContent).toBe(title);
  select('pattern-hour', '13');
  select('pattern-side', 'low');
  expect(columns()).toEqual(['1', '2', '3']);
  expect(get('headline').textContent).toContain('重复偏低');
  click('[data-hour="9"]');
  expect(get('review').hidden).toBe(true);
  expect(columns()).toHaveLength(0);
  expect(get('headline').textContent).toContain('没有符合条件');
  select('day', '2026-06-02');
  expect(get('detail').textContent).toContain('至少需要 3 天');
});

it('模型切换明细图时只传已选的模式、小时和方向，不传日期明细，窄屏不撑开外层', async ({ onTestFinished }) => {
  const requests: unknown[] = [];
  const { frame, get, doc, select, send, click } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'mock' });
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ plan: { intent: 'sustained', hour: 13, side: 'low', mark: 'bar' } });
  });
  onTestFinished(() => frame.remove());
  get('discover').click();
  click('[data-pattern=sustained]');
  select('pattern-side', 'low');
  select('pattern-hour', '13');
  get('later').click();
  const title = get('trace-title').textContent;
  send('换成柱形图');
  await expect.poll(() => doc.querySelector('[data-mark=bar]')?.getAttribute('aria-pressed')).toBe('true');
  expect(requests).toEqual([{ question: '换成柱形图', context: { day: 'all', intent: 'sustained', hour: 13, side: 'low', mark: 'line' } }]);
  expect(get('trace-title').textContent).toBe(title);
  frame.width = '320';
  await expect.poll(() => doc.querySelector('#trace svg')?.getAttribute('width')).toBe('560');
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
});
