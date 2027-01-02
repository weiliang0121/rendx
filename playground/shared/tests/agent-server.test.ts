// @vitest-environment node

import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { DeepSeekError, streamDeepSeek } from '../../agent/server/deepseek';
import { agentMiddleware, agentPlugin } from '../../agent/server/plugin';
import { runTurn } from '../../agent/server/repair';
import { briefReply } from '../../agent/src/brief-transport';
import { presentationReply } from '../../agent/src/presentation-transport';
import { API_PATH, orderChart } from '../../agent/src/protocol';

import type { ChatEvent, ModelTool } from '../../agent/src/protocol';

vi.mock(import('../../agent/server/deepseek'), async (original) => ({ ...(await original()), streamDeepSeek: vi.fn() }));

const upstream = vi.mocked(streamDeepSeek);
const messages = [{ role: 'user', content: '画周一的订单量' }];
const body = JSON.stringify({ messages });
const trace = { model: 'deepseek-test', skill: true };
const diagram = {
  title: '登录',
  kind: 'sequence',
  nodes: [
    { id: 'client', label: '客户端' },
    { id: 'server', label: '服务端' },
  ],
  edges: [{ from: 'client', to: 'server', label: '发送验证码' }],
};
let root: string;

beforeEach(() => {
  for (const key of ['DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'RENDX_DEEPSEEK_ENV_FILE']) vi.stubEnv(key, undefined);
  root = mkdtempSync(join(tmpdir(), 'rendx-agent-'));
});

afterEach(() => {
  upstream.mockReset();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

async function serve(configured = true) {
  if (configured) {
    writeFileSync(join(root, '.env.local'), 'RENDX_DEEPSEEK_ENV_FILE=fixture.env');
    writeFileSync(join(root, 'fixture.env'), 'DEEPSEEK_API_KEY=mock-token\nDEEPSEEK_MODEL=deepseek-test');
  }
  const server = createServer(agentMiddleware(root));
  onTestFinished(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('本地测试服务启动失败');
  const origin = `http://127.0.0.1:${address.port}`;
  const url = origin + API_PATH;
  const post = (init: RequestInit = {}) => fetch(url, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body, ...init });
  return { origin, url, post };
}

const events = async (response: Response) =>
  (await response.text())
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));

describe('Playground 本地对话服务', () => {
  it('仅在开发服务注册，查询状态只返回模型名', async () => {
    expect(agentPlugin()).toMatchObject({ apply: 'serve', configureServer: expect.any(Function) });
    expect(agentPlugin().configurePreviewServer).toBeUndefined();
    const { url } = await serve();
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ model: 'deepseek-test' });
    expect(upstream).not.toHaveBeenCalled();
  });

  it('未配置时返回空模型并拒绝对话', async () => {
    const { url, post } = await serve(false);
    expect(await (await fetch(url)).json()).toEqual({ model: null });
    expect((await post()).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ['192.0.2.1', 'localhost:5174'],
    ['127.0.0.1', 'example.invalid:5174'],
  ])('拒绝非本机来源或主机名 %s %s', async (remoteAddress, host) => {
    const req = new IncomingMessage(new Socket());
    Object.defineProperty(req.socket, 'remoteAddress', { value: remoteAddress });
    req.method = 'GET';
    req.headers.host = host;
    const res = new ServerResponse(req);
    await agentMiddleware(root)(req, res);
    expect(res.statusCode).toBe(403);
  });

  it('拒绝跨源、缺少来源、格式错误或过大的请求', async () => {
    const { origin, post } = await serve();
    expect((await post({ headers: { origin: 'https://example.invalid', 'content-type': 'application/json' } })).status).toBe(403);
    expect((await post({ headers: { 'content-type': 'application/json' } })).status).toBe(403);
    expect((await post({ headers: { origin, 'content-type': 'text/plain' } })).status).toBe(415);
    expect((await post({ body: '{' })).status).toBe(400);
    expect((await post({ body: '{"messages":[]}' })).status).toBe(400);
    expect((await post({ body: body + ' '.repeat(64000) })).status).toBe(400);
    expect((await post({ body: JSON.stringify({ messages, repair: 'true' }) })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('按顺序发送正文、模型记录、本地图表和结束标志', async () => {
    const { post } = await serve();
    const raw = '{ "source":"daily", "scope":"all", "mark":"bar", "days":["周一"], "caption":"周一的订单量" }';
    const usage = { input: 11, output: 33, total: 44 };
    upstream.mockImplementationOnce(async ({ onText, onUsage }) => {
      onText('好的\n');
      onUsage?.(usage);
      return { tool: { name: 'draw_chart', arguments: raw }, args: JSON.parse(raw) };
    });
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/x-ndjson');
    expect(await events(response)).toEqual([{ type: 'text', text: '好的\n' }, { type: 'trace', trace: { ...trace, usage, tool: { name: 'draw_chart', arguments: raw } } }, { type: 'chart', view: { source: 'daily', chart: orderChart('daily', ['周一'], 'bar'), selection: [] }, caption: '周一共有 78 单。' }, { type: 'done' }]);
    expect(upstream.mock.calls[0][0]).toMatchObject({ model: 'deepseek-test', messages: [{ role: 'system' }, ...messages], tools: [{ function: { name: 'draw_chart' } }, { function: { name: 'draw_diagram' } }, { function: { name: 'ask_clarification' } }] });
  });

  it('按实际工具名返回完整配图，沿用 chart 事件并保留原始参数供复查', async () => {
    const { post } = await serve();
    const updated = { ...diagram, edges: [...diagram.edges, { from: 'server', to: 'client', label: '登录成功' }] };
    const tool = { name: 'draw_diagram' as const, arguments: JSON.stringify(updated, null, 2) };
    upstream.mockResolvedValueOnce({ tool, args: updated });
    const request = { messages: [{ role: 'user', content: '加一条登录成功的回复' }], view: { source: 'diagram', diagram } };
    expect(await events(await post({ body: JSON.stringify(request) }))).toEqual([{ type: 'trace', trace: { ...trace, tool } }, { type: 'chart', view: { source: 'diagram', diagram: updated }, caption: expect.stringContaining('2 条消息') }, { type: 'done' }]);
  });

  it('夹带图号的配图动作只返回工具记录和校验反馈', async () => {
    const { post } = await serve();
    const args = { ...diagram, figure: 1 };
    const tool = { name: 'draw_diagram' as const, arguments: JSON.stringify(args) };
    upstream.mockResolvedValueOnce({ tool, args });
    expect(await events(await post())).toEqual([
      { type: 'trace', trace: { ...trace, tool } },
      { type: 'error', message: expect.any(String), feedback: expect.stringContaining('配图') },
    ]);
  });

  it('从配图切到数值图时允许新来源，不能按 current 复用配图', async () => {
    const { post } = await serve();
    const input = { body: JSON.stringify({ messages, view: { source: 'diagram', diagram } }) };
    for (const source of ['current', 'daily']) {
      const args = { source, mark: 'bar', scope: 'current' };
      const tool = { name: 'draw_chart' as const, arguments: JSON.stringify(args) };
      upstream.mockResolvedValueOnce({ tool, args });
      const result = await events(await post(input));
      expect(result[0]).toEqual({ type: 'trace', trace: { ...trace, tool } });
      if (source === 'current') expect(result[1]).toMatchObject({ type: 'error', feedback: expect.stringContaining('数据来源') });
      else expect(result[1]).toMatchObject({ type: 'chart', view: { source, selection: [] } });
    }
  });

  it('只向浏览器传递已处理的上游异常，不暴露服务端错误详情', async () => {
    const { post } = await serve();
    upstream.mockRejectedValueOnce(new DeepSeekError('请稍后重试。')).mockRejectedValueOnce(new Error('mock-token'));
    expect(await events(await post())).toEqual([{ type: 'error', message: '请稍后重试。' }]);
    const result = await events(await post());
    expect(result).toEqual([{ type: 'error', message: expect.any(String) }]);
    expect(result[0].message).not.toContain('mock-token');
  });

  it('无效动作保留记录并返回可用于重试的本地反馈，关闭 Skill 后只传必要上下文', async () => {
    const { post } = await serve();
    const raw = '{"source":"daily","scope":"selection","mark":"bar"}';
    upstream.mockResolvedValueOnce({ tool: { name: 'draw_chart', arguments: raw }, args: JSON.parse(raw) });
    const result = await events(await post());
    expect(result).toEqual([
      { type: 'trace', trace: { ...trace, tool: { name: 'draw_chart', arguments: raw } } },
      { type: 'error', message: expect.any(String), feedback: expect.stringMatching(/没有选区.*请/) },
    ]);
    upstream.mockImplementationOnce(async ({ onText }) => {
      onText('请选择范围。');
      return undefined;
    });
    const feedback = { question: messages[0].content, reason: result[1].feedback };
    const retry = await events(await post({ body: JSON.stringify({ messages, skill: false, feedback }) }));
    expect(retry).toEqual([{ type: 'text', text: '请选择范围。' }, { type: 'trace', trace: { ...trace, skill: false } }, { type: 'done' }]);
    const [system] = upstream.mock.calls[1][0].messages;
    expect(JSON.parse(system.content.slice(system.content.indexOf('{'))).feedback).toEqual(feedback);
  });

  it('限制并发数，客户端断开后取消生成并释放名额', async () => {
    const { post } = await serve();
    upstream.mockImplementation(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })));
    const active = [await post(), await post(), await post()];
    expect((await post()).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(3);
    const { signal } = upstream.mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    await active[0].body!.cancel();
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    upstream.mockImplementationOnce(async ({ onText }) => {
      onText('可继续');
      return undefined;
    });
    expect(await events(await post())).toEqual([{ type: 'text', text: '可继续' }, { type: 'trace', trace }, { type: 'done' }]);
    await Promise.all(active.slice(1).map((response) => response.body!.cancel()));
  });
});

function action(name: ModelTool['name'], args: unknown) {
  return { tool: { name, arguments: JSON.stringify(args) }, args };
}

describe('同一轮按宿主反馈纠错', () => {
  const request = { body: JSON.stringify({ messages, repair: true }) };
  const invalid = action('draw_chart', { source: 'daily', scope: 'selection', mark: 'bar' });
  const valid = action('draw_chart', { source: 'daily', scope: 'all', mark: 'bar', days: ['周一'] });
  const usage = { input: 11, output: 33, total: 44 };
  const secondUsage = { input: 99, output: 31, total: 130 };

  it.each([{}, { source: undefined }, { unit: undefined }, { mark: 'invalid' }, { scope: undefined }, { labels: ['周一', '周一'] }])('空值优先要求用户确认，即使同时存在可纠错字段 %#', async (change) => {
    const { post } = await serve();
    const chart = { source: 'custom', scope: 'all', mark: 'bar', title: '客流', unit: '人', labels: ['周一', '周二'] };
    upstream.mockResolvedValueOnce(action('draw_chart', { ...chart, ...change, series: [{ name: '客流', values: [18, null] }] })).mockResolvedValueOnce(action('draw_chart', { ...chart, series: [{ name: '客流', values: [18, 0] }] }));
    const result = await events(await post(request));
    expect(result.map((event) => event.type)).toEqual(['trace', 'error']);
    expect(result[1].message).toContain('请补充');
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('复用自定义图时拒绝冲突读数，纠错可提交完整新图，空值仍需用户补充', async () => {
    const { post } = await serve();
    const chart = { mark: 'bar', title: '入场人数', unit: '人', labels: ['上午', '下午'], series: [{ name: '观众', values: [40, 36] }] };
    const view = { source: 'custom', chart, selection: ['上午'] };
    const input = { messages: [{ role: 'user', content: '下午更正为 39 人。' }], view };
    const series = [{ name: '观众', values: [40, 39] }];
    const args = { source: 'current', scope: 'current', mark: 'bar', series };
    const conflict = action('draw_chart', args);
    upstream
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce(action('draw_chart', { source: 'custom', scope: 'all', ...chart, series }))
      .mockResolvedValueOnce(action('draw_chart', { ...args, unit: '次', series: [{ name: '观众', values: [40, null] }] }));
    const failed = await events(await post({ body: JSON.stringify(input) }));
    expect(failed.map((event) => event.type)).toEqual(['trace', 'error']);
    expect(failed[1].feedback).toContain('source=custom');
    const enabled = { body: JSON.stringify({ ...input, repair: true }) };
    const repaired = await events(await post(enabled));
    expect(repaired.map((event) => event.type)).toEqual(['trace', 'trace', 'chart', 'done']);
    expect(repaired[1].trace.repair).toEqual({ tool: conflict.tool, reason: failed[1].feedback });
    expect(repaired[2].view).toEqual({ source: 'custom', chart: { ...chart, series }, selection: [] });
    const missing = await events(await post(enabled));
    expect(missing.map((event) => event.type)).toEqual(['trace', 'error']);
    expect(missing[1].message).toContain('请补充');
    expect(upstream).toHaveBeenCalledTimes(4);
  });

  it('缺少数据时只追问，不改图、不自动重试，收到用户补充后再画', async () => {
    const { post } = await serve();
    const prompt = { role: 'user', content: '甲仓 3 箱，乙仓 29 件，统一成件画柱状图。' };
    const question = '每箱装多少件？';
    const ask = action('ask_clarification', { question });
    upstream.mockImplementationOnce(async ({ onUsage }) => {
      onUsage?.(usage);
      return ask;
    });
    const result = await events(await post({ body: JSON.stringify({ messages: [prompt], repair: true }) }));
    expect(result).toEqual([{ type: 'trace', trace: { ...trace, tool: ask.tool, usage } }, { type: 'text', text: question }, { type: 'done' }]);
    expect(upstream).toHaveBeenCalledTimes(1);
    const history = [prompt, { role: 'assistant', content: question }, { role: 'user', content: '每箱12件。' }];
    upstream.mockResolvedValueOnce(action('draw_chart', { source: 'custom', scope: 'all', mark: 'bar', title: '库存', unit: '件', labels: ['甲仓', '乙仓'], series: [{ name: '库存', values: [36, 29] }] }));
    const answer = await events(await post({ body: JSON.stringify({ messages: history }) }));
    expect(upstream.mock.calls[1][0].messages.slice(1)).toEqual(history);
    expect(answer[1].view.chart.series[0].values).toEqual([36, 29]);
  });

  it.each([{}, { question: ' ' }, { question: '问'.repeat(301) }, { question: '甲\n乙' }, { question: '改哪张图？', target: 0 }])('拒绝不合法的澄清参数，不能进入额外绘图调用 %#', async (args) => {
    const { post } = await serve();
    upstream.mockResolvedValueOnce(action('ask_clarification', args));
    expect(await events(await post(request))).toEqual([{ type: 'error', code: 'invalid-tool', message: expect.any(String) }]);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('框选工作日后明确改问周末，冲突参数不得提交工作日数据，纠错成功只发周末', async () => {
    const { post } = await serve();
    const view = { source: 'daily', chart: orderChart('daily', ['周三', '周四', '周五', '周六', '周日'], 'line'), selection: ['周三', '周四', '周五'] };
    const input = { messages: [{ role: 'user', content: '这次看周末两天的 App 和 Web 订单对比，画柱状图。' }], view };
    const args = { source: 'channel', mark: 'bar', days: ['周六', '周日'] };
    const conflict = action('draw_chart', { ...args, scope: 'selection' });
    upstream
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce(action('draw_chart', { ...args, scope: 'all' }));
    const failed = await events(await post({ body: JSON.stringify(input) }));
    expect(failed.map((event) => event.type)).toEqual(['trace', 'error']);
    expect(failed[1].feedback).toContain('指定日期与框选日期冲突');
    const result = await events(await post({ body: JSON.stringify({ ...input, repair: true }) }));
    expect(result.map((event) => event.type)).toEqual(['trace', 'trace', 'chart', 'done']);
    expect(result[2].view).toEqual({ source: 'channel', chart: orderChart('channel', ['周六', '周日'], 'bar'), selection: [] });
    expect(upstream).toHaveBeenCalledTimes(3);
  });

  it('先记录失败参数，再用原上下文和相同工具修改选区，只提交校验成功的一张图', async () => {
    const { post } = await serve();
    const view = { source: 'daily', chart: orderChart('daily', ['周一', '周二'], 'line'), selection: ['周一'] };
    const input = { messages, repair: true, skill: false, view, feedback: { question: '上一轮', reason: '缺少参数' } };
    const first = action('draw_chart', { source: 'current', scope: 'selection', mark: 'pie' });
    const second = action('draw_chart', { source: 'current', scope: 'selection', mark: 'bar' });
    upstream
      .mockImplementationOnce(async ({ onText, onUsage }) => {
        onText('第一次');
        onUsage?.(usage);
        return first;
      })
      .mockImplementationOnce(async ({ onText, onUsage }) => {
        onText('第二次');
        onUsage?.(secondUsage);
        return second;
      });
    const result = await events(await post({ body: JSON.stringify(input) }));
    expect(upstream).toHaveBeenCalledTimes(2);
    const [[original], [retry]] = upstream.mock.calls;
    const { repair } = result[1].trace;
    expect(repair).toEqual({ tool: first.tool, reason: expect.stringContaining('mark'), usage });
    const base = { ...trace, skill: false, repair };
    expect(result).toEqual([{ type: 'text', text: '第一次' }, { type: 'trace', trace: base }, { type: 'trace', trace: { ...base, usage: secondUsage, tool: second.tool } }, { type: 'chart', view: { source: 'daily', chart: orderChart('daily', ['周一'], 'bar'), selection: [] }, caption: '周一共有 78 单。' }, { type: 'done' }]);
    expect(retry.signal).toBe(original.signal);
    expect(retry.model).toBe(original.model);
    expect(retry.tools).toEqual([original.tools[0]]);
    expect(retry.messages.slice(0, -1)).toEqual(original.messages);
    const last = retry.messages.at(-1)!.content;
    expect(last).toContain('只调用一次 draw_chart');
    expect(JSON.parse(last.slice(last.indexOf('{')))).toEqual({ reason: repair.reason, arguments: first.tool.arguments, truncated: false });
    expect(JSON.stringify([result, retry.messages])).not.toContain('mock-token');
  });

  it('时序图缺少消息时仅重发配图工具，首次未报告用量不影响第二次', async () => {
    const { post } = await serve();
    const first = action('draw_diagram', { ...diagram, edges: [{ from: 'client', to: 'server' }] });
    const second = action('draw_diagram', diagram);
    upstream.mockResolvedValueOnce(first).mockImplementationOnce(async ({ onUsage }) => {
      onUsage?.(secondUsage);
      return second;
    });
    const result = await events(await post(request));
    const repair = { tool: first.tool, reason: expect.stringContaining('label') };
    expect(upstream.mock.calls[1][0].tools).toEqual([upstream.mock.calls[0][0].tools[1]]);
    expect(result).toEqual([{ type: 'trace', trace: { ...trace, repair } }, { type: 'trace', trace: { ...trace, repair, usage: secondUsage, tool: second.tool } }, { type: 'chart', view: { source: 'diagram', diagram }, caption: expect.any(String) }, { type: 'done' }]);
  });

  it.each([
    ['再次校验失败', action('draw_chart', { source: 'daily', scope: 'all', mark: 'pie' }), 'mark'],
    ['改用其他工具', action('draw_diagram', diagram), '没有选区'],
    ['仅返回文字', undefined, '没有选区'],
  ] as const)('纠错时%s保留原图、两次记录和反馈，不再重试', async (_, next, reason) => {
    const { post } = await serve();
    upstream.mockResolvedValueOnce(invalid).mockImplementationOnce(async ({ onText, onUsage }) => {
      onText('不应转发');
      onUsage?.(secondUsage);
      return next;
    });
    const result = await events(await post(request));
    const repair = { tool: invalid.tool, reason: expect.stringContaining('没有选区') };
    expect(result).toEqual([
      { type: 'trace', trace: { ...trace, repair } },
      { type: 'trace', trace: { ...trace, repair, tool: next?.tool, usage: secondUsage } },
      { type: 'error', message: expect.any(String), feedback: expect.stringContaining(reason) },
    ]);
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('首次合法动作、普通文字、上游错误、JSON 错误及显式关闭纠错都只请求一次', async () => {
    const { post } = await serve();
    upstream
      .mockResolvedValueOnce(valid)
      .mockImplementationOnce(async ({ onText }) => {
        onText('你好');
        return undefined;
      })
      .mockRejectedValueOnce(new DeepSeekError('网络中断'))
      .mockRejectedValueOnce(new DeepSeekError('返回的 JSON 格式无效'))
      .mockResolvedValueOnce(invalid);
    expect((await events(await post(request))).map((e) => e.type)).toEqual(['trace', 'chart', 'done']);
    expect(await events(await post(request))).toEqual([{ type: 'text', text: '你好' }, { type: 'trace', trace }, { type: 'done' }]);
    expect(await events(await post(request))).toEqual([{ type: 'error', message: '网络中断' }]);
    expect(await events(await post(request))).toEqual([{ type: 'error', message: '返回的 JSON 格式无效' }]);
    expect(await events(await post({ body: JSON.stringify({ messages, repair: false }) }))).toEqual([
      { type: 'trace', trace: { ...trace, tool: invalid.tool } },
      { type: 'error', message: expect.any(String), feedback: expect.stringContaining('没有选区') },
    ]);
    expect(upstream).toHaveBeenCalledTimes(5);
  });

  it('纠错请求中断仅保留首次记录及反馈，隐藏内部异常', async () => {
    const { post } = await serve();
    upstream.mockResolvedValueOnce(invalid).mockRejectedValueOnce(new Error('mock-token'));
    const result = await events(await post(request));
    expect(result).toEqual([
      { type: 'trace', trace: { ...trace, repair: { tool: invalid.tool, reason: expect.stringContaining('没有选区') } } },
      { type: 'error', message: expect.any(String), feedback: expect.stringContaining('没有选区') },
    ]);
    expect(JSON.stringify(result)).not.toContain('mock-token');
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('首条记录发出后立即超时，无须启动第二次生成', async () => {
    const controller = new AbortController();
    const received: ChatEvent[] = [];
    const generate = vi.fn(async () => invalid);
    await runTurn({ messages: [{ role: 'user', content: '订单' }], repair: true }, { model: trace.model, signal: controller.signal, generate }, (event) => {
      received.push(event);
      if (event.type === 'trace') controller.abort(new DOMException('超时', 'TimeoutError'));
    });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(received).toMatchObject([
      { type: 'trace', trace: { repair: { tool: invalid.tool } } },
      { type: 'error', message: expect.stringContaining('超时') },
    ]);
  });

  it('第二次生成沿用原请求的并发名额和取消信号，断开后释放名额', async () => {
    const { post } = await serve();
    upstream.mockResolvedValueOnce(invalid).mockImplementation(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })));
    const repairing = await post(request);
    const active = [await post(), await post()];
    expect((await post()).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(4);
    const { signal } = upstream.mock.calls[1][0];
    expect(signal).toBe(upstream.mock.calls[0][0].signal);
    await repairing.body!.cancel();
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    upstream.mockResolvedValueOnce(valid);
    expect((await events(await post(request))).at(-1)).toEqual({ type: 'done' });
    await Promise.all(active.map((response) => response.body!.cancel()));
  });
});

describe('字段绑定服务独立于对话和查询', () => {
  const schema = {
    datasetId: 'weekly',
    version: 'a',
    fields: [
      { id: 'week', type: 'time', name: '周次' },
      { id: 'units', type: 'number', name: '件数', unit: '件' },
    ],
  } as const;
  const question = '画周趋势';
  const plan = { datasetId: schema.datasetId, version: schema.version, label: 'week', series: ['units'], mark: 'line' };
  const usage = { input: 100, output: 20, total: 120 };
  const insight = { ...plan, reading: 'auto' };
  const brief = { ...plan, reading: 'change' };
  const presentation = { ...plan, format: 'chart', reading: 'change' };
  const plans = { '/binding': plan, '/visual': plan, '/insight': insight, '/brief': brief, '/presentation': presentation };
  const paths = Object.keys(plans) as (keyof typeof plans)[];
  const focus = { series: 'units', point: 'max' };
  async function bindingServer(path: string) {
    const { origin, url } = await serve();
    return (input: unknown = { schema, question }) => fetch(url + path, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(input) });
  }

  it.each(paths)('%s 只向模型提供字段说明与当轮问题，只有绑定和澄清两个工具', async (path) => {
    const send = await bindingServer(path);
    const args = plans[path];
    upstream.mockImplementationOnce(async ({ onUsage, onText }) => {
      onText('草稿不转交浏览器');
      onUsage?.(usage);
      return { tool: { name: 'bind_chart', arguments: JSON.stringify(args) }, args };
    });
    const response = await send({ schema: { ...schema, rows: [{ units: 2358670 }], fields: schema.fields.map((field) => ({ ...field, internal: '仅供宿主' })) }, question });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ plan: args, model: 'deepseek-test', usage });
    const { tools, messages } = upstream.mock.calls[0][0];
    expect(tools.map((t) => t.function.name)).toEqual(['bind_chart', 'ask_clarification']);
    expect(tools[0].function).toMatchObject({ parameters: { additionalProperties: false, required: Object.keys(args), properties: { label: { enum: ['week'] }, series: { maxItems: 'reading' in args ? 2 : 4, items: { enum: ['units'] } } } } });
    expect(messages[0].content).toContain('`datasetId`');
    if (path === '/presentation') {
      expect(tools[0].function).toMatchObject({ parameters: { properties: { format: { enum: ['number', 'chart', 'pair'] }, mark: { enum: ['none', 'bar', 'line', 'area'] } } } });
      expect(messages[0].content).toContain('format=number');
      expect(messages[0].content).toContain('higher');
    } else {
      expect(tools[0].function).not.toHaveProperty('parameters.properties.format');
      expect(tools[0].function).toHaveProperty('parameters.properties.mark.enum', ['bar', 'line', 'area']);
    }
    if (path === '/brief' || path === '/presentation') expect(tools[1].function).toMatchObject({ description: expect.stringContaining('同单位') });
    if ('reading' in args) {
      expect(tools[0].function).toHaveProperty('parameters.properties.reading', {
        type: 'string',
        enum: path === '/presentation' ? ['plain', 'latest', 'max', 'min', 'change', 'swing', 'range', 'gap', 'higher', 'turn', 'streak'] : path === '/brief' ? ['change', 'swing', 'turn', 'streak', 'gap'] : ['auto', 'swing', 'change', 'range', 'gap', 'turn', 'streak'],
        description: expect.any(String),
      });
      for (const key of ['reading', 'turn', 'streak']) expect(messages[0].content).toContain('`' + key + '`');
    } else {
      expect(tools[0].function).not.toHaveProperty('parameters.properties.reading');
      expect(messages[0].content).not.toContain('reading');
    }
    if (path === '/visual') {
      expect(tools[0].function).toHaveProperty('parameters.properties.focus', {
        type: 'object',
        description: expect.any(String),
        additionalProperties: false,
        required: ['series', 'point'],
        properties: {
          series: { type: 'string', enum: ['units'] },
          point: { type: 'string', enum: ['none', 'first', 'last', 'max', 'min'] },
        },
      });
      expect(messages[0].content).toContain('focus.series');
    } else {
      expect(tools[0].function).not.toHaveProperty('parameters.properties.focus');
      expect(messages[0].content).not.toContain('focus');
    }
    expect(JSON.parse(messages[0].content.split('\n').at(-1)!)).toEqual(schema);
    expect(messages).toEqual([
      { role: 'system', content: expect.any(String) },
      { role: 'user', content: question },
    ]);
    expect(JSON.stringify([tools, messages])).not.toMatch(/2358670|仅供宿主|query_dataset|transform_chart/);
  });

  it.each(paths)('%s 拒绝额外请求内容，不向模型发送数据操作、历史、原表或视图', async (path) => {
    const send = await bindingServer(path);
    for (const extra of [{ plan }, { format: 'number' }, { focus }, { reading: 'auto' }, { goal: 300 }, { messages }, { rows: [] }, { view: {} }, { filter: {} }, { question: ' ' }, { schema: { ...schema, fields: [] } }]) {
      expect((await send({ schema, question, ...extra })).status).toBe(400);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(paths)('%s 收到越界请求能转交澄清，版本不符、附加操作和纯文本不能替代有效绑定', async (path) => {
    const send = await bindingServer(path);
    const args = { question: '请提供排好序的结果表。' };
    upstream.mockResolvedValueOnce({ tool: { name: 'ask_clarification', arguments: JSON.stringify(args) }, args });
    expect(await (await send({ schema, question: '按件数倒序' })).json()).toEqual({ ...args, model: 'deepseek-test' });
    const valid = plans[path];
    for (const invalid of [{ ...valid, version: 'b' }, { ...valid, rows: [] }, { ...valid, limit: 1 }, { ...valid, mark: 'pie' }, undefined]) {
      upstream.mockImplementationOnce(async ({ onUsage }) => {
        onUsage?.(usage);
        return invalid ? { tool: { name: 'bind_chart', arguments: JSON.stringify(invalid) }, args: invalid } : undefined;
      });
      const response = await send();
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({ usage, model: 'deepseek-test', message: expect.any(String) });
    }
    upstream.mockRejectedValueOnce(new DeepSeekError('模型连接异常'));
    expect((await send()).status).toBe(502);
  });

  it.each(['/binding', '/visual'])('%s 拒绝解读参数', async (path) => {
    const send = await bindingServer(path);
    upstream.mockResolvedValueOnce({ tool: { name: 'bind_chart', arguments: JSON.stringify(insight) }, args: insight });
    expect((await send()).status).toBe(422);
  });

  it.each(['/insight', '/brief'])('%s 只接收可由宿主计算的比较方式，不接收模型的标注或结论', async (path) => {
    const send = await bindingServer(path);
    const fields = [...schema.fields, { id: 'region', type: 'category', name: '地区' }, { ...schema.fields[1], id: 'returns', name: '退货件数' }, { id: 'amount', type: 'number', name: '金额', unit: '元' }];
    const compare = async (args: object) => {
      upstream.mockResolvedValueOnce({ tool: { name: 'bind_chart', arguments: JSON.stringify(args) }, args });
      return send({ schema: { ...schema, fields }, question });
    };
    const pair = { ...insight, series: ['units', 'returns'] };
    const timeline = ['change', 'swing', 'turn', 'streak'];
    const insightOnly = [insight, pair, { ...plan, reading: 'range', label: 'region' }, { ...plan, reading: 'range' }];
    const gap = { ...pair, reading: 'gap' };
    for (const args of [...(path === '/insight' ? insightOnly : []), gap, { ...gap, label: 'region', series: ['returns', 'units'], mark: 'bar' }, ...timeline.map((reading) => ({ ...plan, reading }))]) {
      expect(await (await compare(args)).json()).toEqual({ plan: args, model: 'deepseek-test' });
    }
    for (const args of [
      // 模型必须提供有效的比较方式，标注、文案和差值由宿主生成。
      plan,
      ...(path === '/brief' ? insightOnly : []),
      { ...brief, focus },
      { ...brief, headline: '销量高于预期' },
      { ...brief, delta: 10 },
      { ...brief, style: { color: '#333' } },
      { ...brief, secondary: { mark: 'line', values: [10] } },
      { ...plan, reading: 'turn', goal: 300 },
      { ...plan, reading: 'streak', span: { from: 1, to: 4 } },
      { ...plan, reading: 'goal' },
      { ...plan, reading: 'anomaly' },
      { ...plan, reading: 'forecast' },
      // 需要时间轴或两个同单位指标的比较不能退化为自动选择。
      ...timeline.flatMap((reading) => [
        { ...plan, reading, label: 'region' },
        { ...pair, reading },
      ]),
      { ...plan, reading: 'gap' },
      { ...gap, series: ['units', 'units'] },
      { ...gap, series: ['units', 'missing'] },
      { ...plan, reading: 'gap', series: ['units', 'amount'] },
      { ...pair, reading: 'range' },
      { ...insight, series: ['units', 'amount'] },
    ]) {
      const response = await compare(args);
      expect(response.status).toBe(422);
      if (path === '/brief' && 'reading' in args && args.reading === 'gap' && args.series.includes('amount')) expect((await response.json()).message).toContain('同单位');
    }
  });

  it('按需回答的每种形式只接受能表达的阅读重点，数字回答不指定图形', () => {
    const fields = [...schema.fields, { ...schema.fields[1], id: 'returns', name: '退货件数' }];
    const formats = {
      number: ['latest', 'max', 'min', 'change', 'swing', 'range', 'gap'],
      chart: ['plain', 'latest', 'max', 'min', 'change', 'swing', 'range', 'gap', 'higher', 'turn', 'streak'],
      pair: ['change', 'swing', 'gap', 'higher', 'turn', 'streak'],
    };
    for (const [format, allowed] of Object.entries(formats)) {
      for (const reading of [...formats.chart, 'auto', 'goal']) {
        for (const mark of ['none', 'bar', 'line', 'area']) {
          const args = { ...plan, series: reading === 'gap' || reading === 'higher' ? ['units', 'returns'] : plan.series, format, reading, mark };
          const reply = () => presentationReply({ plan: args, model: 'test', usage }, { ...schema, fields });
          if (allowed.includes(reading) && (format === 'number') === (mark === 'none')) expect(reply()).toEqual({ plan: args });
          else expect(reply).toThrow();
        }
      }
    }
    expect(presentationReply({ question: '换成件数吗？', model: 'test', usage }, schema)).toEqual({ question: '换成件数吗？' });
    for (const input of [{ plan: presentation, question }, { plan: presentation, value: 1 }, { question, rows: [] }, { question: 'A\nB' }]) expect(() => presentationReply(input, schema)).toThrow();
  });

  it('按需回答保留列序，拒绝不适用的横轴、跨单位、重复字段和代填结果', async () => {
    const send = await bindingServer('/presentation');
    const fields = [...schema.fields, { id: 'region', type: 'category', name: '地区' }, { ...schema.fields[1], id: 'returns', name: '退货件数' }, { id: 'amount', type: 'number', name: '金额', unit: '元' }];
    const compare = (args: object) => {
      upstream.mockResolvedValueOnce({ tool: { name: 'bind_chart', arguments: JSON.stringify(args) }, args });
      return send({ schema: { ...schema, fields }, question });
    };
    const one = { ...presentation, label: 'region', mark: 'bar', reading: 'plain' };
    const two = { ...one, series: ['returns', 'units'] };
    const number = { ...one, mark: 'none', format: 'number', reading: 'max' };
    const gap = { ...two, format: 'pair', reading: 'gap' };
    for (const args of [one, two, number, { ...number, reading: 'range' }, gap, { ...gap, format: 'number', mark: 'none' }]) {
      expect(await (await compare(args)).json()).toEqual({ plan: args, model: 'deepseek-test' });
    }
    for (const args of [brief, ...['change', 'latest', 'turn', 'streak', 'swing'].map((reading) => ({ ...one, reading })), { ...two, reading: 'max' }, { ...one, reading: 'gap' }, { ...one, label: 'units' }, { ...one, label: 'missing' }, ...[[], ['week'], ['missing'], ['units', 'units'], ['units', 'returns', 'amount']].map((series) => ({ ...one, series })), { ...number, value: 30 }, { ...number, formula: 'x + y' }, { ...number, headline: '件数' }, { ...one, focus }, { ...gap, secondary: plan }]) expect((await compare(args)).status).toBe(422);
    for (const args of [two, gap]) {
      const response = await compare({ ...args, series: ['units', 'amount'] });
      expect(response.status).toBe(422);
      expect((await response.json()).message).toContain('同单位');
    }
  });

  it('多图回答只保留一份有效计划或澄清，额外的绘图内容不能经由外层绕过校验', () => {
    expect(briefReply({ plan: brief, model: 'demo', usage }, schema)).toEqual({ plan: brief });
    for (const body of [
      { plan: brief, question: '改看趋势吗？' },
      { plan: brief, secondary: plan },
      { question: '改看趋势吗？', rows: [] },
    ]) {
      expect(() => briefReply(body, schema)).toThrow();
    }
  });

  it('只有 /visual 能接收绑定中的突出系列与标注规则', async () => {
    const args = { ...plan, focus };
    upstream.mockResolvedValue({ tool: { name: 'bind_chart', arguments: JSON.stringify(args) }, args });
    const input = { schema, question: '画周趋势，标出件数最高点' };
    const visual = await bindingServer('/visual');
    expect(await (await visual(input)).json()).toEqual({ plan: args, model: 'deepseek-test' });
    const binding = await bindingServer('/binding');
    expect((await binding(input)).status).toBe(422);
  });

  it('/visual 拒绝未选系列、未知点位以及模型提供的值、文字、颜色和坐标', async () => {
    const send = await bindingServer('/visual');
    const fields = [...schema.fields, { ...schema.fields[1], id: 'returns', name: '退货件数' }];
    for (const extra of [{ series: 'returns' }, { point: 'avg' }, { value: 195 }, { text: '最高' }, { color: 'red' }, { x: 5 }]) {
      const args = { ...plan, focus: { ...focus, ...extra } };
      upstream.mockResolvedValueOnce({ tool: { name: 'bind_chart', arguments: JSON.stringify(args) }, args });
      const response = await send({ schema: { ...schema, fields }, question });
      expect(response.status).toBe(422);
    }
  });
});
