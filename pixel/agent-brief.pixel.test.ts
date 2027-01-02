import { expect, it } from 'vitest';

import page from '../playground/agent/brief.html?raw';
import { resolveBrief } from '../playground/agent/src/brief';
import { briefSvg } from '../playground/agent/src/brief-figure';
import { BRIEF_SAMPLES } from '../playground/agent/src/brief-samples';
import { BRIEF_PATH } from '../playground/agent/src/brief-transport';
import { PRESENTATION_PATH } from '../playground/agent/src/presentation-transport';
import { API_PATH } from '../playground/agent/src/protocol';

async function mount(respond: (url: string, init?: RequestInit) => Promise<Response> = async () => Response.json({ model: null }), auto: boolean | 'density' = false) {
  const frame = document.createElement('iframe');
  frame.width = '1150';
  frame.height = '1000';
  Object.assign(frame, { respond });
  frame.srcdoc = page.replace('<script src="../theme-boot.js"></script>', '<base href="/playground/agent/' + (auto === 'density' ? '?mode=density' : auto ? '?mode=auto' : '') + '"><script>window.fetch=frameElement.respond;window.__vitest_browser_runner__=parent.__vitest_browser_runner__</script>');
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
  await expect.poll(() => get('model').dataset.ready).toBeDefined();
  return { frame, doc, get, set };
}

function center(root: ParentNode, selector: string) {
  const box = root.querySelector(selector)!.getBoundingClientRect();
  return box.x + box.width / 2;
}

it('主副图按原表列对齐，首期没有差额，副图读数同步主图选区和表格', async ({ onTestFinished }) => {
  const { frame, doc, get, set } = await mount();
  onTestFinished(() => frame.remove());
  const columns = () => doc.querySelectorAll('[data-brief-index]');
  const selected = () => doc.querySelector('#rows [data-selected]')?.firstElementChild?.textContent;
  const aligned = () => Math.abs(center(doc, '[data-chart-focus=point] circle') - center(doc, '[data-brief-index="10"] rect[rx]'));
  expect(get('model-form').hidden).toBe(true);
  expect(columns()).toHaveLength(11);
  expect(doc.querySelector('#rows tbody td:last-child')?.textContent).toBe('—');
  expect(aligned()).toBeLessThan(1);
  columns()[3]
    .querySelector('rect')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(get('caption').textContent).toContain('188 − 269 = −81 单');
  expect(selected()).toBe('W05');
  const key = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key }));
  key(get('companion'), 'ArrowRight');
  expect(selected()).toBe('W06');
  key(get('companion'), 'Escape');
  expect(selected()).toBeUndefined();
  key(get('plot').querySelector('[role=listbox]')!, 'Enter');
  expect(get('caption').textContent).toContain('没有上期');
  set('mark-type', 'bar');
  expect(aligned()).toBeLessThan(1);
  frame.width = '350';
  await expect.poll(() => Number(get('companion').querySelector('svg')?.getAttribute('width'))).toBeLessThan(350);
  await expect.poll(aligned).toBeLessThan(1);
  set('axis', 'weekStart');
  const dates = get('headline').querySelectorAll('time');
  expect(Array.from(dates, (time) => time.textContent)).toEqual(['2024-12-30', '2025-03-17']);
  for (const date of dates) expect(date.getClientRects()).toHaveLength(1);
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(351);
  set('reading', 'turn');
  expect(get('headline').textContent).toContain('由升转降');
  expect(get('plot').querySelector('[data-chart-span]')).not.toBeNull();
  set('dataset', 'cashflow');
  expect(selected()).toBeUndefined();
  expect(columns()).toHaveLength(8);
  expect(columns()[2].querySelector('title')!.textContent).toContain('0万元');
  expect(get('subtitle').textContent).toContain('收入 − 支出');
  set('metrics', '["cost","income"]');
  expect(get('subtitle').textContent).toContain('支出 − 收入');
  expect(get('headline').textContent).toContain('少 26 万元');
  set('dataset', 'delivery-regions');
  expect(get('headline').textContent).toContain('550 件');
  expect(get('metrics').textContent).not.toContain('平均配送时长');
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(351);
});

it('网页仅传字段与本轮问题，非法计划、澄清、迟到回复保留原有回答', async ({ onTestFinished }) => {
  const requests: RequestInit[] = [];
  const pending: ((response: Response) => void)[] = [];
  const { frame, get, set } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'test' });
    if (url !== BRIEF_PATH || !init) throw new Error('错误路径');
    requests.push(init);
    return new Promise((resolve) => pending.push(resolve));
  });
  onTestFinished(() => frame.remove());
  const ask = () => {
    const question = '哪段连续变化最长？';
    (get('question') as HTMLInputElement).value = question;
    get('send').click();
    expect(JSON.parse(String(requests.at(-1)!.body))).toEqual({ schema: JSON.parse(get('schema').textContent!), question });
    return pending.at(-1)!;
  };
  const plan = { ...JSON.parse(get('plan').textContent!), reading: 'streak' };
  ask()(Response.json({ plan }));
  await expect.poll(() => get('headline').textContent).toContain('连续上升');
  const before = get('headline').textContent;
  for (const body of [{ plan: { ...plan, companion: {} } }, { question: '换一个角度吗？' }, { plan: { ...plan, version: 'wrong' } }]) {
    ask()(Response.json(body));
    await expect.poll(() => get('cancel').hidden).toBe(true);
    expect(get('headline').textContent).toBe(before);
  }
  const respond = ask();
  set('dataset', 'delivery-regions');
  expect(requests.at(-1)!.signal!.aborted).toBe(true);
  respond(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(get('headline').textContent).toContain('550 件');
});

it('单个 SVG 包含对齐的原图与差额图、关键数字和选中算式，无网页控件', () => {
  const [orders] = BRIEF_SAMPLES;
  const report = resolveBrief(orders.dataset, orders.initial);
  const xml = new DOMParser().parseFromString(briefSvg(report, '模拟 <订单> & 周报', true, ['W05']), 'image/svg+xml');
  expect(xml.querySelector('parsererror,button,script,foreignObject')).toBeNull();
  expect(xml.querySelector('desc')!.textContent).toContain('188 − 269 = −81 单');
  expect(xml.documentElement.textContent).toContain('模拟 <订单> & 周报');
  expect(xml.documentElement.textContent).toContain('+246 单');
  expect(xml.querySelectorAll('[data-brief-index]')).toHaveLength(11);
  const point = Number(xml.querySelector('[data-chart-focus=point] circle')!.getAttribute('cx'));
  const bar = xml.querySelector('[data-brief-index="10"] rect[rx]')!;
  expect(Number(bar.getAttribute('x')) + Number(bar.getAttribute('width')) / 2).toBeCloseTo(point, 5);
});

it('按需回答从读数展开单图，切换双图后回到读数会卸载图表并清空旧选区', async ({ onTestFinished }) => {
  const { frame, doc, get, set } = await mount(undefined, true);
  onTestFinished(() => frame.remove());
  const choose = (i: number) => get('examples').querySelectorAll('button')[i].click();
  const count = (selector: string) => doc.querySelectorAll(selector).length;
  expect(get('model-form').hidden).toBe(true);
  expect(get('answer').dataset.format).toBe('number');
  expect(get('amount').textContent).toBe('428单');
  expect(count('#plot *')).toBe(0);
  expect(doc.querySelector('#rows [data-evidence]')?.firstElementChild?.textContent).toBe('W12');
  get('expand').click();
  expect(count('[data-chart-focus]')).toBe(1);
  expect(count('#plot [role=listbox]')).toBe(1);
  expect(get('companion').hidden).toBe(true);
  get('expand').click();
  expect(count('#plot *')).toBe(0);
  choose(1);
  expect(count('#rows [data-evidence]')).toBe(2);
  expect(get('amount').textContent).toBe('+246单');
  choose(3);
  expect(get('answer').dataset.format).toBe('chart');
  expect(count('[data-chart-span]')).toBe(1);
  expect(get('key-values').hidden).toBe(true);
  choose(4);
  expect(count('[data-brief-index]')).toBe(11);
  get('companion').dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
  expect(count('#rows [data-selected]')).toBe(1);
  choose(0);
  expect(count('#plot *, #companion *, #rows [data-selected]')).toBe(0);
  set('dataset', 'cashflow');
  choose(1);
  expect(count('#legend span')).toBe(2);
  expect(count('[data-chart-focus]')).toBe(0);
  choose(2);
  expect(count('[data-chart-focus]')).toBe(2);
  expect(count('[data-brief-index]')).toBe(0);
  frame.width = '320';
  set('dataset', 'delivery-regions');
  expect(get('amount').textContent).toBe('21.8小时');
  await expect.poll(() => frame.contentWindow?.innerWidth).toBe(320);
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(321);
  get('expand').click();
  expect(JSON.parse(get('plan').textContent!)).toMatchObject({ format: 'chart', mark: 'bar', reading: 'min' });
  expect(count('[data-chart-focus]')).toBe(1);
});

it('本地示例和展开不调用模型，单次问答只传字段，失败、取消和迟到结果保留当前回答', async ({ onTestFinished }) => {
  const requests: RequestInit[] = [];
  const pending: ((response: Response) => void)[] = [];
  const { frame, get } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'test' });
    if (url !== PRESENTATION_PATH || !init) throw new Error('错误路径');
    requests.push(init);
    return new Promise((resolve) => pending.push(resolve));
  }, true);
  onTestFinished(() => frame.remove());
  const input = get('question') as HTMLInputElement;
  const ask = () => {
    input.value = '画图看走势';
    input.dispatchEvent(new Event('input'));
    get('send').click();
    expect(JSON.parse(String(requests.at(-1)!.body))).toEqual({ schema: JSON.parse(get('schema').textContent!), question: '画图看走势' });
    return pending.at(-1)!;
  };
  get('expand').click();
  get('expand').click();
  expect(requests).toHaveLength(0);
  const plan = { ...JSON.parse(get('plan').textContent!), mark: 'line', format: 'chart', reading: 'change' };
  ask()(Response.json({ plan }));
  await expect.poll(() => get('answer').dataset.format).toBe('chart');
  expect(get('headline').textContent).toContain('246 单');
  for (const response of [{ question: '想看变化吗？' }, { plan: { ...plan, value: 10 } }, { plan: { ...plan, mark: 'none' } }]) {
    ask()(Response.json(response));
    await expect.poll(() => get('cancel').hidden).toBe(true);
    expect(get('answer').dataset.format).toBe('chart');
  }
  const respond = ask();
  get('examples').querySelector('button')!.click();
  expect(requests.at(-1)?.signal?.aborted).toBe(true);
  respond(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(get('answer').dataset.format).toBe('number');
  expect(get('amount').textContent).toBe('428单');
});

it('同表多问按需标注，切换详略保留选区和问题，读数和原图不附加标注', async ({ onTestFinished }) => {
  const { frame, doc, get, set } = await mount(undefined, 'density');
  onTestFinished(() => frame.remove());
  const count = (selector: string) => doc.querySelectorAll(selector).length;
  const mode = (name: string) => doc.querySelector<HTMLButtonElement>('[data-density=' + name + ']')!.click();
  const choose = (name: string) =>
    Array.from(get('examples').querySelectorAll('button'))
      .find((b) => b.textContent === name)!
      .click();
  expect(get('headline').textContent).toContain('11:00');
  expect(count('#plot [data-annotation-label]')).toBe(1);
  expect(count('#plot [data-annotation-anchor]')).toBe(3);
  expect(count('#local [data-annotation-label]')).toBe(3);
  expect(get('local-range').textContent).toContain('10:50 — 11:10');
  const plan = get('plan').textContent;
  const key = (id: string, key: string) => get(id).querySelector('[role=listbox]')!.dispatchEvent(new KeyboardEvent('keydown', { key }));
  key('local-plot', 'Home');
  key('local-plot', 'Enter');
  expect(get('caption').textContent).toContain('10:50');
  mode('compact');
  expect(count('#plot [data-annotation-label], #local [role=listbox]')).toBe(0);
  expect(count('#plot [data-annotation-anchor]')).toBe(3);
  expect(get('local').hidden).toBe(true);
  mode('expanded');
  expect(get('plan').textContent).toBe(plan);
  expect(count('#plot [data-annotation-label]')).toBe(3);
  expect(get('caption').textContent).toContain('10:50');
  expect(count('#rows [data-selected]')).toBe(1);
  expect(count('[role=listbox]')).toBe(2);
  mode('adaptive');
  choose('只看读数');
  expect(get('amount').textContent).toBe('4℃');
  expect(count('[role=listbox], [data-annotation-label]')).toBe(0);
  get('expand').click();
  expect(count('#plot [data-annotation-label]')).toBe(1);
  choose('只画原图');
  expect(get('density').hidden).toBe(true);
  expect(count('[data-annotation-label], [data-annotation-anchor], [data-chart-step]')).toBe(0);
  choose('逐次增减');
  expect(count('[data-brief-index]')).toBe(23);
  expect(count('[data-annotation-label]')).toBe(0);
  expect(count('[role=listbox]')).toBe(1);
  set('dataset', 'cashflow');
  choose('收入较高的月份');
  expect(count('[data-chart-higher]')).toBe(5);
  expect(count('[data-annotation-label]')).toBe(0);
  expect(get('density').hidden).toBe(true);
});

it('模型只选择字段与计划，缩放、切换详略和联动不再次调用模型', async ({ onTestFinished }) => {
  const calls: unknown[] = [];
  const { frame, get, doc, set } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'test' });
    if (url !== PRESENTATION_PATH || !init) throw new Error('错误路径');
    const body = JSON.parse(String(init.body));
    calls.push(body);
    const { datasetId, version } = body.schema;
    return Response.json({ plan: { datasetId, version, series: ['web'], label: 'week', format: 'chart', mark: 'line', reading: 'turn' } });
  }, 'density');
  onTestFinished(() => frame.remove());
  set('dataset', 'orders-weekly');
  const input = get('question') as HTMLInputElement;
  input.value = '线上订单转折在哪里？';
  input.dispatchEvent(new Event('input'));
  get('send').click();
  await expect.poll(() => get('headline').textContent).toContain('W04');
  const original = get('headline').textContent;
  expect(get('local').hidden).toBe(true);
  frame.width = '320';
  await expect.poll(() => get('local').hidden).toBe(false);
  expect(get('local-range').textContent).toContain('W02 — W06');
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(321);
  doc.querySelector<HTMLButtonElement>('[data-density=expanded]')!.click();
  const label = get('plot').querySelector('[data-annotation-label] rect')!.getBoundingClientRect();
  expect(label.top).toBeGreaterThanOrEqual(get('legend').getBoundingClientRect().bottom);
  doc.querySelector<HTMLButtonElement>('[data-density=adaptive]')!.click();
  frame.width = '1150';
  await expect.poll(() => get('local').hidden).toBe(true);
  expect(get('headline').textContent).toBe(original);
  expect(doc.querySelectorAll('[role=listbox]')).toHaveLength(1);
  expect(calls).toEqual([{ schema: JSON.parse(get('schema').textContent!), question: input.value }]);
});

it('短冷库表遇到箱线图问题时先说明数据范围，用户切换前保留原表和问题，不请求模型', async ({ onTestFinished }) => {
  const posts: string[] = [];
  const { frame, doc, get, set } = await mount(async (url) => {
    if (url !== API_PATH) posts.push(url);
    return Response.json({ model: 'mock' });
  }, 'density');
  onTestFinished(() => frame.remove());
  const input = get('question') as HTMLInputElement;
  const headline = get('headline').textContent;
  expect(get('hourly-link').hidden).toBe(false);
  input.value = '请画每小时的箱线图，解释离群点。';
  get('send').click();
  const link = doc.querySelector<HTMLAnchorElement>('#feedback a')!;
  expect(link.getAttribute('href')).toBe('./hourly.html');
  expect(get('feedback').textContent).toContain('10 时和 11 时');
  expect(get('headline').textContent).toBe(headline);
  expect(input.value).toContain('每小时');
  const key = 'rendx.hourly.draft';
  const storage = frame.contentWindow!.sessionStorage;
  const before = storage.getItem(key);
  onTestFinished(() => {
    if (before === null) storage.removeItem(key);
    else storage.setItem(key, before);
  });
  link.addEventListener('click', (event) => event.preventDefault());
  link.click();
  expect(link.hash).toBe('#draft');
  expect(link.href).not.toContain(encodeURIComponent(input.value));
  expect(storage.getItem(key)).toBe(input.value);
  set('dataset', 'orders-weekly');
  expect(get('hourly-link').hidden).toBe(true);
  expect(get('feedback').textContent).toBe('');
  expect(posts).toEqual([]);
});
