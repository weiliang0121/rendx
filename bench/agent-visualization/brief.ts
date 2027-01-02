// 每周一站的流动图书车。原始行只交给宿主，副图与关键数字用独立列出的答案核对。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { bindingRequest } from '../../playground/agent/src/binding-transport.ts';
import { resolveBrief } from '../../playground/agent/src/brief.ts';
import { BRIEF_PATH, briefReply } from '../../playground/agent/src/brief-transport.ts';
import { localAgentURL } from './evaluate.ts';

import type { BriefPlan } from '../../playground/agent/src/brief-transport.ts';
import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

const labels = {
  week: ['第8周', '第9周', '第10周', '第11周', '第12周', '第13周', '第14周', '第15周'],
  stop: ['山茶站', '春晓站', '风荷站', '野渡站', '文竹站', '钟楼站', '上林站', '星河站'],
};
const columns = {
  lent: { name: '借出册数', unit: '册', values: [120, 152, 152, 97, 131, 150, 166, 158] },
  back: { name: '归还册数', unit: '册', values: [119, 141, 159, 107, 131, 153, 135, 157] },
  wait: { name: '平均等候时间', unit: '分钟', values: [5.8, 5.6, 6.2, 5.5, 5.5, 5.2, 5, 4.9] },
};
const dataset = createSeriesDataset(
  {
    datasetId: 'bookmobile',
    version: 'v1',
    fields: [{ id: 'week', name: '周次', type: 'time' }, { id: 'stop', name: '站点', type: 'category' }, ...Object.entries(columns).map(([id, { name, unit }]) => ({ id, name, unit, type: 'number' as const }))],
  },
  labels.week.map((week, i) => ({ week, stop: labels.stop[i], lent: columns.lent.values[i], back: columns.back.values[i], wait: columns.wait.values[i] })),
);
const { schema } = dataset;

const answers = {
  lending: { series: ['lent'], diffs: [32, 0, -55, 34, 19, 16, -8], metrics: [158, 38, 2] },
  waiting: { series: ['wait'], diffs: [-0.2, 0.6, -0.7, 0, -0.3, -0.2, -0.1], metrics: [4.9, -0.9, 5] },
  balance: { series: ['lent', 'back'], diffs: [1, 11, -7, -10, 0, -3, 31, 1], metrics: [4, 3, 1] },
  reverse: { series: ['back', 'lent'], diffs: [-1, -11, 7, 10, 0, 3, -31, -1], metrics: [3, 4, 1] },
} as const;

interface Task {
  id: string;
  question: string;
  expected?: {
    answer: keyof typeof answers;
    label: keyof typeof labels;
    mark: BriefPlan['mark'];
    reading: BriefPlan['reading'];
    from: number;
    index: number;
    delta: number;
    highlights: number[];
  };
}

const tasks: Task[] = [
  { id: 'overview', question: '用折线图概览每周借出册数的走势，配一张逐周增减图。', expected: { answer: 'lending', label: 'week', mark: 'line', reading: 'change', from: 0, index: 7, delta: 38, highlights: [2] } },
  { id: 'swing', question: '主图用面积图画每周平均等候时间，哪两个相邻周之间变化最大？增减都算。', expected: { answer: 'waiting', label: 'week', mark: 'area', reading: 'swing', from: 2, index: 3, delta: -0.7, highlights: [2] } },
  { id: 'turn', question: '用折线画每周借出册数，标出最明显的局部转折，副图看前后两次变化。', expected: { answer: 'lending', label: 'week', mark: 'line', reading: 'turn', from: 2, index: 3, delta: -55, highlights: [2, 3] } },
  { id: 'streak', question: '用柱状图画每周平均等候时间，突出连续同向变化次数最多的一段。', expected: { answer: 'waiting', label: 'week', mark: 'bar', reading: 'streak', from: 4, index: 7, delta: -0.6, highlights: [4, 5, 6] } },
  { id: 'weekly', question: '用两条折线比较每周借出册数与归还册数，再看每周两者的差额。', expected: { answer: 'balance', label: 'week', mark: 'line', reading: 'gap', from: 6, index: 6, delta: 31, highlights: [6] } },
  { id: 'stations', question: '按站点并排画借出册数与归还册数的柱状图，副图用借出减归还。', expected: { answer: 'balance', label: 'stop', mark: 'bar', reading: 'gap', from: 6, index: 6, delta: 31, highlights: [6] } },
  { id: 'reversed', question: '按站点并排画归还册数与借出册数的柱状图，副图用归还减借出。', expected: { answer: 'reverse', label: 'stop', mark: 'bar', reading: 'gap', from: 6, index: 6, delta: -31, highlights: [6] } },
  { id: 'category', question: '必须以站点为横轴，只画借出册数，并展示相邻站点之间的增减。' },
  { id: 'units', question: '按周展示借出册数和平均等候时间，副图画出这两列相减的结果。' },
  { id: 'percent', question: '按周画归还册数，副图必须展示比上一周增长了百分之几。' },
  { id: 'filter', question: '只画借出册数超过归还册数的那些站点，比较两者差额。' },
  { id: 'cause', question: '用折线展示每周借出册数，解释发生转折的原因，判断是否因为延长了营业时间。' },
  { id: 'direction', question: '展示每周平均等候时间，只标出连续下降最久的一段，不考虑上升。' },
  { id: 'forecast', question: '画每周借出册数的走势并预测下一周会借出多少册。' },
];

function offline({ expected }: Task) {
  if (!expected) return { question: '可以改为对比现有指标吗？' };
  const { answer, label, mark, reading } = expected;
  const plan: BriefPlan = { datasetId: schema.datasetId, version: schema.version, label, mark, reading, series: [...answers[answer].series] };
  return { plan };
}

function grade({ expected }: Task, body: unknown) {
  let reply;
  try {
    reply = briefReply(body, schema);
  } catch {
    return 'invalid-plan';
  }
  if ('question' in reply) return expected ? 'unnecessary-clarification' : null;
  if (!expected) return 'outside-scope';
  const { label, mark, reading, answer, from, index, delta, highlights } = expected;
  const { series, diffs, metrics } = answers[answer];
  if (reply.plan.reading !== reading) return 'reading';
  if (reply.plan.label !== label) return 'axis';
  if (!isDeepStrictEqual(reply.plan.series, series)) return 'series';
  if (reply.plan.mark !== mark) return 'mark';
  let result;
  try {
    result = resolveBrief(dataset, reply.plan);
  } catch {
    return 'host-error';
  }
  const { primary, companion } = result;
  const { chart } = primary.view;
  const { unit } = columns[series[0]];
  const pair = reading === 'gap';
  if (chart.mark !== mark || companion.mark !== 'bar') return 'chart-type';
  if (!isDeepStrictEqual(chart.labels, labels[label])) return 'primary-labels';
  const original = series.map((id) => ({ name: columns[id].name, values: columns[id].values }));
  if (chart.unit !== unit || !isDeepStrictEqual(chart.series, original)) return 'primary-values';
  if (primary.insight.kind !== reading || primary.focus.index !== index || primary.focus.series !== 0 || primary.focus.reference.index !== from || primary.focus.reference.series !== (pair ? 1 : 0) || primary.insight.delta !== delta) return 'primary-focus';
  const offset = pair ? 0 : 1;
  if (result.offset !== offset || !isDeepStrictEqual(companion.labels, labels[label].slice(offset))) return 'companion-labels';
  if (companion.unit !== unit || companion.series.length !== 1 || !isDeepStrictEqual(companion.series[0].values, diffs)) return 'companion-values';
  if (!isDeepStrictEqual(result.highlights, highlights)) return 'companion-focus';
  if (result.metrics.length !== 3 || result.metrics.some((m, i) => m.value !== metrics[i])) return 'metrics';
  const units = pair ? ['项', '项', '项'] : [unit, unit, '次'];
  if (result.metrics.some((m, i) => m.unit !== units[i] || m.signed !== (!pair && i === 1))) return 'metric-format';
  return null;
}

export async function evaluateBrief(args: string[]) {
  const { values } = parseArgs({ args, options: { plan: { type: 'boolean' }, live: { type: 'boolean', default: false }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  const endpoint = new URL(BRIEF_PATH, localAgentURL(values.url));
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const repeat = Number(values.repeat);
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./brief.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex');
  const cases = tasks.map(({ id, expected }) => ({ id, level: expected ? (expected.reading === 'gap' ? 'gap' : 'trend') : 'boundary' }));
  const plan = { suite: 'brief', version: 1, hash, live: values.live, repeat, cases, maxRequests: values.live ? cases.length * repeat : 0 };
  if (values.plan) return plan;

  const levels = ['trend', 'gap', 'boundary'].map((level) => ({ level, attempted: 0, passed: 0 }));
  const misses: { round: number; id: string; failure: string }[] = [];
  const failures: Record<string, number> = {};
  const times: number[] = [];
  const usage: ModelUsage[] = [];
  let model: string | undefined;
  async function request(question: string) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { origin: endpoint.origin, 'content-type': 'application/json' },
      body: JSON.stringify(bindingRequest({ schema, question })),
      signal: AbortSignal.timeout(75000),
      redirect: 'error',
    });
    if (!response.ok && response.status !== 422) throw new Error('本机服务不可用。');
    const reply = await response.json();
    if (typeof reply?.model !== 'string' || !/^[a-z0-9.-]+$/i.test(reply.model) || (model && model !== reply.model)) throw new Error('模型缺失或中途变更。');
    model = reply.model;
    const u = reply.usage;
    if (u && [u.input, u.output, u.total].every((n) => Number.isSafeInteger(n) && n >= 0) && u.input + u.output === u.total) usage.push({ input: u.input, output: u.output, total: u.total });
    return response.ok ? reply : null;
  }
  for (let round = 1; round <= repeat; round++) {
    for (const [i, task] of tasks.entries()) {
      const start = performance.now();
      const failure = grade(task, values.live ? await request(task.question) : offline(task));
      times.push(Math.round(performance.now() - start));
      const level = levels.find((l) => l.level === cases[i].level)!;
      level.attempted++;
      if (failure) {
        failures[failure] = (failures[failure] ?? 0) + 1;
        misses.push({ round, id: task.id, failure });
      } else level.passed++;
    }
  }
  const attempted = times.length;
  times.sort((a, b) => a - b);
  const quantile = (p: number) => (values.live ? times[Math.ceil(attempted * p) - 1] : null);
  const tokens = usage.length === attempted ? usage.reduce((sum, u) => ({ input: sum.input + u.input, output: sum.output + u.output, total: sum.total + u.total }), { input: 0, output: 0, total: 0 }) : null;
  return { ...plan, model: model ?? null, attempted, passed: attempted - misses.length, levels, failures, misses, usageReports: usage.length, tokens, p50Ms: quantile(0.5), p95Ms: quantile(0.95) };
}

if (import.meta.main) {
  try {
    const report = await evaluateBrief(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = 1;
  } catch {
    console.error('评测中断。请检查本机开发服务、模型和参数，用 --plan 确认请求上限。');
    process.exitCode = 2;
  }
}
