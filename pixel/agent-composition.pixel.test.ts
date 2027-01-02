import { expect, it, vi } from 'vitest';

import page from '../playground/agent/insight.html?raw';
import { API_PATH } from '../playground/agent/src/protocol';
import { COMPOSITION_PATH } from '../playground/agent/src/composition-transport';

async function mount(respond: (url: string, init?: RequestInit) => Promise<Response> = async () => Response.json({ model: null })) {
  const frame = document.createElement('iframe');
  frame.width = '1150';
  frame.height = '1080';
  const downloads: Blob[] = [];
  Object.assign(frame, { respond, downloads });
  frame.srcdoc = page.replace(
    '<script src="../theme-boot.js"></script>',
    `<base href="/playground/agent/insight.html?view=composition"><script>
      window.__vitest_browser_runner__ = parent.__vitest_browser_runner__;
      window.fetch = frameElement.respond;
      HTMLAnchorElement.prototype.click = () => {};
      URL.createObjectURL = blob => { frameElement.downloads.push(blob); return 'blob:preview'; };
    </script>`,
  );
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const field = (id: string) => get(id) as HTMLSelectElement;
  const set = (id: string, value: string) => {
    field(id).value = value;
    field(id).dispatchEvent(new Event('change'));
  };
  const paste = (value: string) => {
    if (get('import-table').hidden) get('paste').click();
    (get('source') as HTMLTextAreaElement).value = value;
    get('import-table').querySelector<HTMLButtonElement>('button[type=submit]')!.click();
  };
  const send = (question: string) => {
    (get('question') as HTMLInputElement).value = question;
    get('send').click();
  };
  const state = () => ['from', 'to', 'reading', 'part'].map((id) => field(id).value);
  const cell = (period: number, part: number, shiftKey = false) =>
    get('heatmap')
      .querySelector(`rect[data-period="${period}"][data-part="${part}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey }));
  const save = async () => {
    get('save-chart').click();
    return new DOMParser().parseFromString(await downloads.at(-1)!.text(), 'image/svg+xml');
  };
  await expect.poll(() => get('model').dataset.ready).toBeDefined();
  return { frame, doc, get, field, set, paste, send, state, cell, save };
}

it('热力图生成失败时双环、读数与选项保持一致，重试可更新两张图', async ({ onTestFinished }) => {
  const { frame, get, state, set } = await mount();
  onTestFinished(() => frame.remove());
  const before = state();
  const rings = get('plot').firstElementChild;
  const heat = get('heatmap').firstElementChild;
  const headline = get('headline').textContent;
  const plan = get('plan').textContent;
  const parser = vi.spyOn((frame.contentWindow as Window & typeof globalThis).DOMParser.prototype, 'parseFromString');
  onTestFinished(() => parser.mockRestore());
  parser.mockImplementationOnce((source, type) => new DOMParser().parseFromString(source, type)).mockReturnValueOnce(new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'));
  set('reading', 'volume');
  expect(get('feedback').textContent).toContain('SVG');
  expect(state()).toEqual(before);
  expect(get('headline').textContent).toBe(headline);
  expect(get('plan').textContent).toBe(plan);
  expect(get('plot').firstElementChild).toBe(rings);
  expect(get('heatmap').firstElementChild).toBe(heat);
  set('reading', 'volume');
  expect(get('headline').textContent).toMatch(/除霜.*减少 100/);
  expect(get('plot').firstElementChild).not.toBe(rings);
  expect(get('heatmap').firstElementChild).not.toBe(heat);
});

it('原值下降时仍可见占比上升的分母依据，切换读法、交换两期、点选双环和热图同步更新', async ({ onTestFinished }) => {
  const { frame, get, field, state, set, cell } = await mount();
  onTestFinished(() => frame.remove());
  expect(get('model-form').hidden).toBe(true);
  expect(field('dataset').value).toBe('power');
  expect(state()).toEqual(['26', '27', 'shift', '0']);
  expect(get('headline').textContent).toMatch(/制冷.*上升 15 个百分点/);
  expect(get('detail').textContent).toMatch(/480.*450.*320.*150.*降幅更大/);
  expect(get('plot').querySelector('[data-ring="from"]')?.textContent).toMatch(/800.*60%/);
  expect(get('plot').querySelector('[data-ring="to"]')?.textContent).toMatch(/600.*75%/);
  get('swap').click();
  expect(state()).toEqual(['27', '26', 'shift', '0']);
  expect(get('headline').textContent).toMatch(/制冷.*下降 15 个百分点/);
  set('reading', 'volume');
  expect(get('headline').textContent).toMatch(/除霜.*增加 100/);
  set('reading', 'largest');
  get('plot')
    .querySelector('[data-ring="to"] path[data-part="1"]')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(state()).toEqual(['27', '26', 'part', '1']);
  expect(get('plot').querySelectorAll('path[data-part="1"][data-focus]')).toHaveLength(2);
  cell(13, 1);
  expect(state()).toEqual(['27', '13', 'part', '1']);
  cell(6, 2, true);
  expect(state()).toEqual(['6', '13', 'part', '2']);
  cell(6, 1);
  expect(state()).toEqual(['13', '6', 'part', '1']);
  expect(get('plot').querySelector('[data-ring="to"]')?.getAttribute('data-period')).toBe('6');
  get('verify').click();
  expect(get('rows-detail').hasAttribute('open')).toBe(true);
  expect(get('rows').querySelector('tr[data-period="6"] td[data-part="1"]')?.textContent).toContain('54');
  const heat = get('heatmap');
  heat.focus();
  for (const [key, shiftKey] of [
    ['ArrowRight', false],
    ['ArrowLeft', true],
    ['ArrowDown', false],
  ] as const) {
    heat.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey }));
  }
  expect(frame.contentDocument!.activeElement).toBe(heat);
  expect(state()).toEqual(['12', '7', 'part', '2']);
  expect(get('caption').textContent).toMatch(/2026-06-08.*照明/);
  expect(get('rows').querySelector('tr[data-period="7"] td[data-part="2"]')?.getAttribute('data-evidence')).toBe('selected');
});

it('窄屏保留两环，热图和导出标出相同的周峰日期，换项和周表不会沿用旧峰值', async ({ onTestFinished }) => {
  const { frame, doc, get, set, save } = await mount();
  onTestFinished(() => frame.remove());
  const peaks = (root: ParentNode) => Array.from(root.querySelectorAll('[data-hit]'), (node) => node.getAttribute('data-period'));
  set('reading', 'repeat');
  expect(get('headline').textContent).toMatch(/4 个完整周.*4 周.*制冷.*周日/);
  expect(peaks(get('heatmap'))).toEqual(['6', '13', '20', '27']);
  frame.width = '320';
  await expect.poll(() => Number(get('plot').querySelector('svg')?.getAttribute('width'))).toBe(get('plot').clientWidth);
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  expect(get('plot').scrollWidth).toBe(get('plot').clientWidth);
  expect(get('plot').querySelectorAll('[data-ring]')).toHaveLength(2);
  expect(get('heatmap').querySelectorAll('rect[data-period]')).toHaveLength(112);
  expect(get('heatmap').scrollLeft).toBeGreaterThan(0);
  const heat = get('heatmap');
  const gutter = () => heat.querySelector('[data-gutter]')!.getBoundingClientRect();
  expect(Math.abs(gutter().left - heat.getBoundingClientRect().left)).toBeLessThan(2);
  set('from', '0');
  expect(heat.scrollLeft).toBeLessThan(2);
  set('from', '26');
  expect(heat.scrollLeft).toBeGreaterThan(0);
  get('hits').querySelector('button')!.click();
  expect(get('caption').textContent).toContain('2026-06-07');
  const cell = get('heatmap').querySelector('rect[data-hit]')!.getBoundingClientRect();
  const viewport = get('heatmap').getBoundingClientRect();
  expect(cell.left).toBeGreaterThanOrEqual(viewport.left);
  expect(cell.right).toBeLessThanOrEqual(viewport.right);
  const svg = await save();
  expect(svg.querySelector('parsererror')).toBeNull();
  expect(svg.querySelectorAll('[data-ring]')).toHaveLength(2);
  expect(peaks(svg)).toEqual(peaks(get('heatmap')));
  expect(svg.documentElement.textContent).toContain(get('headline').textContent);
  set('part', '1');
  expect(get('headline').textContent).toMatch(/除霜.*周六/);
  expect(peaks(get('heatmap'))).toEqual(['5', '12', '19', '26']);
  set('part', '2');
  expect(get('headline').textContent).toContain('没有');
  expect(peaks(get('heatmap'))).toEqual([]);
  set('dataset', 'orders-weekly');
  expect(get('headline').textContent).toContain('并列');
  set('reading', 'repeat');
  expect(get('headline').textContent).toContain('无法按自然周核对');
  expect(peaks(get('heatmap'))).toEqual([]);
});

it('缺测和零合计均不绘制虚假份额，粘贴错误保留原图，原表和 SVG 安全显示分项和期间名', async ({ onTestFinished }) => {
  const { frame, doc, get, paste, set, save } = await mount();
  onTestFinished(() => frame.remove());
  paste('期间,渠道<test>&,门店\n甲,1,3\n</text><script>乙,2,\n丙,0,0');
  expect(get('headline').textContent).toContain('无法直接比较');
  expect(get('detail').textContent).toMatch(/缺测.*合计为零/);
  expect(get('plot').querySelector('path[data-part]')).toBeNull();
  expect(get('heatmap').querySelectorAll('[data-unavailable]')).toHaveLength(4);
  expect(doc.querySelector('test, #rows script')).toBeNull();
  expect(get('rows').textContent).toContain('</text><script>乙');
  set('to', '0');
  set('reading', 'largest');
  expect(get('headline').textContent).toMatch(/门店.*75%/);
  const svg = await save();
  expect(svg.querySelector('parsererror, test, script')).toBeNull();
  expect(svg.documentElement.textContent).toContain('渠道<test>&');
  expect(svg.documentElement.textContent).toContain('</text><script>乙');
  const before = get('headline').textContent;
  paste('期间,渠道,合计\n甲,1,3\n乙,2,4');
  expect(get('error').textContent).toContain('合计');
  expect(get('headline').textContent).toBe(before);
  expect(get('heatmap').querySelectorAll('[data-unavailable]')).toHaveLength(4);
});

it('模型只接收分项名、期数、当次问题和当前选择。澄清、无效计划和取消后的回复都保留当前选择', async ({ onTestFinished }) => {
  const requests: RequestInit[] = [];
  const replies: ((res: Response) => void)[] = [];
  const { frame, get, paste, send, cell, state } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'demo' });
    if (url !== COMPOSITION_PATH || !init) throw new Error('意外请求');
    requests.push(init);
    return new Promise((resolve) => replies.push(resolve));
  });
  onTestFinished(() => frame.remove());
  const question = '前两期代销的占比怎么变了？';
  const plan = { from: 0, to: 1, reading: 'part', part: 2 };
  send(question);
  paste('时期\t线上\t门店\t代销\n保密甲\t1600\t300\t100\n保密乙\t300\t500\t200\n保密丙\t280\t260\t160');
  expect(requests[0].signal?.aborted).toBe(true);
  replies[0](Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(state()).toEqual(['1', '2', 'shift', '1']);
  expect(requests).toHaveLength(1);
  send(question);
  const schema = { fields: ['线上', '门店', '代销'], count: 3 };
  expect(JSON.parse(String(requests[1].body))).toEqual({ question, schema, context: { from: 1, to: 2, reading: 'shift', focus: 1 } });
  replies[1](Response.json({ plan }));
  await expect.poll(() => state()).toEqual(['0', '1', 'part', '2']);
  const headline = get('headline').textContent;
  expect(headline).toMatch(/代销原值增加 100.*上升 15 个百分点/);
  expect(get('feedback').textContent).toContain(headline);
  const followUp = '换成门店呢？';
  for (const response of [{ question: '哪两期？' }, { plan: { ...plan, from: 1 } }, { plan: { ...plan, points: 70 } }]) {
    send(followUp);
    expect(JSON.parse(String(requests.at(-1)!.body))).toEqual({ question: followUp, schema, context: { from: 0, to: 1, reading: 'part', focus: 2 } });
    replies.at(-1)!(Response.json(response));
    await expect.poll(() => get('cancel').hidden).toBe(true);
    expect(get('feedback').textContent).not.toBe('');
    expect(get('headline').textContent).toBe(headline);
  }
  send(followUp);
  cell(2, 0);
  expect(requests.at(-1)?.signal?.aborted).toBe(true);
  replies.at(-1)!(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(state()).toEqual(['0', '2', 'part', '0']);
  send(followUp);
  get('cancel').click();
  expect(requests.at(-1)?.signal?.aborted).toBe(true);
  replies.at(-1)!(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(state()).toEqual(['0', '2', 'part', '0']);
});
