import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

import { resolveDiagram } from '../src/diagram-spec.ts';
import { API_PATH, MAX_BODY_BYTES } from '../src/protocol.ts';
import { DeepSeekError, streamDeepSeek } from './deepseek.ts';
import { ChartActionError, chartTool, diagramTool, modelMessages, readRequest, resolveChart } from './intent.ts';
import { registerLive } from './live.ts';

import type { ChatEvent, ModelTrace } from '../src/protocol.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

function readEnv(path: string) {
  try {
    return parseEnv(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

// 从服务端显式指定的文件取值，不注入 Vite define、客户端环境或日志。
function configuration(root: string) {
  const local = readEnv(resolve(root, '.env.local'));
  const file = process.env.RENDX_DEEPSEEK_ENV_FILE || local.RENDX_DEEPSEEK_ENV_FILE;
  const shared = file ? readEnv(resolve(root, file)) : {};
  const apiKey = process.env.DEEPSEEK_API_KEY || local.DEEPSEEK_API_KEY || shared.DEEPSEEK_API_KEY;
  const model = process.env.DEEPSEEK_MODEL || local.DEEPSEEK_MODEL || shared.DEEPSEEK_MODEL || 'deepseek-flash';
  return apiKey && /^deepseek-[a-z0-9.-]+$/i.test(model) ? { apiKey, model } : undefined;
}

function localRequest(req: IncomingMessage) {
  const host = req.headers.host ?? '';
  const remote = req.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote ?? '')) return false;
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)) return false;
  const origin = req.headers.origin;
  if (!origin) return req.method === 'GET';
  return origin === 'http://' + host || origin === 'https://' + host;
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new Error('输入过长');
    chunks.push(chunk);
  }
  return readRequest(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

export function agentMiddleware(root: string) {
  const config = configuration(root);
  let active = 0;
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    if (!localRequest(req)) return reply(403, { message: '请在本机打开 Playground。' });
    if (req.method === 'GET') return reply(200, { model: config?.model ?? null });
    if (req.method !== 'POST') return reply(405, { message: '只支持 POST 请求。' });
    if (!config) return reply(503, { message: '请配置本地 DeepSeek 服务后重启 Playground。' });
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415, { message: '请求需要 JSON。' });
    const request = await readBody(req).catch(() => null);
    if (!request) return reply(400, { message: '对话或图表格式无效，请缩短输入或新建对话。' });
    if (active >= 3) return reply(429, { message: '有多条回复正在生成，请稍后再试。' });
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const timeout = AbortSignal.timeout(70000);
    const signal = AbortSignal.any([timeout, controller.signal]);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
    res.flushHeaders();
    const emit = (event: ChatEvent) => {
      if (!res.destroyed) res.write(JSON.stringify(event) + '\n');
    };
    active++;
    try {
      const trace: ModelTrace = { model: config.model, skill: request.skill ?? true };
      const call = await streamDeepSeek({
        ...config,
        messages: modelMessages(request),
        tools: [chartTool, diagramTool],
        signal,
        onText: (text) => emit({ type: 'text', text }),
        onUsage: (usage) => {
          trace.usage = usage;
        },
      });
      if (call) trace.tool = call.tool;
      emit({ type: 'trace', trace });
      if (call) {
        const result = call.tool.name === 'draw_diagram' ? resolveDiagram(call.args) : resolveChart(call.args, request.view?.source === 'diagram' ? undefined : request.view);
        emit({ type: 'chart', ...result });
      }
      emit({ type: 'done' });
    } catch (error) {
      const message = timeout.aborted ? '等待 DeepSeek 超时，请重试。' : error instanceof DeepSeekError ? error.message : '无法绘制这次返回的数据，原图已保留。请明确数据和图形后重试。';
      emit({ type: 'error', message, feedback: error instanceof ChartActionError ? error.message : undefined });
    } finally {
      active--;
      res.end();
    }
  };
}

// 只有本地 dev server 提供对话接口，构建和静态预览均不读服务端配置。
export function agentPlugin(): Plugin {
  return {
    name: 'rendx-agent-local',
    apply: 'serve',
    configureServer(server) {
      registerLive(server, localRequest);
      let handle: ReturnType<typeof agentMiddleware> | undefined;
      server.middlewares.use(API_PATH, (req, res, next) => {
        handle ??= agentMiddleware(server.config.root);
        handle(req, res).catch(next);
      });
    },
  };
}
