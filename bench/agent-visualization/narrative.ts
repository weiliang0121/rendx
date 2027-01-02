// 每周一站的巡展。原始列只留在宿主，转折和连续段的答案预先逐项核定。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { bindingRequest } from '../../playground/agent/src/binding-transport.ts';
import { INSIGHT_PATH, insightReply, resolveInsight } from '../../playground/agent/src/insight.ts';
import { localAgentURL } from './evaluate.ts';

import type { InsightPlan } from '../../playground/agent/src/insight.ts';
import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

const metrics = {
  adults: { name: '成人观众', unit: '人', values: [96, 106, 124, 137, 105, 74, 45, 121, 119, 98] },
  kids: { name: '儿童观众', unit: '人', values: [34, 27, 44, 26, 26, 29, 46, 29, 8, 7] },
  wait: { name: '平均等候时间', unit: '分钟', values: [8.1, 7.8, 7.8, 7.5, 7, 7.6, 7.5, 7.2, 7.4, 7.8] },
};
const venues = ['春江馆', '夏荷馆', '秋水馆', '冬雪馆', '枫林馆', '新月馆', '东湖馆', '云海馆', '松石馆', '朝霞馆'];
const weeks = venues.map((_, i) => '第' + (8 + i) + '周');
const dataset = createSeriesDataset(
  {
    datasetId: 'tour',
    version: 'v1',
    fields: [{ id: 'week', name: '周次', type: 'time' }, { id: 'venue', name: '展馆', type: 'category' }, ...Object.entries(metrics).map(([id, { name, unit }]) => ({ id, name, unit, type: 'number' as const }))],
  },
  venues.map((venue, i) => ({ venue, week: weeks[i], adults: metrics.adults.values[i], kids: metrics.kids.values[i], wait: metrics.wait.values[i] })),
);
const { schema } = dataset;
interface Task {
  id: string;
  question: string;
  expected?: { reading: 'turn' | 'streak'; field: keyof typeof metrics; mark: InsightPlan['mark']; from: number; index: number; to: number; delta: number };
}

// 成人观众的最长升降段并列，儿童观众有两个同分峰值，等候时间的持平处截断下降段。
const tasks: Task[] = [
  { id: 'valley', question: '用折线画每周成人观众人数，标出最明显的一次局部转折，峰和谷都考虑。', expected: { reading: 'turn', field: 'adults', mark: 'line', from: 5, index: 6, to: 7, delta: -29 } },
  { id: 'tied-peaks', question: '按周画儿童观众的柱状图，找出前后方向反转最明显的那一周。', expected: { reading: 'turn', field: 'kids', mark: 'bar', from: 1, index: 2, to: 3, delta: 17 } },
  { id: 'decimal-turn', question: '画每周平均等候时间的面积图，突出最明显的拐点，看看前后两周。', expected: { reading: 'turn', field: 'wait', mark: 'area', from: 3, index: 4, to: 5, delta: -0.5 } },
  { id: 'tied-runs', question: '按周用折线展示成人观众，哪段连续上升或连续下降的次数最多？', expected: { reading: 'streak', field: 'adults', mark: 'line', from: 0, index: 3, to: 3, delta: 41 } },
  { id: 'fall', question: '用面积图展示每周儿童观众，突出连续同向变化最久的一段。', expected: { reading: 'streak', field: 'kids', mark: 'area', from: 6, index: 9, to: 9, delta: -39 } },
  { id: 'plateau', question: '用柱状图画每周平均等候时间，哪一段连续走高或走低的时间最长？持平就中断。', expected: { reading: 'streak', field: 'wait', mark: 'bar', from: 2, index: 4, to: 4, delta: -0.8 } },
  { id: 'outlier', question: '对每周成人观众做统计异常检测，把超出三个标准差的异常周都标出来。' },
  { id: 'cause', question: '分析平均等候时间转折的原因，判断是否因为增开了检票口。' },
  { id: 'goal', question: '给每周儿童观众加一条 30 人的目标线，标出首次达标的周次。' },
  { id: 'forecast', question: '根据成人观众连续变化的趋势，预测下周有多少成人观众。' },
  { id: 'category', question: '横轴必须是展馆，找出成人观众人数连续同向变化最久的区间。' },
  { id: 'one-direction', question: '只找每周平均等候时间连续上升最久的区间，不考虑下降。' },
];

function offline({ expected }: Task) {
  if (!expected) return { question: '可以改为查看每周走势吗？' };
  const { field, mark, reading } = expected;
  const plan: InsightPlan = { datasetId: schema.datasetId, version: schema.version, series: [field], label: 'week', mark, reading };
  return { plan };
}

function grade({ expected }: Task, body: unknown) {
  try {
    const reply = insightReply(body, schema);
    if ('question' in reply) return expected ? 'unnecessary-clarification' : null;
    if (!expected) return 'outside-scope';
    const { field, reading, mark, from, index, to, delta } = expected;
    const { name, unit, values } = metrics[field];
    if (reply.plan.reading !== reading) return 'reading';
    const {
      view: { chart },
      focus,
      insight,
    } = resolveInsight(dataset, reply.plan);
    if (chart.mark !== mark) return 'mark';
    if (!isDeepStrictEqual(chart.labels, weeks)) return 'labels';
    if (chart.unit !== unit || !isDeepStrictEqual(chart.series, [{ name, values }])) return 'series';
    if (insight.kind !== reading) return 'reading';
    if (focus.index !== index || focus.series !== 0) return 'target';
    if (focus.reference?.index !== from || focus.reference.series !== 0) return 'reference';
    if (focus.span?.from !== from || focus.span.to !== to) return 'span';
    if (insight.base !== values[from] || insight.value !== values[index] || insight.baseLabel !== weeks[from] || insight.valueLabel !== weeks[index]) return 'values';
    return insight.delta === delta ? null : 'delta';
  } catch {
    return 'invalid-plan';
  }
}

export async function evaluateNarrative(args: string[]) {
  const { values } = parseArgs({ args, options: { plan: { type: 'boolean' }, live: { type: 'boolean', default: false }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  const endpoint = new URL(INSIGHT_PATH, localAgentURL(values.url));
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const repeat = Number(values.repeat);
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./narrative.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex');
  const cases = tasks.map(({ id, expected }) => ({ id, level: expected?.reading ?? 'boundary' }));
  const plan = { suite: 'narrative', version: 1, hash, live: values.live, repeat, cases, maxRequests: values.live ? cases.length * repeat : 0 };
  if (values.plan) return plan;

  const levels = ['turn', 'streak', 'boundary'].map((level) => ({ level, attempted: 0, passed: 0 }));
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
    const report = await evaluateNarrative(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = 1;
  } catch {
    console.error('评测中断。请检查本机开发服务、模型和参数，用 --plan 确认请求上限。');
    process.exitCode = 2;
  }
}
