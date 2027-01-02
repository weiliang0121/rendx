// 专项任务一次只接收一份计划。自由对话的流式事件、工具纠错与回放由 eval.ts 单独处理。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { localAgentURL } from './evaluate.ts';

import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

export function suiteOptions(args: string[], path: string) {
  const { values } = parseArgs({
    args,
    options: { plan: { type: 'boolean', default: false }, live: { type: 'boolean', default: false }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } },
  });
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const base = new URL(localAgentURL(values.url));
  const endpoint = new URL(path, base);
  if (endpoint.origin !== base.origin) throw new Error('只允许使用本机评测服务。');
  return { endpoint, repeat: Number(values.repeat), live: values.live, plan: values.plan };
}

// 入口含题目与判分，共用执行器也会影响结果。只记录内容，兼容不同检出目录和换行符。
export function suiteHash(source: string, data?: unknown, helpers: string[] = []) {
  const files = [source, import.meta.url, ...helpers.map((path) => new URL(path, source).href)];
  const sources = files.map((url) => readFileSync(new URL(url), 'utf8').replaceAll('\r\n', '\n'));
  return createHash('sha256')
    .update(JSON.stringify([sources, data]))
    .digest('hex');
}

function readUsage(value: unknown): ModelUsage | undefined {
  if (!value || typeof value !== 'object') return;
  const { input, output, total } = value as ModelUsage;
  if ([input, output, total].every((n) => Number.isSafeInteger(n) && n >= 0) && input + output === total) return { input, output, total };
}

export function createSuiteClient(endpoint: URL, { deepseekOnly = false, onElapsed }: { deepseekOnly?: boolean; onElapsed?: (ms: number) => void } = {}) {
  const pattern = deepseekOnly ? /^deepseek-[a-z0-9.-]+$/i : /^[a-z0-9.-]+$/i;
  let model: string | null = null;
  return {
    get model() {
      return model;
    },
    async request(payload: object): Promise<{ body: unknown; usage?: ModelUsage }> {
      const start = performance.now();
      const response = await fetch(endpoint, { method: 'POST', headers: { origin: endpoint.origin, 'content-type': 'application/json' }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(75000) });
      // 422 仍是一次已完成的模型调用。保留用量，将无效计划交给各题集判分。
      if (!response.ok && response.status !== 422) throw new Error('本机服务不可用。');
      const body = await response.json();
      // 多轮评测记录收到 JSON 的耗时。模型切换导致中断时也保留该次响应时间。
      onElapsed?.(Math.round(performance.now() - start));
      if (typeof body?.model !== 'string' || !pattern.test(body.model) || (model !== null && model !== body.model)) throw new Error('模型缺失或中途变更。');
      model = body.model;
      return { body: response.ok ? body : null, usage: readUsage(body.usage) };
    },
  };
}

// 缺少一次用量就不报告整批总数。离线样本不参与延迟统计，中断时按实际取得的耗时取分位数。
export function suiteMetrics(attempted: number, times: number[], usage: ModelUsage[]) {
  const ordered = [...times].sort((a, b) => a - b);
  const quantile = (p: number) => ordered[Math.ceil(ordered.length * p) - 1] ?? null;
  const totals = usage.reduce((sum, u) => ({ input: sum.input + u.input, output: sum.output + u.output, total: sum.total + u.total }), { input: 0, output: 0, total: 0 });
  const tokens = attempted > 0 && usage.length === attempted ? (readUsage(totals) ?? null) : null;
  return { usageReports: usage.length, tokens, p50Ms: quantile(0.5), p95Ms: quantile(0.95) };
}

interface SuiteReport {
  suite: string;
  interrupted?: boolean;
  misses?: unknown[];
  groups?: { attempted: number; passed: number }[];
}

export function suiteExitCode(report: SuiteReport) {
  if (report.interrupted) return 2;
  if (report.misses?.length || report.groups?.some((group) => group.passed !== group.attempted)) return 1;
  return 0;
}

export async function runSuite(evaluate: (args: string[]) => Promise<SuiteReport>) {
  try {
    const report = await evaluate(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = suiteExitCode(report);
  } catch {
    console.error('评测中断。请检查本机开发服务、模型和参数，用 --plan 确认请求上限。');
    process.exitCode = 2;
  }
}
