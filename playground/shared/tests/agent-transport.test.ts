// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAX_BODY_BYTES, MAX_HISTORY, orderChart, totalUsage } from '../../agent/src/protocol';
import { chat, ChatError, getModel, nextRequest } from '../../agent/src/transport';

import type { ChatEvent, ChatMessage, View } from '../../agent/src/protocol';

const view: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二'], 'line'), selection: ['周一'] };
const request = nextRequest([], '查看周一', view);
const chart: ChatEvent = { type: 'chart', view, caption: '周一的数据' };
const done: ChatEvent = { type: 'done' };

afterEach(() => vi.unstubAllGlobals());

function mockStream(...events: ChatEvent[]) {
  const bytes = new TextEncoder().encode(events.map((e) => JSON.stringify(e) + '\n').join(''));
  const body = new ReadableStream({
    start(controller) {
      const cut = bytes.findIndex((b) => b > 127) + 1;
      controller.enqueue(bytes.slice(0, cut));
      controller.enqueue(bytes.slice(cut));
      controller.close();
    },
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
}

describe('Agent 本地对话传输', () => {
  it('澄清工具只接受记录后的一条完整问题，不能混入绘图或纠错', async () => {
    const question = '要查看哪个指标？';
    const tool = { name: 'ask_clarification' as const, arguments: JSON.stringify({ question: ' ' + question + ' ' }) };
    const trace = { model: 'demo', skill: true, tool };
    const call: ChatEvent = { type: 'trace', trace };
    const text: ChatEvent = { type: 'text', text: question };
    const draft: ChatEvent = { type: 'text', text: '正在作图' };
    const events: ChatEvent[] = [];
    mockStream(draft, call, text, done);
    const reply = await chat(
      request,
      new AbortController().signal,
      (text) => events.push({ type: 'text', text }),
      (trace) => events.push({ type: 'trace', trace }),
    );
    expect(reply).toBeUndefined();
    expect(events).toEqual([draft, call, text]);
    const repair = { tool: { name: 'draw_chart' as const, arguments: '{}' }, reason: '数据无效' };
    const invalid: ChatEvent[][] = [
      [draft, call],
      [call, draft],
      [call, text, text],
      [chart, call, text],
      [call, text, chart],
      [{ type: 'trace', trace: { ...trace, tool: { ...tool, arguments: '{}' } } }, text],
      [{ type: 'trace', trace: { ...trace, repair } }, text],
    ];
    for (const stream of invalid) {
      mockStream(...stream, done);
      await expect(chat({ ...request, repair: true }, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    }
    const ctl = new AbortController();
    mockStream(call, text, done);
    await expect(chat(request, ctl.signal, vi.fn(), () => ctl.abort())).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('同一轮只接受一个有效的图表和图注', async () => {
    const invalid = { ...view, chart: { ...view.chart, series: [{ name: '伪造订单', values: [1, 2] }] } };
    for (const events of [[chart, chart], [{ ...chart, caption: ' ' }], [{ ...chart, view: invalid }]]) {
      mockStream(...events, done);
      await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow('已保留原图');
    }
  });
  it('保留工具参数和用量，单独传递校验反馈，下一轮可纠正', async () => {
    const trace = { model: 'deepseek-test', skill: false, tool: { name: 'draw_chart' as const, arguments: '{"scope":"selection"}' }, usage: { input: 123, output: 10, total: 133 } };
    const reason = '选区为空，请指定日期。';
    const receive = vi.fn();
    mockStream({ type: 'trace', trace }, { type: 'error', message: '保留原图', feedback: reason });
    await expect(chat(request, new AbortController().signal, vi.fn(), receive)).rejects.toMatchObject({ message: '保留原图', feedback: reason });
    expect(receive).toHaveBeenCalledWith(trace);
    const follow = nextRequest([], '改为周一', view, { skill: false, feedback: { question: '仅看选区', reason } });
    expect(follow).toEqual({ messages: [{ role: 'user', content: '改为周一' }], view, skill: false, feedback: { question: '仅看选区', reason } });
  });
  it('纠错只交付一张图，完整上报两次用量才合计，停止时不交付', async () => {
    const tool = { name: 'draw_chart' as const, arguments: '{}' };
    const usage = { input: 12, output: 3, total: 15 };
    const repair = { reason: '数据无效', tool, usage };
    const progress = { model: 'demo', skill: true, repair };
    const trace = { ...progress, tool, usage };
    const receive = vi.fn();
    const submit = nextRequest([], '查看周一', view, { repair: true });
    const stream: ChatEvent[] = [{ type: 'trace', trace: progress }, { type: 'trace', trace }, chart, done];
    mockStream(...stream);
    await expect(chat(submit, new AbortController().signal, vi.fn(), receive)).resolves.toEqual(chart);
    expect(receive.mock.calls).toEqual([[progress], [trace]]);
    expect(totalUsage(trace)).toEqual({ input: 24, output: 6, total: 30 });
    expect(totalUsage(progress)).toBeUndefined();
    expect(totalUsage({ ...trace, repair: { ...repair, usage: undefined } })).toBeUndefined();
    expect(totalUsage({ ...trace, repair: undefined })).toEqual(usage);
    mockStream(...stream);
    const ctl = new AbortController();
    await expect(chat(submit, ctl.signal, vi.fn(), () => ctl.abort())).rejects.toMatchObject({ name: 'AbortError' });
    mockStream(...stream);
    await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
  });

  it('拒绝把首轮文字、错配的工具或丢失的纠错记录当成成功', async () => {
    const tool = { name: 'draw_chart' as const, arguments: '{}' };
    const repair = { reason: '数据无效', tool };
    const progress = { model: 'demo', skill: true, repair };
    const trace = { ...progress, tool };
    const submit = { ...request, repair: true };
    for (const invalid of [
      { ...trace, model: 'other' },
      { ...trace, repair: { ...repair, usage: { input: 12, output: 3, total: 15 } } },
      { ...trace, repair: undefined },
      { ...trace, repair: { ...repair, reason: ' ' } },
      { ...trace, tool: { ...tool, name: 'draw_diagram' as const } },
      { ...trace, repair: { ...repair, tool: { ...tool, arguments: '[]' } } },
    ]) {
      mockStream({ type: 'trace', trace: progress }, { type: 'trace', trace: invalid }, chart, done);
      await expect(chat(submit, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    }
    mockStream({ type: 'text', text: '生成中' }, { type: 'trace', trace: progress }, done);
    await expect(chat(submit, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
  });

  it.each([1, 2300])('保留最近的完整问答和当前选区，单条问题 %i 字', (size) => {
    const history = Array.from({ length: MAX_HISTORY }, (_, i): ChatMessage => ({ role: i % 2 ? 'assistant' : 'user', content: '甲'.repeat(i % 2 ? size * 2 : size) + i }));
    const data = nextRequest(history, '这天呢', view);
    expect(data.messages.length).toBeLessThanOrEqual(MAX_HISTORY);
    expect(data.messages[0].role).toBe('user');
    expect(data.messages.slice(-2)).toEqual([history.at(-1), { role: 'user', content: '这天呢' }]);
    expect(data.view).toBe(view);
    expect(Buffer.byteLength(JSON.stringify(data))).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(history).toHaveLength(MAX_HISTORY);
  });

  it('逐段解码中文，在 done 到达时返回图表', async () => {
    mockStream({ type: 'text', text: '选中' }, { type: 'text', text: '一天' }, chart, done);
    const text: string[] = [];
    expect(await chat(request, new AbortController().signal, (delta) => text.push(delta))).toEqual(chart);
    expect(text).toEqual(['选中', '一天']);
  });

  it('纯文本回复正常结束，无须图表', async () => {
    mockStream({ type: 'text', text: '周一' }, done);
    await expect(chat(request, new AbortController().signal, vi.fn())).resolves.toBeUndefined();
  });

  it.each([[chart], [done], [chart, { type: 'error', message: '返回失败' }]] as ChatEvent[][])('未完成或报错时丢弃图表 %#', async (...events) => {
    mockStream(...events);
    await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
  });

  it('停止后不能提交已缓冲的图表', async () => {
    const ctl = new AbortController();
    mockStream({ type: 'text', text: '正在生成' }, chart, done);
    await expect(chat(request, ctl.signal, () => ctl.abort())).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('服务未配置时返回本地模式，失败请求展示服务端提示', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ model: null }))
        .mockResolvedValueOnce(Response.json({ message: '服务未配置' }, { status: 503 })),
    );
    expect(await getModel()).toBeNull();
    await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow('服务未配置');
  });
});
