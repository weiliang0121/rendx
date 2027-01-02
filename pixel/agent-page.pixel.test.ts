import { beforeEach, expect, it } from 'vitest';

import page from '../playground/agent/index.html?raw';
import { createArchive } from '../playground/agent/src/archive';
import { DATASET_ID, resolveQuery } from '../playground/agent/src/dataset';
import { API_PATH, orderChart, orders } from '../playground/agent/src/protocol';

import type { ChatRequest } from '../playground/agent/src/protocol';

// 同一测试内重开 iframe 共享真实的标签页存储。用例结束后只清理新增会话，并恢复原指针。
beforeEach(() => {
  const archive = createArchive();
  const previous = archive.current();
  const existing = new Set(archive.list().map((item) => item.id));
  archive.reset();
  return () => {
    for (const item of archive.list()) {
      if (!existing.has(item.id)) archive.remove(item.id);
    }
    archive.reset();
    if (previous) archive.open(previous.id);
  };
});

async function mountPage(respond: (url: string, init?: RequestInit) => Promise<Response>) {
  const frame = document.createElement('iframe');
  frame.width = '760';
  frame.height = '780';
  Object.assign(frame, { respond });
  // srcdoc 不会收到 Vitest 注入脚本。让页面使用测试窗口的动态模块加载器。
  const shell = page.replace('<script src="../theme-boot.js"></script>', '<base href="/playground/agent/"><script>window.fetch=frameElement.respond;window.__vitest_browser_runner__=parent.__vitest_browser_runner__</script>');
  expect(shell).toContain('window.fetch=frameElement.respond');
  frame.srcdoc = shell;
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  return frame;
}

it('Agent 页面将选区带入追问，停止后按原请求重试，新对话中断未完成的回复', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const signals: AbortSignal[] = [];
  const days = ['周二', '周三'];
  const view = { source: 'channel', chart: orderChart('channel', days, 'bar'), selection: [] };
  const caption = '两天的渠道明细';
  const frame = await mountPage(async (url, init) => {
    if (url !== API_PATH) throw new Error('意外请求 ' + url);
    if (!init) return Response.json({ model: 'deepseek-test' });
    requests.push(JSON.parse(String(init.body)));
    const signal = init.signal!;
    signals.push(signal);
    if (requests.length === 2) return new Response(JSON.stringify({ type: 'chart', view, caption }) + '\n{"type":"done"}\n');
    return new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  onTestFinished(() => frame.remove());
  const find = (selector: string) => frame.contentDocument?.querySelector<HTMLElement>(selector);
  await expect.poll(() => find('#model')?.dataset.ready).toBe('true');
  expect(requests).toHaveLength(0);

  const plot = find('[role=listbox]')!;
  plot.focus();
  const press = (key: string, shiftKey = false) => plot.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
  press('ArrowRight');
  press('Enter');
  press('ArrowRight', true);
  expect(find('#context')!.textContent).toContain(days.join('、'));
  expect(find('.chart-hint')!.textContent).toBe('已选 2 项');
  expect(frame.contentDocument!.querySelectorAll('tbody tr.selected')).toHaveLength(2);
  const prompt = find('#prompt') as HTMLTextAreaElement;
  prompt.value = '按渠道拆分';
  prompt.dispatchEvent(new Event('input'));
  find('#send')!.click();
  expect(requests[0]).toMatchObject({ messages: [{ role: 'user', content: '按渠道拆分' }], view: { source: 'daily', selection: days } });
  expect(requests[0]).not.toHaveProperty('repair');

  find('#stop')!.click();
  await expect.poll(() => find('.notice button')).toBeTruthy();
  expect(signals[0].aborted).toBe(true);
  find('.notice button')!.click();
  await expect.poll(() => find('.assistant:last-child .plot canvas')).toBeTruthy();
  expect(requests[1]).toEqual(requests[0]);
  expect(find('#context')!.hidden).toBe(true);
  expect(frame.contentDocument!.querySelectorAll('.question')).toHaveLength(1);
  find('.assistant:last-child .table-toggle')!.click();
  const row = find('.assistant:last-child .data:not([hidden]) tbody tr')!;
  expect([...row.children].map((cell) => cell.textContent)).toEqual(['周二', '68', '44']);

  find('#suggestions button')!.click();
  expect(requests[2].view).toEqual(view);
  expect(requests[2].messages[1]).toEqual({ role: 'assistant', content: caption });
  plot.focus();
  press('Home');
  press('Enter');
  expect(find('#context')!.textContent).toContain('周一');
  find('#context')!.click();
  expect(find('#context')!.hidden).toBe(true);
  expect(find('tbody tr.selected')).toBeNull();
  find('.new-chat')!.click();
  expect(signals[2].aborted).toBe(true);
  expect(find('#messages .question, #messages .visual, #messages .notice')).toBeNull();
});

it('重开页面后离线回放选区、图表和 Skill，重新连接后带上历史继续追问', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const days = ['周二', '周三'];
  const view = { source: 'channel', chart: orderChart('channel', days, 'bar'), selection: [] };
  const question = '比较这两天的渠道';
  const caption = '这是两天的渠道分布。';
  let online = true;
  let calls = 0;
  const respond = async (url: string, init?: RequestInit) => {
    calls++;
    if (url !== API_PATH) throw new Error('意外请求 ' + url);
    if (!init) return Response.json({ model: online ? 'deepseek-test' : null });
    requests.push(JSON.parse(String(init.body)));
    if (!online) throw new Error('回放期间不应发送对话');
    const reply = requests.length === 1 ? { type: 'chart', view, caption } : { type: 'text', text: '追问完成。' };
    return new Response(JSON.stringify(reply) + '\n{"type":"done"}\n');
  };

  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => frame.contentDocument!.querySelector<T>(selector);
  const ready = () => expect.poll(() => find('#model')?.dataset.ready).toBe(String(online));
  const ask = (text: string) => {
    const prompt = find<HTMLTextAreaElement>('#prompt')!;
    prompt.value = text;
    prompt.dispatchEvent(new Event('input'));
    find('#send')!.click();
  };
  await ready();
  find('#skill')!.click();
  ask(question);
  await expect.poll(() => find('.assistant:last-child .plot canvas')).toBeTruthy();
  const plot = find('.assistant:last-child [role=listbox]')!;
  plot.focus();
  for (const key of ['Home', 'Enter']) plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  find('.assistant:last-child .table-toggle')!.click();

  function checkContext() {
    expect(find('.question')?.textContent).toBe(question);
    expect(find('.assistant:last-child .answer')?.textContent).toBe(caption);
    expect(find('.assistant:last-child h2')?.textContent).toBe(view.chart.title);
    expect(find('.assistant:last-child .data:not([hidden]) tbody tr.selected td')?.textContent).toBe(days[0]);
    expect(find('#context')?.textContent).toContain(days[0]);
    expect(find<HTMLInputElement>('#skill')?.checked).toBe(false);
  }
  checkContext();
  frame.remove();
  online = false;
  frame = await mountPage(respond);
  await ready();
  checkContext();
  const callsBeforeReplay = calls;
  find('#history')!.click();
  expect(find('#session-list h3')?.textContent).toBe(question);
  const replay = [...frame.contentDocument!.querySelectorAll('button')].find((button) => button.textContent === '回放')!;
  replay.click();
  expect(find('#replay')?.hidden).toBe(false);
  expect(find('.question')).toBeNull();
  expect(find<HTMLInputElement>('#skill')?.checked).toBe(true);
  find('#next-step')!.click();
  expect(find<HTMLInputElement>('#skill')?.checked).toBe(false);
  const step = find<HTMLInputElement>('#step')!;
  step.value = step.max;
  step.dispatchEvent(new Event('input'));
  checkContext();
  find('#exit-replay')!.click();
  checkContext();
  expect(calls).toBe(callsBeforeReplay);
  expect(requests).toHaveLength(1);

  frame.remove();
  online = true;
  frame = await mountPage(respond);
  await ready();
  const followup = '选中日期的订单有多少？';
  ask(followup);
  await expect.poll(() => find('.assistant:last-child .answer')?.textContent).toBe('追问完成。');
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({
    messages: [
      { role: 'user', content: question },
      { role: 'assistant', content: caption },
      { role: 'user', content: followup },
    ],
    skill: false,
    view: { ...view, selection: [days[0]] },
  });
});

it('联动选区跟随最后操作的图，分流比例和各卡片选区在重开后保留', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const days = ['周二', '周三'];
  const view = { source: 'channel', chart: orderChart('channel', days, 'bar'), selection: [] };
  const respond = async (url: string, init?: RequestInit) => {
    if (url !== API_PATH) throw new Error('意外请求 ' + url);
    if (!init) return Response.json({ model: 'deepseek-test' });
    requests.push(JSON.parse(String(init.body)));
    const reply = requests.length === 1 ? { type: 'chart', view, caption: '分渠道订单' } : { type: 'text', text: '已记录当前视图' };
    return new Response(JSON.stringify(reply) + '\n{"type":"done"}\n');
  };

  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const doc = () => frame.contentDocument!;
  const card = (index: number) => doc().querySelectorAll<HTMLElement>('.visual')[index];
  const ready = () => expect.poll(() => doc().querySelector<HTMLElement>('#model')?.dataset.ready).toBe('true');
  const press = (element: HTMLElement, key: string, shiftKey = false) => {
    element.focus();
    element.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
  };
  const selected = (table: HTMLTableElement) => [...table.querySelectorAll('tbody tr.selected td:first-child')].map((cell) => cell.textContent);
  const ask = () => doc().querySelector<HTMLButtonElement>('#suggestions button')!.click();
  const finished = () => expect.poll(() => doc().querySelector<HTMLButtonElement>('#suggestions button')).toBeTruthy();
  await ready();

  card(0).querySelector<HTMLButtonElement>('[data-mode=linked]')!.click();
  const related = card(0).querySelector<HTMLElement>('.related-panel [role=listbox]')!;
  press(related, 'ArrowRight');
  press(related, 'Enter');
  press(related, 'ArrowRight', true);
  const mainTable = card(0).querySelector('table')!;
  const relatedTable = card(0).querySelector<HTMLTableElement>('.related-panel table')!;
  expect(selected(mainTable)).toEqual(days);
  expect(selected(relatedTable)).toEqual(days);
  expect(requests).toHaveLength(0);
  ask();
  await finished();
  expect(requests[0].view).toMatchObject({ source: 'daily', selection: days, detail: { type: 'linked', focus: 'related' } });
  expect(selected(mainTable)).toEqual(days);
  expect(selected(card(1).querySelector('table')!)).toEqual([]);

  const secondPlot = card(1).querySelector<HTMLElement>('[role=listbox]')!;
  press(secondPlot, 'Home');
  press(secondPlot, 'Enter');
  expect(selected(card(1).querySelector('table')!)).toEqual(['周二']);
  const main = card(0).querySelector<HTMLElement>('[role=listbox]')!;
  press(main, 'End');
  press(main, 'Enter');
  expect(selected(relatedTable)).toEqual(['周日']);
  ask();
  await finished();
  expect(requests[1].view).toMatchObject({ source: 'daily', selection: ['周日'], detail: { type: 'linked', focus: 'main' } });
  expect(selected(card(1).querySelector('table')!)).toEqual(['周二']);

  card(0).querySelector<HTMLButtonElement>('[data-mode=dispatch]')!.click();
  expect(card(0).querySelector('.related-panel [role=listbox]')).toBeNull();
  const slider = () => card(0).querySelector<HTMLElement>('.dispatch-panel [role=slider]')!;
  const percent = () => Number(slider().getAttribute('aria-valuenow'));
  await expect.poll(slider).toBeTruthy();
  expect(slider().getAttribute('aria-valuetext')).toContain('109 单');
  const before = percent();
  press(slider(), 'ArrowRight');
  expect(percent()).toBeGreaterThan(before);
  const rect = slider().getBoundingClientRect();
  const pointer = (type: string, clientY: number) => slider().dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', clientY, bubbles: true }));
  pointer('pointerdown', rect.top + rect.height / 2);
  pointer('pointermove', rect.top);
  pointer('pointerup', rect.top);
  expect(percent()).toBe(100);
  expect(requests).toHaveLength(2);

  frame.remove();
  frame = await mountPage(respond);
  await ready();
  await expect.poll(slider).toBeTruthy();
  expect(percent()).toBe(100);
  expect(selected(card(0).querySelector('table')!)).toEqual(['周日']);
  expect(selected(card(1).querySelector('table')!)).toEqual(['周二']);
  expect(requests).toHaveLength(2);
  doc().querySelector<HTMLButtonElement>('#history')!.click();
  const replay = [...doc().querySelectorAll('button')].find((button) => button.textContent === '回放')!;
  replay.click();
  const seek = doc().querySelector<HTMLInputElement>('#step')!;
  function jump(step: string) {
    seek.value = step;
    seek.dispatchEvent(new Event('input'));
  }
  // 异步加载期间立即回退，旧场景不能在单图上挂载。
  jump(seek.max);
  jump('0');
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(slider()).toBeNull();
  jump('1');
  expect(card(0).querySelector('.related-panel [role=listbox]')).toBeTruthy();
  jump(seek.max);
  await expect.poll(slider).toBeTruthy();
  expect(percent()).toBe(100);
  doc().querySelector<HTMLButtonElement>('#exit-replay')!.click();
  await expect.poll(slider).toBeTruthy();
  expect(requests).toHaveLength(2);
  ask();
  await finished();
  expect(requests[2].view).toMatchObject({ source: 'daily', selection: ['周日'], detail: { type: 'dispatch', percent: 100 } });
});

function controls(frame: HTMLIFrameElement) {
  const doc = frame.contentDocument!;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => doc.querySelector<T>(selector)!;
  const target = get<HTMLSelectElement>('#target');
  return {
    get,
    target,
    choose(figure: number | 'dataset') {
      target.value = String(figure);
      target.dispatchEvent(new Event('change'));
    },
    ask(text: string) {
      const input = get<HTMLTextAreaElement>('#prompt');
      input.value = text;
      input.dispatchEvent(new Event('input'));
      get('#send').click();
    },
    count: () => doc.querySelectorAll('#messages .visual').length,
    finished: () => expect.poll(() => get('#suggestions button')).toBeTruthy(),
  };
}

const repairTrace = {
  model: 'deepseek-test',
  skill: true,
  repair: { tool: { name: 'draw_chart', arguments: '{"mark":"bad"}' }, reason: '图形类型无效', usage: { input: 20, output: 3, total: 23 } },
};

function streamEvents(...events: unknown[]) {
  return events.map((event) => JSON.stringify(event) + '\n').join('');
}

it('门店查询只发送本次问题和字段模式，汇总追问独立提交。重试和刷新都保留数据源', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const trace = { model: 'deepseek-test', skill: true };
  const totals = { datasetId: DATASET_ID, metric: '退款', filters: { 城市: ['上海'], 月份: ['01月', '02月', '03月'] } };
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json(trace);
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 1) return new Response(streamEvents({ type: 'text', text: '本周订单' }, { type: 'trace', trace }, { type: 'done' }));
    if (requests.length === 2) return new Response(streamEvents({ type: 'error', message: '没有明细', feedback: '请补全记录' }));
    if (requests.length === 3) return new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
    const args = requests.length === 4 ? { datasetId: DATASET_ID, metric: '实收', groupBy: '城市', order: 'desc', limit: 5 } : totals;
    const tool = { name: 'query_dataset', arguments: JSON.stringify(args) };
    const result = resolveQuery(args);
    return new Response(streamEvents({ type: 'trace', trace: { ...trace, dataset: 'schema', tool } }, { type: 'view' in result ? 'chart' : 'text', ...result }, { type: 'done' }));
  };

  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  ui.choose(0);
  ui.ask('查看本周');
  await ui.finished();
  ui.ask('未提供数据');
  await ui.finished();
  ui.get('#calculate').click();
  ui.get('#references').click();
  ui.get('#repair').click();
  ui.choose('dataset');
  expect(ui.get('#dataset-hint').hidden).toBe(false);
  expect(ui.get('#dataset-hint').textContent).toContain('线上');
  expect(ui.get('#prompt').getAttribute('placeholder')).toContain('写全条件');
  for (const id of ['calculate', 'transform', 'references', 'repair']) {
    const field = ui.get<HTMLInputElement>('#' + id);
    expect(field.disabled).toBe(true);
    expect(field.checked).toBe(false);
  }
  const first = ui.get('#suggestions button');
  first.click();
  expect(ui.target.disabled).toBe(true);
  expect(requests[2]).toEqual({ dataset: 'schema', skill: true, messages: [{ role: 'user', content: first.textContent }] });
  ui.get('#stop').click();
  await ui.finished();
  ui.choose(0);
  ui.get('.notice button').click();
  await ui.finished();
  expect(requests[3]).toEqual(requests[2]);
  expect(ui.target.value).toBe('dataset');
  expect(ui.count()).toBe(2);
  expect(ui.get('[data-figure="0"] h2').textContent).toBe('每日订单');
  expect(ui.get('[data-figure="1"] h2').textContent).toContain('实收');
  ui.get('#suggestions button:last-child').click();
  await ui.finished();
  expect(requests[4].messages).toHaveLength(1);
  expect(ui.count()).toBe(2);
  const answer = ui.get('.assistant:last-child .answer').textContent;
  expect(resolveQuery(totals)).toEqual({ text: answer });
  expect(ui.get('#archive-notice').hidden).toBe(true);
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(requests).toHaveLength(5);
  expect(restored.target.value).toBe('dataset');
  expect(restored.get('.assistant:last-child .answer').textContent).toBe(answer);
  restored.choose(1);
  expect(restored.get('#dataset-hint').hidden).toBe(true);
  expect(restored.get<HTMLInputElement>('#transform').disabled).toBe(false);
  restored.get('.new-chat').click();
  expect(restored.target.value).toBe('new');
  expect(Array.from(restored.target.options, (option) => option.value)).toEqual(['new', 'dataset']);
});

it('门店查询不改写普通对话历史，刷新后仍可按图号追问查询结果', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const trace = { model: 'demo', skill: true };
  const grouped = { datasetId: DATASET_ID, metric: '实收', groupBy: '城市' };
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json(trace);
    const request: ChatRequest = JSON.parse(String(init.body));
    requests.push(request);
    const text = request.messages.at(-1)!.content;
    if (text === '未提供数据') return new Response(streamEvents({ type: 'error', message: '没有明细', feedback: '请补全记录' }));
    if (!request.dataset) return new Response(streamEvents({ type: 'text', text: '回复' + text }, { type: 'done' }));
    const args = text === '城市实收' ? grouped : { datasetId: DATASET_ID, metric: '退款' };
    const result = resolveQuery(args);
    const tool = { name: 'query_dataset', arguments: JSON.stringify(args) };
    return new Response(streamEvents({ type: 'trace', trace: { ...trace, dataset: 'schema', tool } }, { type: 'view' in result ? 'chart' : 'text', ...result }, { type: 'done' }));
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  for (const [target, text] of [
    [0, '订单'],
    [0, '未提供数据'],
    ['dataset', '全年退款'],
    [0, '继续看订单'],
    ['dataset', '城市实收'],
  ] as const) {
    ui.choose(target);
    ui.ask(text);
    await ui.finished();
  }
  expect(requests[3].messages.map((m) => m.content)).toEqual(['订单', '回复订单', '继续看订单']);
  expect(requests[3].view?.source).toBe('daily');
  expect(requests[3]).not.toHaveProperty('feedback');
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  restored.choose(1);
  restored.ask('查看这些城市');
  await restored.finished();
  expect(requests[5].messages.map((m) => m.content)).toEqual(['订单', '回复订单', '继续看订单', '回复继续看订单', '查看这些城市']);
  expect(resolveQuery(grouped)).toMatchObject({ view: requests[5].view });
  expect(requests[5]).not.toHaveProperty('dataset');
});

it('经门店菜单重试旧图，下一次追问和回放仍指向用户最后选择的图', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const view = { source: 'channel', chart: orderChart('channel', ['周一', '周二'], 'bar'), selection: [] };
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: 'demo' });
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 2) return new Response(streamEvents({ type: 'error', message: '回复中断' }));
    if (requests.length === 3) return new Response(streamEvents({ type: 'text', text: '每日订单' }, { type: 'done' }));
    const chart = requests.length === 1 ? view.chart : { ...view.chart, mark: 'line' };
    return new Response(streamEvents({ type: 'chart', view: { ...view, chart }, caption: chart.title }, { type: 'done' }));
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  ui.ask('新增渠道图');
  await ui.finished();
  ui.choose(0);
  ui.ask('图中有哪些订单？');
  await ui.finished();
  ui.choose(1);
  ui.choose('dataset');
  ui.get('.notice button').click();
  await ui.finished();
  expect(requests[2]).toEqual(requests[1]);
  expect(requests[2].view?.source).toBe('daily');
  expect(requests[2]).not.toHaveProperty('retryFocus');
  expect(ui.target.value).toBe('1');
  expect(ui.get('#dataset-hint').hidden).toBe(true);
  expect(ui.get('#request-drawing')).toBeNull();
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(restored.target.value).toBe('1');
  restored.get('#history').click();
  Array.from(frame.contentDocument!.querySelectorAll('button'))
    .find((button) => button.textContent === '回放')!
    .click();
  const step = restored.get<HTMLInputElement>('#step');
  step.value = step.max;
  step.dispatchEvent(new Event('input'));
  expect(restored.target.value).toBe('1');
  restored.get('#exit-replay').click();
  expect(requests).toHaveLength(3);
  restored.ask('改折线');
  await restored.finished();
  expect(requests[3].view).toEqual(view);
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ replace: { figure: 1, revision: 0 } });
  expect(restored.get('[data-figure="0"] h2').textContent).toBe('每日订单');
});

it('计算参数缺失时清除数字草稿，重开仍显示失败原因、工具和用量', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const trace = { model: 'demo', skill: true, calculate: true, tool: { name: 'calculate_chart', arguments: JSON.stringify({ operation: 'sum', series: '订单量' }) }, usage: { input: 24, output: 9, total: 33 } };
  const draft = '本周合计为 12345 单。';
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: trace.model });
    requests.push(JSON.parse(String(init.body)));
    return new Response(streamEvents({ type: 'text', text: draft }, { type: 'trace', trace }, { type: 'error', message: '计算参数无效' }));
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  ui.choose(0);
  ui.get('#calculate').click();
  ui.ask('本周合计多少？');
  await ui.finished();
  const check = (page: ReturnType<typeof controls>) => {
    expect(page.get('.assistant:last-child').textContent).not.toContain(draft);
    expect(page.get('.notice').textContent).toContain('计算参数无效');
    expect(page.get('.turn-details').textContent).toContain('calculate_chart');
    expect(page.get('.turn-details').dataset.total).toBe('33');
    expect(page.count()).toBe(1);
  };
  check(ui);
  expect(requests[0]).not.toHaveProperty('decimalMath');
  expect(createArchive().current()?.events.at(-2)).toMatchObject({ calculate: true, decimalMath: true });
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ status: 'error', text: '', modelText: '', trace, feedback: expect.stringContaining('计算参数无效') });
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  check(restored);
  expect(requests).toHaveLength(1);
});

it('选区和提问标签列出不连续的日期，连续多日才显示首尾范围', async ({ onTestFinished }) => {
  const dates = ['周一', '周三', '周五', '周日'];
  const days = orders.map(({ day }) => day);
  const replies = [
    { labels: dates, selection: dates },
    { labels: days, selection: days.slice(1, 5) },
  ];
  const frame = await mountPage(async (_url, init) => {
    if (!init) return Response.json({ model: 'demo' });
    const { labels, selection } = replies.shift()!;
    const view = { source: 'daily', chart: orderChart('daily', labels, 'bar'), selection };
    return new Response(streamEvents({ type: 'chart', view, caption: view.chart.title }, { type: 'done' }));
  });
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  ui.choose(0);
  ui.ask('只看周一、周三、周五和周日，全部选中');
  await ui.finished();
  expect(ui.get('#context').textContent).toContain(dates.join('、'));
  ui.ask('恢复整周并选中周二至周五');
  await ui.finished();
  expect(ui.get('.question:last-of-type small').textContent).toContain(dates.join('、'));
  expect(ui.get('#context').textContent).toContain('周二 至 周五');
});

it('模型声称完成修改却只发了文字，摘要标明实际未改图', async ({ onTestFinished }) => {
  const trace = { model: 'demo', skill: true };
  const requests: ChatRequest[] = [];
  const frame = await mountPage(async (_url, init) => {
    if (!init) return Response.json(trace);
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 1) return new Response(streamEvents({ type: 'text', text: '已改为折线图。' }, { type: 'trace', trace }, { type: 'done' }));
    const view = {
      source: 'daily',
      chart: orderChart(
        'daily',
        orders.map((row) => row.day),
        'line',
      ),
      selection: [],
    };
    return new Response(streamEvents({ type: 'chart', view, caption: '每日订单' }, { type: 'done' }));
  });
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  ui.choose(0);
  const canvas = ui.get('.plot canvas');
  ui.ask('改为折线图');
  await ui.finished();
  expect(ui.get('.assistant:last-child .turn-details summary').textContent).toContain('仅文字，未改图');
  expect(ui.get('.plot canvas')).toBe(canvas);
  expect(ui.count()).toBe(1);
  expect(createArchive().current()?.events.at(-1)).not.toHaveProperty('replace');
  const draw = '请调用绘图工具，按上一条要求改图';
  const follow = () => ui.get<HTMLButtonElement>('.assistant:last-child .turn-details button');
  expect(ui.get('#suggestions').textContent).not.toContain(draw);
  ui.get('.turn-details summary').click();
  expect(follow().textContent).toBe(draw);
  ui.target.value = 'new';
  ui.target.dispatchEvent(new Event('change'));
  expect(follow()).toBeNull();
  ui.choose(0);
  expect(requests).toHaveLength(1);
  follow().click();
  await ui.finished();
  expect(requests).toHaveLength(2);
  expect(requests[1].messages.at(-1)?.content).toBe(draw);
  expect(requests[1].view).toEqual(requests[0].view);
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ replace: { figure: 0, revision: 0 }, view: { chart: { mark: 'line' } } });
  expect(ui.get('#request-drawing')).toBeNull();
});

it('澄清替换草稿，重开不重发，补充信息后沿用原图、选区和澄清问题', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const prompt = '只看这天的明细';
  const question = '要看哪些渠道？';
  const follow = '对比 App 和 Web';
  const tool = { name: 'ask_clarification', arguments: JSON.stringify({ question }) };
  const trace = { model: 'demo', skill: true, tool, usage: { input: 20, output: 5, total: 25 } };
  const view = { source: 'channel', chart: orderChart('channel', ['周一'], 'bar'), selection: [] };
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: trace.model });
    requests.push(JSON.parse(String(init.body)));
    if (requests.length > 1) return new Response(streamEvents({ type: 'chart', view, caption: '渠道明细' }, { type: 'done' }));
    return new Response(
      new ReadableStream({
        start(controller) {
          stream = controller;
        },
      }),
    );
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  ui.choose(0);
  const canvas = ui.get('.plot canvas');
  const plot = ui.get('[role=listbox]');
  for (const key of ['Home', 'Enter']) plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  ui.ask(prompt);
  const answer = () => ui.get('.assistant:last-child .answer').textContent;
  const send = (...events: unknown[]) => stream.enqueue(new TextEncoder().encode(streamEvents(...events)));
  send({ type: 'text', text: '临时草稿' });
  await expect.poll(answer).toBe('临时草稿');
  send({ type: 'trace', trace });
  await expect.poll(answer).not.toContain('临时草稿');
  send({ type: 'text', text: question }, { type: 'done' });
  stream.close();
  await ui.finished();
  expect(answer()).toBe(question);
  expect(ui.count()).toBe(1);
  expect(ui.get('.assistant:first-child canvas')).toBe(canvas);
  expect(ui.get('.turn-details summary').textContent).toContain('25 tokens · 澄清详情');
  expect(ui.get('#request-drawing')).toBeNull();
  expect(ui.get('.turn-details').textContent).not.toContain('临时草稿');
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ status: 'ok', text: question, modelText: question, trace });
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(requests).toHaveLength(1);
  expect(restored.target.value).toBe('0');
  expect(restored.get('tr.selected td').textContent).toBe('周一');
  expect(restored.get('.assistant:last-child .answer').textContent).toBe(question);
  restored.ask(follow);
  await restored.finished();
  expect(requests[1].messages).toEqual([
    { role: 'user', content: prompt },
    { role: 'assistant', content: question },
    { role: 'user', content: follow },
  ]);
  expect(requests[1].view).toEqual(requests[0].view);
  expect(requests[1].view).toMatchObject({ source: 'daily', selection: ['周一'] });
  expect(restored.count()).toBe(1);
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ replace: { figure: 0, revision: 1 }, view });
});

it('自动纠错只提交最终图表与说明，重开后保留两次调用的详情和合计用量', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const question = '改成折线';
  const caption = '已切换到折线图';
  const view = { source: 'daily', chart: orderChart('daily', ['周一'], 'line'), selection: [] };
  const tool = { name: 'draw_chart', arguments: '{"mark":"line"}' };
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: repairTrace.model });
    requests.push(JSON.parse(String(init.body)));
    if (requests.length > 1) return new Response(streamEvents({ type: 'text', text: '收到' }, { type: 'done' }));
    return new Response(streamEvents({ type: 'text', text: '无效的初稿' }, { type: 'trace', trace: repairTrace }, { type: 'text', text: '第二次生成的文字' }, { type: 'trace', trace: { ...repairTrace, tool, usage: { input: 30, output: 5, total: 35 } } }, { type: 'chart', view, caption }, { type: 'done' }));
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  frame.width = '360';
  const ui = controls(frame);
  await ui.finished();
  const repair = ui.get<HTMLInputElement>('#repair');
  expect(repair.checked).toBe(false);
  expect(repair.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(ui.get('#repair-hint').textContent).toContain('最多额外调用一次模型');
  expect(frame.contentDocument!.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  repair.click();
  ui.choose(0);
  ui.ask(question);
  await ui.finished();
  expect(requests[0].repair).toBe(true);
  expect(ui.count()).toBe(1);
  expect(ui.get('.assistant:last-child .answer').textContent).toBe(caption);
  expect(createArchive().current()?.events).toMatchObject([
    { type: 'ask', repair: true },
    { type: 'answer', status: 'ok', modelText: '', replace: { figure: 0, revision: 0 } },
  ]);

  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(restored.get<HTMLInputElement>('#repair').checked).toBe(false);
  const details = restored.get('.turn-details');
  expect(details.dataset).toMatchObject({ input: '50', output: '8', total: '58' });
  expect(details.textContent).toContain('58 tokens');
  expect(details.textContent).toContain(repairTrace.repair.tool.arguments);
  expect(details.textContent).toContain(repairTrace.repair.reason);
  expect(details.textContent).toContain(tool.arguments);
  expect(details.textContent).not.toContain('无效的初稿');
  restored.get('#history').click();
  Array.from(frame.contentDocument!.querySelectorAll('button'))
    .find((button) => button.textContent === '回放')!
    .click();
  restored.get('#next-step').click();
  restored.get('#next-step').click();
  expect(restored.get('.turn-details').dataset.total).toBe('58');
  expect(restored.get('.assistant:last-child .answer').textContent).toBe(caption);
  restored.get('#exit-replay').click();
  expect(restored.get<HTMLInputElement>('#repair').checked).toBe(false);
  restored.ask('继续');
  await restored.finished();
  expect(requests).toHaveLength(2);
  expect(requests[1]).not.toHaveProperty('repair');
  expect(requests[1].messages.map((message) => message.content)).toEqual([question, caption, '继续']);
  expect(requests[1].view).toEqual(view);
});

it('自动纠错中停止或再次校验失败均保留原图，重试按当前勾选请求并沿用原问题', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const feedback = '仍不能绘制';
  let signal: AbortSignal;
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: repairTrace.model });
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 1) {
      signal = init.signal!;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(streamEvents({ type: 'text', text: '错误初稿' }, { type: 'trace', trace: repairTrace })));
            signal.addEventListener('abort', () => controller.close(), { once: true });
          },
        }),
      );
    }
    if (requests.length === 2) {
      return new Response(streamEvents({ type: 'trace', trace: repairTrace }, { type: 'text', text: '未通过校验的文字' }, { type: 'trace', trace: { ...repairTrace, tool: { name: 'draw_chart', arguments: '{}' } } }, { type: 'error', message: '纠错失败', feedback }));
    }
    return new Response(streamEvents({ type: 'text', text: '收到' }, { type: 'done' }));
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  const repair = ui.get<HTMLInputElement>('#repair');
  const canvas = ui.get('canvas');
  repair.click();
  ui.choose(0);
  ui.ask('重画订单');
  const answer = () => ui.get('.assistant:last-child .answer').textContent;
  await expect.poll(answer).toBe('绘图参数校验失败，正在自动纠错…');
  expect(repair.disabled).toBe(true);
  ui.get('#stop').click();
  await ui.finished();
  expect(signal!.aborted).toBe(true);
  expect(repair.disabled).toBe(false);
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ status: 'stopped', text: '', modelText: '', trace: repairTrace });
  expect(ui.get('.turn-details').dataset.total).toBeUndefined();
  ui.get('.notice button').click();
  await ui.finished();
  expect(requests[1]).toEqual(requests[0]);
  expect(answer()).toBe('');
  expect(ui.get('.notice').textContent).toContain('纠错失败');
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ status: 'error', text: '', modelText: '', feedback });
  expect(ui.get('.turn-details summary').textContent).not.toContain('tokens');
  expect(ui.get('.assistant:first-child canvas')).toBe(canvas);
  expect(ui.count()).toBe(1);
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(restored.get<HTMLInputElement>('#repair').checked).toBe(false);
  restored.get('.notice button').click();
  await restored.finished();
  expect(requests).toHaveLength(3);
  expect(requests[2]).not.toHaveProperty('repair');
  expect(requests[2]).toMatchObject({ view: requests[0].view, messages: requests[0].messages, feedback: { question: '重画订单', reason: feedback } });
});

it('跨轮更新指定的旧图，复用画布并保留另一张图，重开与前后回放均不发对话', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const replies = [
    { source: 'daily', chart: orderChart('daily', ['周日'], 'area'), selection: [] },
    { source: 'channel', chart: orderChart('channel', ['周一', '周二'], 'bar'), selection: ['周二'] },
    { source: 'daily', chart: orderChart('daily', ['周二'], 'line'), selection: [] },
  ];
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: 'deepseek-test' });
    const view = replies[requests.length];
    requests.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ type: 'chart', view, caption: view.chart.title }) + '\n{"type":"done"}\n');
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  expect(ui.target.value).toBe('new');
  const canvas = ui.get('.plot canvas');
  ui.ask('看周日');
  await ui.finished();
  const other = ui.get('[data-figure="1"] canvas');
  ui.choose(0);
  ui.ask('前两天的渠道，选中周二');
  await ui.finished();
  expect(requests[1].view).toMatchObject({ chart: { labels: orders.map(({ day }) => day) } });
  expect(requests[1]).not.toHaveProperty('target');
  expect(ui.get('#context').textContent).toContain('周二');
  expect(ui.get('.assistant:last-child canvas')).toBe(canvas);
  expect(ui.get('.assistant:first-child .figure-link').textContent).toContain('图 1');
  expect(ui.count()).toBe(2);
  ui.ask('只看选中的总量');
  await ui.finished();
  expect(requests[2].view).toEqual(replies[1]);
  expect(ui.get('.assistant:last-child canvas')).toBe(canvas);
  expect(ui.get('[data-figure="1"] canvas')).toBe(other);
  expect(Array.from(ui.target.options, (option) => option.value)).toEqual(['new', 'dataset', '0', '1']);
  expect(ui.get('#archive-notice').hidden).toBe(true);
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ replace: { figure: 0, revision: 1 } });

  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(restored.count()).toBe(2);
  expect(restored.target.value).toBe('0');
  expect(restored.get('[data-figure="0"] tbody td').textContent).toBe('周二');
  restored.get('#history').click();
  Array.from(frame.contentDocument!.querySelectorAll('button'))
    .find((b) => b.textContent === '回放')!
    .click();
  const step = restored.get<HTMLInputElement>('#step');
  step.value = step.max;
  step.dispatchEvent(new Event('input'));
  restored.get('#previous-step').click();
  expect(restored.get('[data-figure="0"] h2').textContent).toBe(replies[1].chart.title);
  expect(restored.get('[data-figure="0"] tbody tr.selected td').textContent).toBe('周二');
  restored.get('#next-step').click();
  expect(restored.get('[data-figure="0"] h2').textContent).toBe(replies[2].chart.title);
  expect(restored.count()).toBe(2);
  restored.get('#exit-replay').click();
  expect(requests).toHaveLength(3);
});

it('旧回复、重试和另一份数据不会覆盖用户刚调整的图表', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  let reply!: (response: Response) => void;
  const frame = await mountPage(async (_url, init) => {
    if (!init) return Response.json({ model: 'test' });
    requests.push(JSON.parse(String(init.body)));
    return new Promise<Response>((resolve) => {
      reply = resolve;
    });
  });
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  const answer = (view: unknown) => reply(new Response(JSON.stringify({ type: 'chart', caption: '结果', view }) + '\n{"type":"done"}\n'));
  const view = { source: 'channel', chart: orderChart('channel', ['周一'], 'line'), selection: [] };
  ui.choose(0);
  ui.ask('改成折线');
  expect(ui.target.disabled).toBe(true);
  const plot = ui.get('[role=listbox]');
  for (const key of ['Home', 'Enter']) plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  answer(view);
  await ui.finished();
  expect(ui.get('.assistant:last-child .notice').textContent).toContain('另存为图 2');
  expect(ui.get('#context').textContent).toContain('周一');
  expect(ui.get('[data-figure="0"] tr.selected td').textContent).toBe('周一');
  ui.ask('重试场景');
  answer({ ...view, selection: ['无效'] });
  await ui.finished();
  expect(ui.count()).toBe(2);
  expect(ui.get('.assistant:last-child .notice').textContent).toContain('已保留原图');
  ui.get('[data-figure="0"] .table-toggle').click();
  ui.get('.notice button').click();
  expect(requests[2]).toEqual(requests[1]);
  answer(view);
  await ui.finished();
  expect(ui.count()).toBe(3);
  expect(ui.get('[data-figure="0"] .data:not([hidden])')).toBeTruthy();
  ui.ask('画另一份数据');
  answer({ source: 'custom', chart: { title: '收入', unit: '元', labels: ['一月'], series: [{ name: '收入', values: [25] }], mark: 'bar' }, selection: [] });
  await ui.finished();
  expect(ui.get('.assistant:last-child .notice').textContent).toContain('数据来源');
  expect(ui.count()).toBe(4);
  expect(ui.target.value).toBe('0');
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ status: 'ok', activate: false });
});

it('本地示例可连续修改、按选区缩小范围或新增另一张图，不发 POST', async ({ onTestFinished }) => {
  let posts = 0;
  const frame = await mountPage(async (_url, init) => {
    if (init) posts++;
    return Response.json({ model: null });
  });
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  expect(ui.get('#repair').getBoundingClientRect().width).toBe(0);
  expect(ui.get('#repair-hint').hidden).toBe(true);
  const canvas = ui.get('canvas');
  ui.choose(0);
  ui.get('#suggestions button').click();
  await ui.finished();
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ replace: { figure: 0, revision: 0 }, view: { chart: { mark: 'bar' } } });
  const plot = ui.get('[role=listbox]');
  for (const key of ['Home', 'Enter']) plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  ui.get('#suggestions button:last-child').click();
  await ui.finished();
  expect(ui.get('canvas')).toBe(canvas);
  expect(frame.contentDocument!.querySelectorAll('tbody tr')).toHaveLength(1);
  expect(ui.count()).toBe(1);
  ui.target.value = 'new';
  ui.target.dispatchEvent(new Event('change'));
  ui.get('#suggestions button').click();
  await ui.finished();
  expect(ui.count()).toBe(2);
  expect(posts).toBe(0);
});

it('对话中追加配图、切换图种和回放，数值图与配图互不覆盖', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const nodes = [
    { id: 'app', label: '客户端' },
    { id: 'auth', label: '登录服务' },
  ];
  const edges = [{ from: 'app', to: 'auth', label: '登录' }];
  const first = { source: 'diagram', diagram: { kind: 'flowchart', title: '用户登录', nodes, edges } };
  const second = { source: 'diagram', diagram: { kind: 'sequence', title: '登录消息', nodes, edges: [...edges, { from: 'auth', to: 'app', label: '确认' }] } };
  const invalid = { source: 'diagram', diagram: { ...second.diagram, edges: [{ from: 'bad', to: 'app', label: '无效' }] } };
  const views = [first, second, invalid, { source: 'daily', chart: orderChart('daily', ['周一'], 'bar'), selection: [] }];
  const respond = async (_url: string, init?: RequestInit) => {
    if (!init) return Response.json({ model: 'deepseek-test' });
    const view = views[requests.length];
    requests.push(JSON.parse(String(init.body)));
    const tool = { name: view.source === 'diagram' ? 'draw_diagram' : 'draw_chart', arguments: '{}' };
    return new Response([{ type: 'trace', trace: { model: 'deepseek-test', skill: true, tool } }, { type: 'chart', view, caption: '结果' }, { type: 'done' }].map((event) => JSON.stringify(event) + '\n').join(''));
  };
  let frame = await mountPage(respond);
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  await ui.finished();
  const canvas = ui.get('canvas');
  ui.ask('画登录流程图');
  await ui.finished();
  await expect.poll(() => ui.get('.diagram-host svg')?.textContent, { timeout: 5000 }).toContain('登录服务');
  expect(ui.get('.assistant:last-child .turn-details pre').textContent).toContain('draw_diagram');
  const card = ui.get('.diagram-panel');
  ui.choose(1);
  ui.get('.diagram-panel .table-toggle').click();
  expect(ui.get('.diagram-panel .data').hidden).toBe(false);
  ui.ask('改成时序图并增加应答');
  await ui.finished();
  expect(requests[1].view).toEqual(first);
  expect(requests[1]).not.toHaveProperty('target');
  expect(ui.get('.diagram-panel')).toBe(card);
  expect(ui.get('.diagram-panel .data').hidden).toBe(true);
  expect(ui.get('.diagram-host svg').textContent).toContain('确认');
  expect(ui.target.value).toBe('1');
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ replace: { figure: 1, revision: 1 } });
  ui.ask('改个标签');
  await ui.finished();
  expect(ui.count()).toBe(2);
  expect(ui.get('.assistant:last-child .notice').textContent).toContain('保留原图');
  ui.ask('改成周一订单');
  await ui.finished();
  expect(requests[3].view).toEqual(second);
  expect(ui.count()).toBe(3);
  expect(ui.get('[data-figure="0"] canvas')).toBe(canvas);
  expect(ui.get('.diagram-panel')).toBe(card);
  expect(ui.target.value).toBe('1');
  frame.remove();
  frame = await mountPage(respond);
  const restored = controls(frame);
  await restored.finished();
  expect(restored.count()).toBe(3);
  expect(restored.get('.diagram-panel h2').textContent).toBe('登录消息');
  restored.get('#history').click();
  Array.from(frame.contentDocument!.querySelectorAll('button'))
    .find((b) => b.textContent === '回放')!
    .click();
  const step = restored.get<HTMLInputElement>('#step');
  step.value = '3';
  step.dispatchEvent(new Event('input'));
  expect(restored.get('.diagram-panel h2').textContent).toBe('用户登录');
  expect(restored.get('.diagram-panel .data').hidden).toBe(false);
  step.value = '5';
  step.dispatchEvent(new Event('input'));
  await expect.poll(() => restored.get('.diagram-host svg title')?.textContent).toBe('登录消息');
  expect(restored.get('.diagram-panel .data').hidden).toBe(true);
  expect(requests).toHaveLength(4);
});

it('离线配图按当前定义切换方向和图种，不访问模型', async ({ onTestFinished }) => {
  let posts = 0;
  const frame = await mountPage(async (_url, init) => {
    if (init) posts++;
    return Response.json({ model: null });
  });
  onTestFinished(() => frame.remove());
  const ui = controls(frame);
  const run = async (name: string) => {
    await ui.finished();
    Array.from(frame.contentDocument!.querySelectorAll('#suggestions button'))
      .find((button) => button.textContent === name)!
      .dispatchEvent(new MouseEvent('click'));
    await ui.finished();
  };
  frame.width = '360';
  await run('支付时序图');
  await expect.poll(() => ui.get('.diagram-host svg')?.textContent, { timeout: 5000 }).toContain('通知结果');
  expect(frame.contentDocument!.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  const host = ui.get('.diagram-host');
  expect(host.scrollWidth).toBeGreaterThan(host.clientWidth);
  ui.choose(1);
  await run('改成流程图');
  await run('改为横向');
  expect(createArchive().current()?.events.at(-1)).toMatchObject({ view: { diagram: { direction: 'LR' } } });
  await run('改成时序图');
  expect(ui.get('.diagram-panel .subtitle').textContent).toContain('时序图');
  await run('改成架构图');
  expect(ui.get('.diagram-panel .subtitle').textContent).toContain('架构图');
  expect(ui.get('.diagram-host svg').textContent).toContain('通知结果');
  expect(ui.count()).toBe(2);
  expect(posts).toBe(0);
});
