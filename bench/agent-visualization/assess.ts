// 默认用固定参数离线经过同一个 runTurn。只有 --live 会向本机 Playground 发出请求。
import { parseArgs } from 'node:util';

import { readRequest } from '../../playground/agent/server/intent.ts';
import { runTurn } from '../../playground/agent/server/repair.ts';
import { API_PATH, totalUsage } from '../../playground/agent/src/protocol.ts';
import { cases } from './cases.ts';
import { localAgentURL } from './evaluate.ts';

import type { CaseTurn } from './cases.ts';
import type { ChatEvent, ChatMessage, ChatRequest, FigureView, ModelTrace } from '../../playground/agent/src/protocol.ts';

export function assessmentPlan(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      live: { type: 'boolean', default: false },
      repair: { type: 'boolean', default: false },
      'no-skill': { type: 'boolean', default: false },
      'inject-errors': { type: 'boolean', default: false },
      url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' },
    },
  });
  if (values.live && values['inject-errors']) throw new Error('注入错误只适用于离线评测。');
  const turns = cases.reduce((n, c) => n + c.turns.length, 0);
  return {
    live: values.live,
    url: localAgentURL(values.url),
    skill: !values['no-skill'],
    repair: values.repair,
    injectErrors: values['inject-errors'],
    turns,
    maxRequests: values.live ? turns * (values.repair ? 2 : 1) : 0,
  };
}

// 只替换模型输出。两类工具各注入一次首轮错误，第二次能否被调用由宿主决定。
async function simulate(request: ChatRequest, turn: CaseTurn, inject: boolean) {
  const events: ChatEvent[] = [];
  await runTurn(
    request,
    {
      model: 'offline',
      signal: new AbortController().signal,
      async generate() {
        const args = inject ? {} : turn.args;
        inject = false;
        return { tool: { name: turn.tool, arguments: JSON.stringify(args) }, args };
      },
    },
    (event) => events.push(event),
  );
  return events;
}

async function liveTurn(request: ChatRequest, url: string): Promise<ChatEvent[]> {
  const endpoint = new URL(API_PATH, localAgentURL(url));
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { origin: endpoint.origin, 'content-type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(75000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('本地服务不可用。');
  const events: ChatEvent[] = (await response.text())
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const end = events.at(-1);
  // 纠错中断时也会附带首次反馈。只有本次回复已收齐时才把校验失败计入样本。
  const traces = events.filter((event) => event.type === 'trace');
  const rejected = end?.type === 'error' && end.feedback && (traces.length === 2 || traces[0]?.trace.tool);
  if (end?.type !== 'done' && !rejected) throw new Error('服务未返回完整的工具结果。');
  return events;
}

function grade(turn: CaseTurn, events: ChatEvent[]) {
  let trace: ModelTrace | undefined;
  let chart: Extract<ChatEvent, { type: 'chart' }> | undefined;
  for (const event of events) {
    if (event.type === 'trace') trace = event.trace;
    if (event.type === 'chart') {
      if (chart) throw new Error('同一轮返回多张图。');
      chart = event;
    }
  }
  const tool = (trace?.repair?.tool ?? trace?.tool)?.name ?? null;
  let failure: string | null;
  if (events.at(-1)?.type === 'error') failure = 'rejected';
  else if (!tool) failure = 'no-tool';
  else if (tool !== turn.tool || trace?.tool?.name !== tool) failure = 'wrong-tool';
  else if (!chart) failure = 'no-chart';
  else failure = turn.check(chart.view);
  return { trace, chart, tool, failure };
}

interface Sample {
  id: string;
  turn: number;
  expected: CaseTurn['tool'];
  tool: CaseTurn['tool'] | null;
  model: string | null;
  failure: string | null;
  repaired: boolean;
  elapsedMs: number;
  usage: ModelTrace['usage'] | null;
}

export async function assess(args: string[]) {
  const plan = assessmentPlan(args);
  const samples: Sample[] = [];
  let passedScenarios = 0;
  for (const scenario of cases) {
    let view: FigureView | undefined = scenario.initial;
    const messages: ChatMessage[] = [];
    for (const [index, turn] of scenario.turns.entries()) {
      messages.push({ role: 'user', content: turn.question });
      const request = readRequest({ messages, view, skill: plan.skill, repair: plan.repair });
      const start = performance.now();
      const events = plan.live ? await liveTurn(request, plan.url) : await simulate(request, turn, plan.injectErrors && ['custom', 'flowchart'].includes(scenario.id));
      const elapsedMs = Math.round(performance.now() - start);
      const { trace, chart, tool, failure } = grade(turn, events);
      samples.push({ id: scenario.id, turn: index + 1, expected: turn.tool, tool, model: trace?.model ?? null, failure, repaired: !!trace?.repair, elapsedMs, usage: (trace && totalUsage(trace)) ?? null });
      // 追问只能使用上一轮实际通过的图和图注。绝不拿夹具里的预期结果补齐失败的上下文。
      if (failure || !chart) break;
      view = chart.view;
      messages.push({ role: 'assistant', content: chart.caption });
      if (index === scenario.turns.length - 1) passedScenarios++;
    }
  }
  const passed = samples.filter((s) => !s.failure);
  const reports = samples.flatMap((s) => (s.usage ? [s.usage] : []));
  const summary = {
    scenarios: cases.length,
    passedScenarios,
    attempted: samples.length,
    skipped: plan.turns - samples.length,
    correctTool: samples.filter((s) => s.tool === s.expected).length,
    firstPass: passed.filter((s) => !s.repaired).length,
    repairs: samples.filter((s) => s.repaired).length,
    passedAfterRepair: passed.filter((s) => s.repaired).length,
    passed: passed.length,
    usageReports: reports.length,
    tokens: reports.length === samples.length ? reports.reduce((sum, usage) => sum + usage.total, 0) : null,
  };
  return { plan, summary, samples };
}

if (import.meta.main) {
  try {
    const result = await assess(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
    if (result.summary.passed !== result.plan.turns) process.exitCode = 1;
  } catch {
    console.error('评测未完成，已停止后续请求。检查本机 Playground、模型服务和命令参数。--inject-errors 只能离线使用。');
    process.exitCode = 2;
  }
}
