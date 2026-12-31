// 默认用固定参数离线经过同一个 runTurn。只有 --live 会向本机 Playground 发出请求。
import { parseArgs } from 'node:util';

import { readRequest } from '../../playground/agent/server/intent.ts';
import { runTurn } from '../../playground/agent/server/repair.ts';
import { API_PATH, totalUsage } from '../../playground/agent/src/protocol.ts';
import { cases } from './cases.ts';
import { complexCharts } from './complex-charts.ts';
import { complexDiagrams } from './complex-diagrams.ts';
import { conversation } from './conversation.ts';
import { localAgentURL } from './evaluate.ts';
import { grade } from './grading.ts';
import { holdout } from './holdout.ts';

import type { Challenge, ChallengeTurn } from './challenges.ts';
import type { ChatEvent, ChatMessage, ChatRequest, FigureView, ModelTool, ModelTrace } from '../../playground/agent/src/protocol.ts';

export const suites: Record<'basic' | 'complex' | 'holdout', Challenge[]> = {
  basic: cases,
  complex: [...complexCharts, ...complexDiagrams, ...conversation],
  holdout,
};

export const assessmentOptions = {
  suite: { type: 'string', default: 'basic' },
  live: { type: 'boolean', default: false },
  repair: { type: 'boolean', default: false },
  'no-skill': { type: 'boolean', default: false },
  'inject-errors': { type: 'boolean', default: false },
  url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' },
} as const;

export function assessmentPlan(args: string[]) {
  return makePlan(parseArgs({ args, options: assessmentOptions }).values);
}

export function makePlan(values: { suite: string; live: boolean; repair: boolean; 'no-skill': boolean; 'inject-errors': boolean; url: string }) {
  const suite = values.suite;
  if (suite !== 'basic' && suite !== 'complex' && suite !== 'holdout') throw new Error('请选择 basic、complex 或 holdout 题集。');
  if ((values.live || suite !== 'basic') && values['inject-errors']) throw new Error('注入错误只适用于基础题离线评测。');
  const turns = suites[suite].reduce((n, c) => n + c.turns.length, 0);
  return {
    suite: suite as keyof typeof suites,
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
async function simulate(request: ChatRequest, turn: ChallengeTurn, inject: boolean) {
  const events: ChatEvent[] = [];
  await runTurn(
    request,
    {
      model: 'offline',
      signal: new AbortController().signal,
      async generate({ onText }) {
        if (turn.tool === 'text') {
          if (turn.intent === 'clarify') {
            const args = { question: turn.reply };
            return { tool: { name: 'ask_clarification', arguments: JSON.stringify(args) }, args };
          }
          onText(turn.reply);
          return;
        }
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
  const rejected = end?.type === 'error' && (end.code === 'multiple-tools' || end.code === 'invalid-tool' || (end.feedback && (traces.length === 2 || traces[0]?.trace.tool)));
  if (end?.type !== 'done' && !rejected) throw new Error('服务未返回完整的工具结果。');
  return events;
}

export interface Sample {
  id: string;
  turn: number;
  expected: 'draw_chart' | 'draw_diagram' | 'read' | 'clarify';
  tool: ModelTool['name'] | null;
  model: string | null;
  failure: string | null;
  repaired: boolean;
  elapsedMs: number;
  usage: ModelTrace['usage'] | null;
}

export type Plan = ReturnType<typeof assessmentPlan>;

// 仅供本地实验复核工具与回复。默认的评测输出不含请求、模型原文或图表。
export interface Observation {
  sample: Sample;
  request: ChatRequest;
  events: ChatEvent[];
}

export function assess(args: string[]) {
  return runAssessment(assessmentPlan(args));
}

export async function runAssessment(plan: Plan, observe?: (record: Observation) => void) {
  const scenarios = suites[plan.suite];
  const samples: Sample[] = [];
  let passedScenarios = 0;
  for (const scenario of scenarios) {
    const figures: FigureView[] = scenario.initial ? [scenario.initial] : [];
    let view = scenario.initial;
    const messages: ChatMessage[] = [];
    for (const [index, turn] of scenario.turns.entries()) {
      // 焦点在宿主侧切换。沿用真实对话历史，只向模型提供当前图。
      if (turn.focus !== undefined) {
        view = figures[turn.focus];
        if (!view) throw new Error('评测引用的图尚未创建。');
      }
      messages.push({ role: 'user', content: turn.question });
      const request = readRequest({ messages, view, skill: plan.skill, repair: plan.repair });
      const start = performance.now();
      const events = plan.live ? await liveTurn(request, plan.url) : await simulate(request, turn, plan.injectErrors && ['custom', 'flowchart'].includes(scenario.id));
      const elapsedMs = Math.round(performance.now() - start);
      const { trace, chart, tool, failure, answer } = grade(turn, events);
      const expected = turn.tool === 'text' ? turn.intent : turn.tool;
      const sample = { id: scenario.id, turn: index + 1, expected, tool, model: trace?.model ?? null, failure, repaired: !!trace?.repair, elapsedMs, usage: (trace && totalUsage(trace)) ?? null };
      samples.push(sample);
      observe?.({ sample, request, events });
      if (failure) break;
      if (chart) {
        view = chart.view;
        figures.push(view);
      }
      messages.push({ role: 'assistant', content: answer });
      if (index === scenario.turns.length - 1) passedScenarios++;
    }
  }
  const passed = samples.filter((s) => !s.failure);
  const reports = samples.flatMap((s) => (s.usage ? [s.usage] : []));
  const summary = {
    scenarios: scenarios.length,
    passedScenarios,
    attempted: samples.length,
    skipped: plan.turns - samples.length,
    correctTool: samples.filter((s) => s.tool === s.expected).length,
    drawTurns: samples.filter((s) => s.expected === 'draw_chart' || s.expected === 'draw_diagram').length,
    passedRead: passed.filter((s) => s.expected === 'read').length,
    passedClarify: passed.filter((s) => s.expected === 'clarify').length,
    unexpectedDraw: samples.filter((s) => s.failure === 'unexpected-draw').length,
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
    console.error('评测未完成，已停止后续请求。检查本机 Playground、模型服务和 --suite basic|complex|holdout。--inject-errors 只用于基础题离线评测。');
    process.exitCode = 2;
  }
}
