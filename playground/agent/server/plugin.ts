import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

import { ANALYSIS_PATH, analysisRequest } from '../src/analysis-transport.ts';
import { BINDING_PATH, bindingRequest } from '../src/binding-transport.ts';
import { BRIEF_PATH } from '../src/brief-transport.ts';
import { COMPOSITION_PATH, compositionRequest } from '../src/composition-transport.ts';
import { HOURLY_PATH, hourlyRequest } from '../src/hourly-transport.ts';
import { INSIGHT_PATH } from '../src/insight.ts';
import { PRESENTATION_PATH } from '../src/presentation-transport.ts';
import { API_PATH, MAX_BODY_BYTES } from '../src/protocol.ts';
import { RELATION_PATH, relationRequest } from '../src/relation-transport.ts';
import { VISUAL_PATH } from '../src/visual.ts';
import { suggestAnalysis } from './analysis.ts';
import { suggestBinding } from './binding.ts';
import { suggestComposition } from './composition.ts';
import { streamDeepSeek } from './deepseek.ts';
import { suggestHourly } from './hourly.ts';
import { readRequest } from './intent.ts';
import { registerLive } from './live.ts';
import { suggestRelation } from './relation.ts';
import { runTurn } from './repair.ts';

import type { ChatEvent } from '../src/protocol.ts';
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
  const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  // Connect 挂载中间件时会去掉 API_PATH 前缀。独立 HTTP 测试保留完整路径。
  const path = req.url?.split('?')[0];
  if (path === '/analysis' || path === ANALYSIS_PATH) return { analysis: analysisRequest(body) };
  if (path === '/composition' || path === COMPOSITION_PATH) return { composition: compositionRequest(body) };
  if (path === '/relation' || path === RELATION_PATH) return { relation: relationRequest(body) };
  if (path === '/hourly' || path === HOURLY_PATH) return { hourly: hourlyRequest(body) };
  if (path === '/binding' || path === BINDING_PATH) return { binding: bindingRequest(body), mode: 'binding' as const };
  if (path === '/visual' || path === VISUAL_PATH) return { binding: bindingRequest(body), mode: 'visual' as const };
  if (path === '/insight' || path === INSIGHT_PATH) return { binding: bindingRequest(body), mode: 'insight' as const };
  if (path === '/brief' || path === BRIEF_PATH) return { binding: bindingRequest(body), mode: 'brief' as const };
  if (path === '/presentation' || path === PRESENTATION_PATH) return { binding: bindingRequest(body), mode: 'presentation' as const };
  return { chat: readRequest(body) };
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
    active++;
    try {
      if (request.analysis) {
        const result = await suggestAnalysis(request.analysis, config, signal);
        if (!res.destroyed) reply(result.status ?? 200, result);
        return;
      }
      if (request.composition) {
        const result = await suggestComposition(request.composition, config, signal);
        if (!res.destroyed) reply(result.status ?? 200, result);
        return;
      }
      if (request.relation) {
        const result = await suggestRelation(request.relation, config, signal);
        if (!res.destroyed) reply(result.status ?? 200, result);
        return;
      }
      if (request.hourly) {
        const result = await suggestHourly(request.hourly, config, signal);
        if (!res.destroyed) reply(result.status ?? 200, result);
        return;
      }
      if (request.binding) {
        const result = await suggestBinding(request.binding, config, signal, request.mode);
        if (!res.destroyed) reply(result.status ?? 200, result);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
      res.flushHeaders();
      const emit = (event: ChatEvent) => {
        if (!res.destroyed) res.write(JSON.stringify(event) + '\n');
      };
      await runTurn(request.chat, { model: config.model, signal, generate: (options) => streamDeepSeek({ ...options, apiKey: config.apiKey }) }, emit);
    } finally {
      active--;
      if (!res.writableEnded) res.end();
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
