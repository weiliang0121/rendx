import { expect, it, vi } from 'vitest';

import page from '../playground/agent/insight.html?raw';
import { API_PATH } from '../playground/agent/src/protocol';
import { RELATION_PATH } from '../playground/agent/src/relation-transport';

async function mount(respond: (url: string, init?: RequestInit) => Promise<Response> = async () => Response.json({ model: null })) {
  const frame = document.createElement('iframe');
  frame.width = '1150';
  frame.height = '1080';
  const downloads: Blob[] = [];
  Object.assign(frame, { respond, downloads });
  frame.srcdoc = page.replace(
    '<script src="../theme-boot.js"></script>',
    `<base href="/playground/agent/insight.html?view=relation"><script>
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
  const hit = (id: number) =>
    get('plot')
      .querySelector('[data-row="' + id + '"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const focus = () => get('plot').querySelector('[data-focus]')?.getAttribute('data-focus');
  await expect.poll(() => get('model').dataset.ready).toBeDefined();
  return { frame, doc, get, field, set, paste, send, hit, focus, downloads };
}

it('对照整体和组内方向，交换坐标后按新的纵轴重新计算最大偏差', async ({ onTestFinished }) => {
  const { frame, get, field, set, focus } = await mount();
  onTestFinished(() => frame.remove());
  expect(get('model-form').hidden).toBe(true);
  expect(['dataset', 'axis-x', 'axis-y', 'group', 'reading'].map((key) => field(key).value)).toEqual(['energy', 'f3', 'f4', 'f2', 'groups']);
  expect(get('headline').textContent).toMatch(/负相关.*正相关/);
  expect(get('plot').querySelectorAll('[data-row]')).toHaveLength(42);
  expect(get('plot').querySelectorAll('[data-fit="group"]')).toHaveLength(3);
  expect(get('plot').querySelectorAll('[data-fit="overall"]')).toHaveLength(1);
  const coefficients = get('coefficients').textContent;
  set('reading', 'deviation');
  expect(focus()).toBe('23');
  expect(get('headline').textContent).toContain('西库 · 06-09');
  expect(get('detail').textContent).toMatch(/712.*640\.39.*高 71\.61/);
  const upwards = () => {
    const difference = get('plot').querySelector('[data-deviation="23"]')!;
    return Number(difference.getAttribute('y1')) < Number(difference.getAttribute('y2'));
  };
  expect(upwards()).toBe(true);
  get('swap').click();
  expect(field('axis-x').value).toBe('f4');
  expect(field('axis-y').value).toBe('f3');
  expect(get('plot').querySelector('[data-axis="y"]')?.textContent).toContain('库外气温');
  expect(get('detail').textContent).toMatch(/22\.2.*25\.67.*低 3\.47/);
  expect(upwards()).toBe(false);
  expect(get('coefficients').textContent).toBe(coefficients);
  set('reading', 'overall');
  expect(field('group').value).toBe('');
  expect(get('plot').querySelector('[data-fit="group"]')).toBeNull();
  expect(focus()).toBeUndefined();
});

it('散点、原表和键盘互相定位。暂不计单点的对照只更新说明，导出和窄屏保留当前核对记录', async ({ onTestFinished }) => {
  const { frame, doc, get, hit, focus, downloads } = await mount();
  onTestFinished(() => frame.remove());
  const coefficients = get('coefficients').textContent;
  const fit = () => get('plot').querySelector('[data-fit="group"][data-group="1"]')!.outerHTML;
  const original = fit();
  hit(23);
  expect(focus()).toBe('23');
  expect(get('caption').textContent).toMatch(/西库.*0\.81.*暂不计.*0\.95/);
  expect(get('coefficients').textContent).toBe(coefficients);
  expect(fit()).toBe(original);
  get('verify').click();
  expect((get('rows-detail') as HTMLDetailsElement).open).toBe(true);
  expect(get('rows').querySelector('tr[data-row="23"][aria-selected="true"]')?.textContent).toContain('712');
  get('rows').querySelector<HTMLButtonElement>('[data-row="22"] button')!.click();
  expect(focus()).toBe('22');
  get('plot').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  expect(focus()).toBe('23');
  get('save-chart').click();
  const svg = new DOMParser().parseFromString(await downloads[0].text(), 'image/svg+xml');
  expect(svg.documentElement.localName).toBe('svg');
  expect(svg.querySelector('parsererror')).toBeNull();
  expect(svg.querySelector('[data-row]')).toBeNull();
  expect(svg.querySelector('[data-focus="23"]')).not.toBeNull();
  expect(svg.querySelectorAll('[data-fit]')).toHaveLength(4);
  expect(svg.documentElement.textContent).toContain(get('headline').textContent);
  expect(svg.documentElement.textContent).toContain(get('caption').textContent);
  frame.width = '320';
  await expect.poll(() => Number(get('plot').querySelector('svg')?.getAttribute('width'))).toBe(get('plot').clientWidth);
  expect(get('plot').scrollWidth).toBe(get('plot').clientWidth);
  expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  expect(focus()).toBe('23');
  get('plot').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(focus()).toBeUndefined();
  expect(get('rows').querySelector('[aria-selected="true"]')).toBeNull();
});

it('缺测只影响当前字段。粘贴错误保留原图，导出和表格只呈现字段与行名的纯文本', async ({ onTestFinished }) => {
  const { frame, get, doc, paste, set, hit, downloads } = await mount();
  onTestFinished(() => frame.remove());
  paste('记录,排队（分）,用时<test>&,数量\nA,1,4,2\nB,2,,3\nC,3,8,7\n</text><script>危,4,9,4');
  expect(get('scope').textContent).toContain('缺测跳过 1 行');
  expect(get('plot').querySelectorAll('[data-row]')).toHaveLength(3);
  expect(get('rows').querySelector('[data-row="2"] button')).toBeNull();
  expect(doc.querySelector('test')).toBeNull();
  hit(4);
  get('save-chart').click();
  const svg = new DOMParser().parseFromString(await downloads[0].text(), 'image/svg+xml');
  expect(svg.querySelector('parsererror, test, script')).toBeNull();
  expect(svg.documentElement.textContent).toContain('用时<test>&');
  expect(svg.documentElement.textContent).toContain('</text><script>危');
  set('axis-y', 'f4');
  expect(get('plot').querySelectorAll('[data-row]')).toHaveLength(4);
  expect(get('rows').querySelector('[data-row="2"] button')).not.toBeNull();
  const headline = get('headline').textContent;
  paste('不合法,不合法\n1,2\n3,4\n5,6');
  expect(get('error').textContent).not.toBe('');
  expect(get('headline').textContent).toBe(headline);
  expect(get('plot').querySelectorAll('[data-row]')).toHaveLength(4);
});

it('换表和重新粘贴时绘制失败，保留最后成功的本地表和问题草稿，修正后能继续替换', async ({ onTestFinished }) => {
  const { frame, get, field, set, paste } = await mount();
  onTestFinished(() => frame.remove());
  paste('名称,甲,乙\n一,1,3\n二,2,5\n三,3,6');
  const dataset = field('dataset');
  expect(dataset.value).toBe('local');
  const original = get('plot').firstElementChild;
  const originalRows = get('rows').textContent;
  const question = get('question') as HTMLInputElement;
  question.value = '再看看偏差';
  const parser = vi.spyOn((frame.contentWindow as Window & typeof globalThis).DOMParser.prototype, 'parseFromString');
  onTestFinished(() => parser.mockRestore());
  const invalid = new DOMParser().parseFromString('<invalid/>', 'image/svg+xml');
  parser.mockReturnValueOnce(invalid);
  set('dataset', 'energy');
  expect(dataset.value).toBe('local');
  expect(get('feedback').textContent).toContain('SVG');
  expect(question.value).toBe('再看看偏差');
  const replacement = '名称,工时,件数\nA,1,13\nB,2,9\nC,3,4';
  parser.mockReturnValueOnce(invalid);
  paste(replacement);
  expect(get('error').textContent).toContain('SVG');
  expect((get('source') as HTMLTextAreaElement).value).toBe(replacement);
  expect(get('plot').firstElementChild).toBe(original);
  expect(get('rows').textContent).toBe(originalRows);
  get('discard').click();
  set('dataset', 'energy');
  expect(question.value).toBe('');
  set('dataset', 'local');
  expect(get('rows').textContent).toBe(originalRows);
  paste(replacement);
  expect(get('rows').textContent).toContain('工时');
  expect(dataset.querySelectorAll('option[value="local"]')).toHaveLength(1);
});

it('本地表只发送列说明、选择和本轮问题。非法计划、澄清、迟到回复均不能覆盖视图', async ({ onTestFinished }) => {
  const requests: RequestInit[] = [];
  const replies: ((res: Response) => void)[] = [];
  const { frame, get, field, paste, send, hit, set, focus } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'demo' });
    if (url !== RELATION_PATH || !init) throw new Error('意外请求');
    requests.push(init);
    return new Promise((resolve) => replies.push(resolve));
  });
  onTestFinished(() => frame.remove());
  const question = '整体相关吗？';
  const plan = { x: 'f3', y: 'f4', reading: 'overall' };
  send(question);
  paste('编号\t班次\t工时\t件数\n本地甲\t晨班\t1\t7991\n本地乙\t晨班\t2\t8521\n本地丙\t晨班\t4\t10200\n本地丁\t晚班\t3\t6250');
  expect(requests[0].signal?.aborted).toBe(true);
  replies[0](Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(field('reading').value).toBe('groups');
  hit(1);
  expect(requests).toHaveLength(1);
  send(question);
  expect(JSON.parse(String(requests[1].body))).toEqual({
    question,
    context: { x: 'f3', y: 'f4', group: 'f2', reading: 'groups' },
    schema: {
      fields: [
        { id: 'f2', name: '班次', type: 'category' },
        { id: 'f3', name: '工时', type: 'number' },
        { id: 'f4', name: '件数', type: 'number' },
      ],
    },
  });
  replies[1](Response.json({ plan }));
  await expect.poll(() => field('reading').value).toBe('overall');
  hit(1);
  const headline = get('headline').textContent;
  for (const response of [{ question: '改看整体吗？' }, { plan: { ...plan, r: 1 } }, { plan: { ...plan, y: 'f2' } }]) {
    send(question);
    replies.at(-1)!(Response.json(response));
    await expect.poll(() => get('cancel').hidden).toBe(true);
    expect(get('feedback').textContent).not.toBe('');
    expect(get('headline').textContent).toBe(headline);
    expect(focus()).toBe('1');
  }
  send(question);
  set('reading', 'deviation');
  expect(requests.at(-1)?.signal?.aborted).toBe(true);
  replies.at(-1)!(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(field('reading').value).toBe('deviation');
  send(question);
  set('dataset', 'energy');
  expect(requests.at(-1)?.signal?.aborted).toBe(true);
  replies.at(-1)!(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(field('reading').value).toBe('groups');
  expect(get('plot').querySelectorAll('[data-row]')).toHaveLength(42);
});
