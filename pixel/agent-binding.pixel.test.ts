import { expect, it } from 'vitest';

import page from '../playground/agent/binding.html?raw';
import { BINDING_PATH } from '../playground/agent/src/binding-transport';
import { API_PATH } from '../playground/agent/src/protocol';
import { VISUAL_PATH } from '../playground/agent/src/visual';

async function mount(respond: (url: string, init?: RequestInit) => Promise<Response>, visual = false) {
  const frame = document.createElement('iframe');
  frame.width = '1120';
  frame.height = '1100';
  Object.assign(frame, { respond });
  const base = '/playground/agent/' + (visual ? 'binding.html?mode=visual' : '');
  frame.srcdoc = page.replace('<script src="../theme-boot.js"></script>', '<base href="' + base + '"><script>window.fetch=frameElement.respond;window.__vitest_browser_runner__=parent.__vitest_browser_runner__</script>');
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  return frame;
}

it('静态页手动切换字段、单位与图形，原表始终按宿主顺序排列', async ({ onTestFinished }) => {
  const frame = await mount(async () => Response.json({ model: null }));
  onTestFinished(() => frame.remove());
  const doc = frame.contentDocument!;
  const get = (selector: string) => doc.querySelector<HTMLElement>(selector)!;
  await expect.poll(() => get('#model').dataset.ready).toBe('false');
  expect(get('#model-form').hidden).toBe(true);
  const plan = () => JSON.parse(get('#plan').textContent!);
  const rows = () => Array.from(doc.querySelectorAll('#rows tbody tr'), (tr) => Array.from(tr.children, (cell) => cell.textContent));
  const before = rows();
  expect(before).toHaveLength(12);
  expect(before[0]).toEqual(['W01', '2024-12-30', '182', '96', '35710']);
  const axis = get('#label') as HTMLSelectElement;
  axis.value = 'weekStart';
  axis.dispatchEvent(new Event('change'));
  get('#series input[value="paid"]').click();
  get('#mark button[data-mark="area"]').click();
  expect(plan()).toMatchObject({ label: 'weekStart', series: ['paid'], mark: 'area' });
  expect(rows()).toEqual(before);
  expect(get('#legend').textContent).toContain('元');
  expect(get('#schema').textContent).not.toContain('35710');
  await expect
    .poll(() =>
      Array.from(doc.querySelectorAll('canvas')).some((canvas) => {
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 1] - pixels[i] > 60 && pixels[i + 3] > 50) return true;
        return false;
      }),
    )
    .toBe(true);
  frame.width = '355';
  await expect.poll(() => frame.contentWindow!.innerWidth).toBe(355);
  await expect.poll(() => doc.documentElement.scrollWidth).toBeLessThanOrEqual(356);
});

it('仅发送 schema 和当前要求，澄清、越界参数和切换数据源前的旧回复不改图', async ({ onTestFinished }) => {
  const requests: RequestInit[] = [];
  const replies: ((response: Response) => void)[] = [];
  const frame = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'offline' });
    if (url !== BINDING_PATH || !init) throw new Error('非预期路径');
    requests.push(init);
    return new Promise((resolve) => replies.push(resolve));
  });
  onTestFinished(() => frame.remove());
  const doc = frame.contentDocument!;
  const get = (selector: string) => doc.querySelector<HTMLElement>(selector)!;
  await expect.poll(() => get('#model').dataset.ready).toBe('true');
  const plan = () => JSON.parse(get('#plan').textContent!);
  const initial = plan();
  const send = (question: string) => {
    (get('#question') as HTMLInputElement).value = question;
    get('#send').click();
    const i = requests.length - 1;
    expect(JSON.parse(requests[i].body as string)).toEqual({ schema: JSON.parse(get('#schema').textContent!), question });
    return replies[i];
  };
  const paid = { ...initial, series: ['paid'], mark: 'bar' };
  send('画实收金额')(Response.json({ plan: paid }));
  await expect.poll(plan).toEqual(paid);
  send('只看最后三周')(Response.json({ question: '请提供已限定范围的表。' }));
  await expect.poll(() => get('#feedback').textContent).toContain('已限定范围');
  expect(plan()).toEqual(paid);
  for (const invalid of [
    { ...initial, version: 'old' },
    { ...initial, series: ['paid', 'web'] },
    { ...initial, limit: 3 },
  ]) {
    send('无效计划')(Response.json({ plan: invalid }));
    await expect.poll(() => get('#cancel').hidden).toBe(true);
    expect(plan()).toEqual(paid);
  }
  const reply = send('画每周订单');
  const source = get('#dataset') as HTMLSelectElement;
  source.value = 'delivery-regions';
  source.dispatchEvent(new Event('change'));
  expect(requests.at(-1)!.signal!.aborted).toBe(true);
  reply(Response.json({ plan: initial }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(plan()).toMatchObject({ datasetId: 'delivery-regions', label: 'region', series: ['shipped', 'signed'] });
  expect(get('#feedback').textContent).toBe('');
});

it('切换重点与普通视图，图形、原值、选区和同一份绑定不变，取消所选指标后清除标注', async ({ onTestFinished }) => {
  const frame = await mount(async () => Response.json({ model: null }), true);
  onTestFinished(() => frame.remove());
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const point = () => doc.querySelector('#plot [data-chart-focus] text')?.textContent;
  const change = (id: string, value: string) => {
    (get(id) as HTMLSelectElement).value = value;
    get(id).dispatchEvent(new Event('change'));
  };
  await expect.poll(point).toBe('255单');
  const initial = get('plan').textContent;
  const rows = get('rows').textContent;
  const chart = doc.querySelector<HTMLElement>('#plot [role=listbox]')!;
  chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(get('caption').textContent).toContain('已选 W01');
  get('compare').click();
  expect(point()).toBeUndefined();
  expect(get('caption').textContent).toContain('已选 W01');
  expect(get('plan').textContent).toBe(initial);
  get('compare').click();
  expect(point()).toBe('255单');
  change('focus-series', 'web');
  change('focus-point', 'min');
  expect(point()).toBe('182单');
  change('label', 'weekStart');
  expect(get('caption').textContent).toContain('2024-12-30');
  change('focus-point', 'none');
  expect(point()).toBeUndefined();
  expect(doc.querySelector('#legend [data-focus]')?.textContent).toBe('线上订单');
  doc.querySelector<HTMLInputElement>('#series input[value="paid"]')!.click();
  expect(get('compare').hidden).toBe(true);
  expect((get('focus-point') as HTMLSelectElement).disabled).toBe(true);
  expect(JSON.parse(get('plan').textContent!)).not.toHaveProperty('focus');
  expect(get('rows').textContent).toBe(rows);
});

it('视觉表达接口只收到问题和字段，错误及迟到的重点指令不覆盖手动修改', async ({ onTestFinished }) => {
  const requests: RequestInit[] = [];
  const replies: ((res: Response) => void)[] = [];
  const frame = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'test' });
    if (url !== VISUAL_PATH || !init) throw new Error('非预期路径');
    requests.push(init);
    return new Promise((resolve) => replies.push(resolve));
  }, true);
  onTestFinished(() => frame.remove());
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const point = () => doc.querySelector('#plot [data-chart-focus] text')?.textContent;
  const send = () => {
    const question = '对比门店和线上，标出线上最高点';
    (get('question') as HTMLInputElement).value = question;
    get('send').click();
    const i = requests.length - 1;
    expect(JSON.parse(String(requests[i].body))).toEqual({ question, schema: JSON.parse(get('schema').textContent!) });
    return replies[i];
  };
  await expect.poll(() => get('model').dataset.ready).toBe('true');
  const plan = { ...JSON.parse(get('plan').textContent!), series: ['store', 'web'], focus: { series: 'web', point: 'max' } };
  send()(Response.json({ plan }));
  await expect.poll(point).toBe('428单');
  expect(doc.querySelector('#legend [data-focus]')?.textContent).toBe('线上订单');
  send()(Response.json({ plan: { ...plan, focus: { ...plan.focus, value: 13 } } }));
  await expect.poll(() => get('cancel').hidden).toBe(true);
  expect(point()).toBe('428单');
  const late = send();
  const select = get('focus-point') as HTMLSelectElement;
  select.value = 'first';
  select.dispatchEvent(new Event('change'));
  expect(requests.at(-1)!.signal!.aborted).toBe(true);
  late(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(point()).toBe('182单');
});
