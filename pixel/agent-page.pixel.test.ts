import { beforeEach, expect, it } from 'vitest';

import page from '../playground/agent/index.html?raw';
import { createArchive } from '../playground/agent/src/archive';
import { API_PATH, orderChart } from '../playground/agent/src/protocol';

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

function mountPage(respond: (url: string, init?: RequestInit) => Promise<Response>) {
  const frame = document.createElement('iframe');
  frame.width = '760';
  frame.height = '780';
  Object.assign(frame, { respond });
  const shell = page.replace('<script src="../theme-boot.js"></script>', '<base href="/playground/agent/"><script>window.fetch=frameElement.respond</script>');
  expect(shell).toContain('window.fetch=frameElement.respond');
  frame.srcdoc = shell;
  document.body.append(frame);
  return frame;
}

it('Agent 页面将选区带入追问，停止后按原请求重试，新对话中断未完成的回复', async ({ onTestFinished }) => {
  const requests: ChatRequest[] = [];
  const signals: AbortSignal[] = [];
  const days = ['周二', '周三'];
  const view = { source: 'channel', chart: orderChart('channel', days, 'bar'), selection: [] };
  const caption = '两天的渠道明细';
  const frame = mountPage(async (url, init) => {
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

  let frame = mountPage(respond);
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
  frame = mountPage(respond);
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
  frame = mountPage(respond);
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
