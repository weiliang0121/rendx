// 默认用固定参数离线经过同一个 runTurn。只有 --live 会向本机 Playground 发出请求。
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { readRequest } from '../../playground/agent/server/intent.ts';
import { runTurn } from '../../playground/agent/server/repair.ts';
import { selectSkillModules } from '../../playground/agent/server/skill.ts';
import { API_PATH, calculationMode, isDatasetMode, isSkillVariant, totalUsage } from '../../playground/agent/src/protocol.ts';
import { encodeReferences } from '../../playground/agent/src/references.ts';
import { gradeResponse } from './answer.ts';
import { calculations } from './calculations.ts';
import { cases } from './cases.ts';
import { complexCharts } from './complex-charts.ts';
import { complexDiagrams } from './complex-diagrams.ts';
import { conversation } from './conversation.ts';
import { datasetCases } from './dataset.ts';
import { decisionCharts } from './decision-charts.ts';
import { decisionIntents } from './decision-intents.ts';
import { localAgentURL } from './evaluate.ts';
import { holdout } from './holdout.ts';
import { scale } from './reference-scale.ts';
import { references } from './references.ts';
import { transfer } from './transfer.ts';
import { transforms } from './transforms.ts';

import type { Challenge, ChallengeTurn } from './challenges.ts';
import type { ChartData, ChatEvent, ChatMessage, ChatRequest, FigureView, ModelTool, ModelTrace, SkillModule } from '../../playground/agent/src/protocol.ts';

export const suites: Record<'basic' | 'complex' | 'holdout' | 'decision' | 'transfer' | 'calculations' | 'transforms' | 'references' | 'scale' | 'dataset', Challenge[]> = {
  basic: cases,
  complex: [...complexCharts, ...complexDiagrams, ...conversation],
  holdout,
  decision: [...decisionCharts, ...decisionIntents],
  transfer,
  calculations,
  transforms,
  references,
  scale,
  dataset: datasetCases,
};

export const assessmentOptions = {
  suite: { type: 'string', default: 'basic' },
  live: { type: 'boolean', default: false },
  calculate: { type: 'boolean', default: false },
  transform: { type: 'boolean', default: false },
  references: { type: 'boolean', default: false },
  repair: { type: 'boolean', default: false },
  dataset: { type: 'string' },
  skill: { type: 'string' },
  context: { type: 'string', default: 'conversation' },
  'no-skill': { type: 'boolean', default: false },
  'inject-errors': { type: 'boolean', default: false },
  url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' },
} as const;

export function assessmentPlan(args: string[]) {
  return makePlan(parseArgs({ args, options: assessmentOptions }).values);
}

interface ToolSettings {
  calculate?: boolean;
  transform?: boolean;
  references?: boolean;
  dataset?: string;
  repair: boolean;
}

export function checkTools(suite: string, { calculate, transform, references, dataset, repair }: ToolSettings) {
  if (suite === 'dataset') {
    if (!isDatasetMode(dataset) || repair || calculate || transform || references) throw new Error('dataset 题集须单独使用 full 或 schema 模式。');
  } else if (dataset !== undefined) throw new Error('仅 dataset 题集支持 --dataset 和 --compare dataset。');
  if (transform && ((suite !== 'transforms' && suite !== 'references' && suite !== 'scale') || repair || calculate)) throw new Error('数据变换仅用于 transforms、references 和 scale 题集，不能同时开启纠错或读图计算。');
  if ((suite === 'references' || suite === 'scale') && !transform) throw new Error(suite + ' 题集需要开启 --transform。');
  if (references && !transform && !(calculate && suite === 'calculations')) throw new Error('ID 引用需要开启数据变换或在 calculations 题集中开启读图计算。');
}

export function makePlan(values: ToolSettings & { suite: string; live: boolean; skill?: string; context: string; 'no-skill': boolean; 'inject-errors': boolean; url: string }) {
  const suite = values.suite;
  if (!Object.hasOwn(suites, suite)) throw new Error('请选择题集 ' + Object.keys(suites).join('、') + '。');
  const mode = values.dataset ?? (suite === 'dataset' ? 'schema' : undefined);
  checkTools(suite, { ...values, dataset: mode });
  if (values['no-skill'] && values.skill !== undefined) throw new Error('不能同时指定 --skill 和 --no-skill。');
  const skill = values.skill ?? (values['no-skill'] ? 'off' : 'full');
  if (skill !== 'off' && skill !== 'full' && !isSkillVariant(skill)) throw new Error('请选择 off、full、compact、routed 或 examples。');
  const context = values.context;
  if (context !== 'fixed' && context !== 'conversation') throw new Error('请选择 conversation 或 fixed 上下文。');
  if ((values.live || suite !== 'basic') && values['inject-errors']) throw new Error('注入错误只适用于基础题离线评测。');
  const turns = suites[suite as keyof typeof suites].reduce((n, c) => n + c.turns.length, 0);
  return {
    suite: suite as keyof typeof suites,
    live: values.live,
    url: localAgentURL(values.url),
    context: context as 'fixed' | 'conversation',
    skill: skill !== 'off',
    skillVariant: skill === 'off' || skill === 'full' ? undefined : skill,
    calculate: !!values.calculate,
    transform: !!values.transform,
    references: !!values.references,
    dataset: isDatasetMode(mode) ? mode : undefined,
    repair: values.repair,
    injectErrors: values['inject-errors'],
    turns,
    maxRequests: values.live ? turns * (values.repair ? 2 : 1) : 0,
  };
}

// 只替换模型输出。两类工具各注入一次首轮错误，第二次能否被调用由宿主决定。
async function simulate(request: ChatRequest, turn: ChallengeTurn, inject: boolean) {
  const events: ChatEvent[] = [];
  function dataCall(name: 'calculate_chart' | 'transform_chart', plan: Record<string, unknown>) {
    const args = request.references ? encodeReferences(name, plan, request.view) : plan;
    return { tool: { name, arguments: JSON.stringify(args) }, args };
  }
  await runTurn(
    request,
    {
      model: 'offline',
      signal: new AbortController().signal,
      async generate({ onText }) {
        if (request.dataset) {
          const args = turn.tool === 'text' ? turn.query : turn.args;
          if (args) return { tool: { name: 'query_dataset', arguments: JSON.stringify(args) }, args };
        }
        if (request.transform && turn.transform) return dataCall('transform_chart', turn.transform);
        if (turn.tool === 'text') {
          if (calculationMode(request) !== 'off' && turn.calculation) return dataCall('calculate_chart', turn.calculation);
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
  calculate?: true;
  transform?: true;
  references?: true;
  dataset?: ModelTrace['dataset'];
  /** 只记录经核对的模块名。空数组表示路由后只用了基础指引。 */
  skillModules?: SkillModule[];
  failure: string | null;
  repaired: boolean;
  elapsedMs: number;
  usage: ModelTrace['usage'] | null;
  /** 先过数据与操作检查，再单列偏好。未出图或出错时不计为选图偏差。 */
  preference?: { actual: ChartData['mark'] | null; preferred: ChartData['mark'][] };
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

// 纠错前后的每条 trace 都要与同一份原始请求匹配，不能只核对最后一次。
export function checkSkillTrace(request: ChatRequest, events: ChatEvent[], recordedModules?: SkillModule[], offered = calculationMode(request) !== 'off') {
  const variant = request.skillVariant;
  const expected = variant === 'routed' || variant === 'examples' ? (recordedModules ?? selectSkillModules(request)) : undefined;
  const traces = events.filter((e) => e.type === 'trace');
  const references = request.references && (offered || request.transform);
  const mismatch = traces.some(({ trace }) => {
    const name = trace.tool?.name;
    if (trace.dataset !== request.dataset) return true;
    if (request.dataset ? name && name !== 'query_dataset' && name !== 'ask_clarification' : name === 'query_dataset') return true;
    if (trace.references !== (references || undefined)) return true;
    if (trace.transform !== (request.transform || undefined)) return true;
    if (request.transform ? name && name !== 'transform_chart' && name !== 'ask_clarification' : name === 'transform_chart') return true;
    if (references && offered && calculationMode(request) === 'read' && name && name !== 'calculate_chart' && name !== 'ask_clarification') return true;
    return trace.calculate !== (offered || undefined) || (name === 'calculate_chart' && !offered) || trace.skill !== (request.skill ?? true) || trace.skillVariant !== variant || !isDeepStrictEqual(trace.skillModules, expected) || (trace.repair && !request.repair);
  });
  const invalid = events.find((e) => e.type === 'error' && e.code === 'invalid-reference');
  const tool = traces[0]?.trace.tool?.name;
  if (invalid && (!references || traces.length !== 1 || invalid !== events.at(-1) || (tool !== 'calculate_chart' && tool !== 'transform_chart'))) throw new Error('ID 引用错误与工具调用不一致。');
  if (request.dataset && (traces.length !== 1 || (!tool && events.at(-1)?.type !== 'error'))) throw new Error('数据集工具的实际设置与调用记录不一致。');
  if (mismatch || ((request.transform || request.calculate || expected !== undefined) && !traces.length)) throw new Error('模型服务的实际设置与对照组不一致。');
  return traces.at(-1)?.trace.skillModules;
}

export async function runAssessment(plan: Plan, observe?: (record: Observation) => void) {
  const scenarios = suites[plan.suite];
  const samples: Sample[] = [];
  let passedScenarios = 0;
  for (const scenario of scenarios) {
    let succeeded = true;
    const figures: FigureView[] = scenario.initial ? [scenario.initial] : [];
    let view = scenario.initial;
    const messages: ChatMessage[] = [];
    for (const [index, turn] of scenario.turns.entries()) {
      // 焦点在宿主侧切换。只向模型提供当前图。
      if (turn.focus !== undefined) {
        view = figures[turn.focus];
        if (!view) throw new Error('评测引用的图尚未创建。');
      }
      messages.push({ role: 'user', content: turn.question });
      const request = readRequest({ messages, view, dataset: plan.dataset, skill: plan.skill, skillVariant: plan.skillVariant, calculate: plan.calculate || undefined, transform: plan.transform || undefined, references: plan.references || undefined, repair: plan.repair });
      const start = performance.now();
      const events = plan.live ? await liveTurn(request, plan.url) : await simulate(request, turn, plan.injectErrors && ['custom', 'flowchart'].includes(scenario.id));
      const elapsedMs = Math.round(performance.now() - start);
      const skillModules = checkSkillTrace(request, events);
      const graded = gradeResponse(turn, events);
      const { trace, chart, tool, failure } = graded;
      const expected = turn.tool === 'text' ? turn.intent : turn.tool;
      const sample: Sample = { id: scenario.id, turn: index + 1, expected, tool, model: trace?.model ?? null, failure, repaired: !!trace?.repair, elapsedMs, usage: (trace && totalUsage(trace)) ?? null };
      if (trace?.calculate) sample.calculate = true;
      if (trace?.transform) sample.transform = true;
      if (trace?.references) sample.references = true;
      if (trace?.dataset) sample.dataset = trace.dataset;
      if (skillModules) sample.skillModules = skillModules;
      if (turn.preferredMarks) sample.preference = { actual: chart && chart.view.source !== 'diagram' ? chart.view.chart.mark : null, preferred: turn.preferredMarks };
      samples.push(sample);
      observe?.({ sample, request, events });
      if (failure) {
        succeeded = false;
        if (plan.context === 'conversation') break;
      }
      if (index + 1 === scenario.turns.length) break;
      // 固定模式只把上一轮的标准回复与视图带入下一轮。参考调用在本地完成，
      // 不受实测结果、错误注入或纠错影响，不发送本题答案，也不计入耗时与用量。
      let previous = graded;
      if (plan.context === 'fixed') {
        const reference = { ...request, skill: false, skillVariant: undefined, calculate: undefined, transform: undefined, references: undefined, repair: false };
        previous = gradeResponse(turn, await simulate(reference, turn, false));
        if (previous.failure) throw new Error('无法构建固定上文 ' + scenario.id + '/' + (index + 1));
      }
      if (previous.chart) {
        view = previous.chart.view;
        figures.push(view);
      }
      messages.push({ role: 'assistant', content: previous.answer });
    }
    if (succeeded) passedScenarios++;
  }
  const passed = samples.filter((s) => !s.failure);
  const reports = samples.flatMap((s) => (s.usage ? [s.usage] : []));
  const summary = {
    scenarios: scenarios.length,
    passedScenarios,
    attempted: samples.length,
    skipped: plan.turns - samples.length,
    correctTool: samples.filter((s) => s.tool === s.expected || (s.expected === 'draw_chart' && (s.tool === 'transform_chart' || s.tool === 'query_dataset'))).length,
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
    console.error('评测未完成，已停止后续请求。检查本机 Playground、模型服务和 --suite ' + Object.keys(suites).join('|') + '。--inject-errors 只用于基础题离线评测。');
    process.exitCode = 2;
  }
}
