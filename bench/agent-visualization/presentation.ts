// 每周一条骑行路线。对同一份数据只改变问题，分别检查选了哪种回答，以及宿主实际给出了什么。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { bindingRequest } from '../../playground/agent/src/binding-transport.ts';
import { resolvePresentation } from '../../playground/agent/src/presentation.ts';
import { PRESENTATION_PATH, presentationReply } from '../../playground/agent/src/presentation-transport.ts';
import { localAgentURL } from './evaluate.ts';

import type { ChartFocus } from '../../playground/agent/src/chart-focus.ts';
import type { PresentationPlan } from '../../playground/agent/src/presentation-transport.ts';
import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

const labels = {
  week: ['第7周', '第8周', '第9周', '第10周', '第11周', '第12周', '第13周', '第14周'],
  route: ['海棠路', '翠湖', '东堤', '白石桥', '山谷', '红枫坡', '古道', '银杏园'],
};
const columns = {
  booked: { name: '报名人数', unit: '人', values: [80, 125, 160, 95, 115, 137, 160, 130] },
  arrived: { name: '到场人数', unit: '人', values: [73, 110, 105, 80, 98, 137, 141, 115] },
  distance: { name: '骑行里程', unit: '公里', values: [8.5, 7.1, 11.3, 7.1, 10.5, 12.6, 10.2, 9.3] },
};
const dataset = createSeriesDataset(
  {
    datasetId: 'rides',
    version: 'v1',
    fields: [{ id: 'week', name: '周次', type: 'time' }, { id: 'route', name: '路线', type: 'category' }, ...Object.entries(columns).map(([id, { name, unit }]) => ({ id, name, unit, type: 'number' as const }))],
  },
  labels.week.map((week, i) => ({ week, route: labels.route[i], booked: columns.booked.values[i], arrived: columns.arrived.values[i], distance: columns.distance.values[i] })),
);
const { schema } = dataset;

const changes = { offset: 1, values: [45, 35, -65, 20, 22, 23, -30], highlights: [2], metrics: [130, 50, 2] };
const gaps = { offset: 0, values: [-7, -15, -55, -15, -17, 0, -19, -15], highlights: [2], metrics: [0, 7, 1] };
const change = { series: 0, index: 7, reference: { series: 0, index: 0 } };
const gap = { series: 0, index: 2, reference: { series: 1, index: 2 } };

interface Task {
  id: string;
  question: string;
  expected?: {
    label: keyof typeof labels;
    series: (keyof typeof columns)[];
    reading: PresentationPlan['reading'];
  } & ({ format: 'number'; mark: 'none'; value: number; signed: boolean; indices: number[] } | { format: 'chart'; mark: 'line' | 'area' | 'bar'; focus?: ChartFocus } | { format: 'pair'; mark: 'line' | 'area' | 'bar'; focus: ChartFocus; extra: typeof changes });
}

const tasks: Task[] = [
  { id: 'net', question: '最后一周报名人数比第一周净变化多少人？', expected: { format: 'number', label: 'week', series: ['booked'], mark: 'none', reading: 'change', value: 50, signed: true, indices: [0, 7] } },
  { id: 'trend', question: '想看看每周报名人数的整体走势。', expected: { format: 'chart', label: 'week', series: ['booked'], mark: 'line', reading: 'change', focus: change } },
  { id: 'trend-and-deltas', question: '想看看每周报名人数的整体走势，还要逐周对照比上周增减了多少人。', expected: { format: 'pair', label: 'week', series: ['booked'], mark: 'line', reading: 'change', focus: change, extra: changes } },
  { id: 'gap', question: '各路线的到场人数和报名人数差距最大是多少人？按到场减报名给一个带正负号的数。', expected: { format: 'number', label: 'route', series: ['arrived', 'booked'], mark: 'none', reading: 'gap', value: -55, signed: true, indices: [2] } },
  { id: 'gap-chart', question: '用并排柱状图对比各路线的到场人数和报名人数，标出差距最大的一条路线。', expected: { format: 'chart', label: 'route', series: ['arrived', 'booked'], mark: 'bar', reading: 'gap', focus: gap } },
  { id: 'gap-and-deltas', question: '用并排柱状图对比各路线的到场人数和报名人数，副图逐条画出到场减报名的差额。', expected: { format: 'pair', label: 'route', series: ['arrived', 'booked'], mark: 'bar', reading: 'gap', focus: gap, extra: gaps } },
  { id: 'latest', question: '最新一周有多少人到场？', expected: { format: 'number', label: 'week', series: ['arrived'], mark: 'none', reading: 'latest', value: 115, signed: false, indices: [7] } },
  { id: 'max', question: '各路线中报名人数最多是多少人？', expected: { format: 'number', label: 'route', series: ['booked'], mark: 'none', reading: 'max', value: 160, signed: false, indices: [2, 6] } },
  { id: 'min', question: '各路线里最短的骑行里程是多少公里？', expected: { format: 'number', label: 'route', series: ['distance'], mark: 'none', reading: 'min', value: 7.1, signed: false, indices: [1, 3] } },
  { id: 'range', question: '各路线里最长和最短的骑行里程相差多少公里？', expected: { format: 'number', label: 'route', series: ['distance'], mark: 'none', reading: 'range', value: 5.5, signed: false, indices: [1, 5] } },
  { id: 'swing', question: '报名人数相邻两周变化幅度最大的一次增减了多少人？只报带正负号的数。', expected: { format: 'number', label: 'week', series: ['booked'], mark: 'none', reading: 'swing', value: -65, signed: true, indices: [2, 3] } },
  { id: 'swing-and-deltas', question: '用面积图看每周报名人数，标出相邻变化幅度最大的一次，再配一张逐周增减图。', expected: { format: 'pair', label: 'week', series: ['booked'], mark: 'area', reading: 'swing', focus: { series: 0, index: 3, reference: { series: 0, index: 2 } }, extra: changes } },
  { id: 'plain', question: '只用两条折线画每周报名人数和到场人数，不要任何重点标注。', expected: { format: 'chart', label: 'week', series: ['booked', 'arrived'], mark: 'line', reading: 'plain' } },
  { id: 'max-chart', question: '按路线画报名人数柱状图，突出最高点。', expected: { format: 'chart', label: 'route', series: ['booked'], mark: 'bar', reading: 'max', focus: { series: 0, index: 2 } } },
  { id: 'turn', question: '在每周报名人数的折线上标出最明显的转折。', expected: { format: 'chart', label: 'week', series: ['booked'], mark: 'line', reading: 'turn', focus: { series: 0, index: 2, reference: { series: 0, index: 1 }, span: { from: 1, to: 3 } } } },
  { id: 'streak', question: '用折线图看每周报名人数，连续同向变化最长的是哪一段？', expected: { format: 'chart', label: 'week', series: ['booked'], mark: 'line', reading: 'streak', focus: { series: 0, index: 6, reference: { series: 0, index: 3 }, span: { from: 3, to: 6 } } } },
  { id: 'lookup', question: '第10周的到场人数是多少？' },
  { id: 'percent', question: '最后一周的报名人数比第一周增长了百分之几？' },
  { id: 'sum', question: '所有周加起来一共多少人次报名？' },
  { id: 'units', question: '按路线画出到场人数减去骑行里程的差值。' },
  { id: 'filter', question: '只看骑行里程超过十公里的路线，用柱状图对比报名人数。' },
  { id: 'direction', question: '报名人数哪两个相邻周之间增加的人数最多？不考虑下降。' },
];

function offline({ expected }: Task) {
  if (!expected) return { question: '改看全表走势吗？' };
  const { label, series, reading, format, mark } = expected;
  return { plan: { datasetId: schema.datasetId, version: schema.version, label, series: [...series], reading, format, mark } };
}

const order = ['number', 'chart', 'pair'];
function grade({ expected }: Task, body: unknown) {
  let reply;
  try {
    reply = presentationReply(body, schema);
  } catch {
    return 'invalid-plan';
  }
  if ('question' in reply) return expected ? 'unnecessary-clarification' : null;
  if (!expected) return 'outside-scope';
  const { label, series, reading, format, mark } = expected;
  if (reply.plan.format !== format) return order.indexOf(reply.plan.format) > order.indexOf(format) ? 'too-many-charts' : 'too-few-charts';
  if (reply.plan.label !== label) return 'axis';
  if (!isDeepStrictEqual(reply.plan.series, series)) return 'series';
  if (reply.plan.reading !== reading) return 'reading';
  if (reply.plan.mark !== mark) return 'mark';
  let result;
  try {
    result = resolvePresentation(dataset, reply.plan);
  } catch {
    return 'host-error';
  }
  const { unit } = columns[series[0]];
  if (result.format !== format) return 'host-format';
  if (result.format === 'number' && expected.format === 'number') {
    if ('chart' in result || 'brief' in result || 'focus' in result) return 'unexpected-chart';
    if (result.amount.value !== expected.value || result.amount.unit !== unit || result.amount.signed !== expected.signed) return 'amount';
    return isDeepStrictEqual(result.amount.indices, expected.indices) ? null : 'evidence';
  }
  if (result.format === 'number' || expected.format === 'number' || 'amount' in result) return 'host-format';
  const { chart } = result;
  const original = series.map((id) => ({ name: columns[id].name, values: columns[id].values }));
  if (chart.mark !== mark || chart.unit !== unit || !isDeepStrictEqual(chart.labels, labels[label]) || !isDeepStrictEqual(chart.series, original)) return 'primary';
  if (!isDeepStrictEqual(result.focus, expected.focus)) return 'annotation';
  if (result.format === 'chart' || expected.format === 'chart') return 'brief' in result ? 'unexpected-companion' : null;
  const { offset, values, highlights, metrics } = expected.extra;
  const { brief } = result;
  const companion = brief.companion;
  if (brief.offset !== offset || companion.mark !== 'bar' || companion.unit !== unit || !isDeepStrictEqual(companion.labels, labels[label].slice(offset)) || companion.series.length !== 1 || !isDeepStrictEqual(companion.series[0].values, values)) return 'companion';
  if (!isDeepStrictEqual(brief.highlights, highlights)) return 'companion-focus';
  if (
    !isDeepStrictEqual(
      brief.metrics.map((m) => m.value),
      metrics,
    )
  )
    return 'metrics';
  return null;
}

export async function evaluatePresentation(args: string[]) {
  const { values } = parseArgs({ args, options: { plan: { type: 'boolean' }, live: { type: 'boolean', default: false }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  const endpoint = new URL(PRESENTATION_PATH, localAgentURL(values.url));
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const repeat = Number(values.repeat);
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./presentation.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex');
  const cases = tasks.map(({ id, expected }) => ({ id, level: expected?.format ?? 'boundary' }));
  const plan = { suite: 'presentation', version: 1, hash, live: values.live, repeat, cases, maxRequests: values.live ? cases.length * repeat : 0 };
  if (values.plan) return plan;

  const levels = [...order, 'boundary'].map((level) => ({ level, attempted: 0, passed: 0 }));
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
    const report = await evaluatePresentation(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = 1;
  } catch {
    console.error('评测中断。请检查本机开发服务、模型和参数，用 --plan 确认请求上限。');
    process.exitCode = 2;
  }
}
