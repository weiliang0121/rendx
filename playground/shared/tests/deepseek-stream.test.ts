// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';

import { DeepSeekError, streamDeepSeek } from '../../agent/server/deepseek';
import { chartTool, clarificationTool, diagramTool } from '../../agent/server/intent';

const DONE = 'data: [DONE]\n\n';
const event = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
const call = (args: string, name = 'draw_chart', index = 0) => ({ index, type: 'function', function: { name, arguments: args } });
const tools = (...tool_calls: object[]) => event({ tool_calls }, 'tool_calls');
const request = (signal = new AbortController().signal) => ({
  apiKey: 'mock-token',
  model: 'mock-model',
  messages: [{ role: 'user' as const, content: '画图' }],
  tools: [chartTool],
  onText: vi.fn(),
  onUsage: vi.fn(),
  signal,
});

function mockResponse(body: BodyInit | null, status = 200) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(body, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DeepSeek 流式对话', () => {
  it('逐字节读取中文、CRLF、心跳与工具参数，只转发正文', async () => {
    const frames = [': keep-alive\n\n', event({ role: 'assistant', reasoning_content: '内部推理' }), event({ content: '好' }), event({ content: '的' }), event({ tool_calls: [{ ...call('{"title":'), id: 'id1' }] }), event({ tool_calls: [{ index: 0, function: { arguments: '"周一"}' } }] }), event({}, 'tool_calls'), 'data: {"choices":[],"usage":{}}\n\n', DONE];
    const sse = frames.join('').replaceAll('\n', '\r\n');
    const fetch = mockResponse(
      new ReadableStream({
        start(controller) {
          for (const byte of new TextEncoder().encode(sse)) controller.enqueue(Uint8Array.of(byte));
          controller.close();
        },
      }),
    );
    const options = request();
    await expect(streamDeepSeek(options)).resolves.toEqual({ tool: { name: 'draw_chart', arguments: '{"title":"周一"}' }, args: { title: '周一' } });
    expect(options.onText.mock.calls).toEqual([['好'], ['的']]);
    expect(options.onUsage).not.toHaveBeenCalled();
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal: options.signal, headers: { Authorization: 'Bearer mock-token' } });
    expect(JSON.parse(String(init?.body))).toEqual({ model: options.model, messages: options.messages, tools: options.tools, tool_choice: 'auto', thinking: { type: 'disabled' }, stream: true, stream_options: { include_usage: true }, max_tokens: 3072 });
  });

  it('提供两种工具时按分片拼接名称和参数，只交付模型选中的一次调用', async () => {
    const options = { ...request(), tools: [chartTool, diagramTool] };
    const fetch = mockResponse(event({ tool_calls: [call('{ "kind": ', 'draw_')] }) + tools(call('"sequence" }', 'diagram')) + DONE);
    await expect(streamDeepSeek(options)).resolves.toEqual({ tool: { name: 'draw_diagram', arguments: '{ "kind": "sequence" }' }, args: { kind: 'sequence' } });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toMatchObject({ tools: options.tools, tool_choice: 'auto' });
  });

  it.each([tools(call('{}'), call('{}', 'draw_diagram', 1)), event({ tool_calls: [call('{')] }) + tools(call('}', 'draw_diagram')), event({ tool_calls: [call('{', 'draw_diagram')] }) + tools(call('}', 'draw_chart', 1))])('同时提供两种工具时仍拒绝混合调用 %#', async (frames) => {
    mockResponse(frames + DONE);
    await expect(streamDeepSeek({ ...request(), tools: [chartTool, diagramTool] })).rejects.toBeInstanceOf(DeepSeekError);
  });

  it('仅返回服务端报告的三项 token 数和工具原始参数，忽略其他上游字段', async () => {
    const usage = { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16, extra: '内部信息' };
    const args = '{ "source" : "daily" }';
    mockResponse(tools(call(args)) + 'data: ' + JSON.stringify({ choices: [], usage }) + '\n\n' + DONE);
    const options = request();
    await expect(streamDeepSeek(options)).resolves.toEqual({ tool: { name: 'draw_chart', arguments: args }, args: { source: 'daily' } });
    expect(options.onUsage.mock.calls).toEqual([[{ input: 12, output: 4, total: 16 }]]);
  });

  it.each([{}, { prompt_tokens: 1, completion_tokens: -1, total_tokens: 0 }, { prompt_tokens: '1', completion_tokens: 2, total_tokens: 3 }])('忽略不完整或无效的 token 数 %#', async (usage) => {
    mockResponse(event({ content: '好' }, 'stop') + 'data: ' + JSON.stringify({ choices: [], usage }) + '\n\n' + DONE);
    const options = request();
    await expect(streamDeepSeek(options)).resolves.toBeUndefined();
    expect(options.onUsage).not.toHaveBeenCalled();
  });

  it('澄清和绘图共用单次工具约束，将混合调用与服务中断分开', async () => {
    const args = '{"question":"每箱多少件？"}';
    const ask = call(args, 'ask_clarification');
    const available = [chartTool, diagramTool, clarificationTool];
    mockResponse(tools(ask) + DONE);
    await expect(streamDeepSeek({ ...request(), tools: available })).resolves.toMatchObject({ tool: { name: 'ask_clarification' }, args: { question: '每箱多少件？' } });
    mockResponse(tools(ask, call('{}', 'draw_chart', 1)) + DONE);
    await expect(streamDeepSeek({ ...request(), tools: available })).rejects.toMatchObject({ code: 'multiple-tools' });
    mockResponse(tools(call('[')) + DONE);
    await expect(streamDeepSeek(request())).rejects.toMatchObject({ code: 'invalid-tool' });
    mockResponse(tools(ask));
    await expect(streamDeepSeek({ ...request(), tools: available })).rejects.not.toHaveProperty('code');
  });

  it('纯文本可以正常结束，无需触发绘图', async () => {
    mockResponse('data: ' + JSON.stringify({ choices: [{ delta: { content: '请提供数据' }, finish_reason: 'stop' }], usage: { prompt_tokens: 11, completion_tokens: 2, total_tokens: 13 } }) + '\n\n' + DONE);
    const options = request();
    await expect(streamDeepSeek(options)).resolves.toBeUndefined();
    expect(options.onText).toHaveBeenCalledWith('请提供数据');
    expect(options.onUsage.mock.calls).toEqual([[{ input: 11, output: 2, total: 13 }]]);
  });

  it.each([
    ['空响应', ''],
    ['只有推理', event({ reasoning_content: 'hidden' }, 'stop') + DONE],
    ['缺失结束原因', event({ tool_calls: [call('{}')] }) + DONE],
    ['缺失结束标记', tools(call('{}'))],
    ['返回用量后中断', tools(call('{}')) + 'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":2,"total_tokens":13}}\n\n'],
    ['回复截断', event({ tool_calls: [call('{}')] }, 'length') + DONE],
    ['正文结束时有工具残片', event({ content: '好', tool_calls: [call('{')] }, 'stop') + DONE],
    ['未知工具', tools(call('{}', 'other')) + DONE],
    ['本轮未提供的工具', tools(call('{}', 'draw_diagram')) + DONE],
    ['同一分片多次调用', tools(call('{}'), call('{}')) + DONE],
    ['多个分片多次调用', event({ tool_calls: [call('{')] }) + tools(call('}', '', 1)) + DONE],
    ['同一索引出现多个工具 ID', event({ tool_calls: [{ ...call('{'), id: 'id1' }] }) + tools({ ...call('}', ''), id: 'id2' }) + DONE],
    ['工具 ID 类型错误', tools({ ...call('{}'), id: 42 }) + DONE],
    ['跨候选答案拼接参数', event({ tool_calls: [call('{')] }) + 'data: ' + JSON.stringify({ choices: [{ index: 1, delta: { tool_calls: [call('}', '')] }, finish_reason: 'tool_calls' }] }) + '\n\n' + DONE],
    ['参数分片类型错误', tools({ index: 0, function: { name: 'draw_chart', arguments: ['{}'] } }) + DONE],
    ['参数格式错误', tools(call('{"secret":')) + DONE],
    ['参数为空', tools(call('null')) + DONE],
    ['事件格式错误', 'data: secret\n\n' + DONE],
    ['上游报错', 'data: {"error":{"message":"secret"}}\n\n' + DONE],
  ])('%s 时拒绝提交', async (_, body) => {
    mockResponse(body);
    const options = request();
    const result = streamDeepSeek(options);
    await expect(result).rejects.toBeInstanceOf(DeepSeekError);
    await expect(result).rejects.not.toThrow('secret');
    expect(options.onUsage).not.toHaveBeenCalled();
  });

  it.each([
    [401, '认证'],
    [402, '余额'],
    [429, '频繁'],
    [503, '繁忙'],
    [502, '失败'],
  ] as const)('HTTP %d 不暴露响应正文', async (status, expected) => {
    mockResponse('secret', status);
    const result = streamDeepSeek(request());
    await expect(result).rejects.toBeInstanceOf(DeepSeekError);
    await expect(result).rejects.toThrow(expected);
    await expect(result).rejects.not.toThrow('secret');
  });

  it('不会透传网络异常详情', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('secret')));
    await expect(streamDeepSeek(request())).rejects.toThrow('无法读取 DeepSeek 回复，请检查网络后重试。');
  });

  it('首段回复能及时显示，取消后终止尚未结束的流', async () => {
    const controller = new AbortController();
    const cancel = vi.fn();
    mockResponse(
      new ReadableStream({
        start(stream) {
          stream.enqueue(new TextEncoder().encode(event({ content: '收到' }) + event({ tool_calls: [call('{')] })));
        },
        cancel,
      }),
    );
    const options = request(controller.signal);
    options.onText.mockImplementation(() => controller.abort());
    await expect(streamDeepSeek(options)).rejects.toMatchObject({ name: 'AbortError' });
    expect(options.onText).toHaveBeenCalledWith('收到');
    expect(cancel).toHaveBeenCalledOnce();
  });
});
