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
import { API_PATH, orderChart } from '../../agent/src/protocol';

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
    expect(upstream.mock.calls[0][0]).toMatchObject({ model: 'deepseek-test', messages: [{ role: 'system' }, ...messages], tools: [{ function: { name: 'draw_chart' } }, { function: { name: 'draw_diagram' } }] });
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
