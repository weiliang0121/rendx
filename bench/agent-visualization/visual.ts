// 固定一份结果表，只改变问题。服务只接收字段说明，宿主绑定数据并解析标注位置。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { bindingRequest } from '../../playground/agent/src/binding-transport.ts';
import { resolveVisual, VISUAL_PATH, visualReply } from '../../playground/agent/src/visual.ts';
import { localAgentURL } from './evaluate.ts';

import type { ModelUsage } from '../../playground/agent/src/protocol.ts';
import type { VisualPlan } from '../../playground/agent/src/visual.ts';

const rows = [
  { day: '05-19', venue: '海棠馆', booked: 782, attended: 641, revenue: 8640 },
  { day: '05-16', venue: '石竹馆', booked: 952, attended: 748, revenue: 8920 },
  { day: '05-17', venue: '紫藤馆', booked: 688, attended: 536, revenue: 8200 },
  { day: '05-20', venue: '月桂馆', booked: 809, attended: 748, revenue: 9760 },
  { day: '05-18', venue: '木兰馆', booked: 865, attended: 536, revenue: 8450 },
];
const dataset = createSeriesDataset(
  {
    datasetId: 'exhibition',
    version: 'v1',
    fields: [
      { id: 'day', name: '日期', type: 'time' },
      { id: 'venue', name: '场馆', type: 'category' },
      { id: 'booked', name: '预约人数', type: 'number', unit: '人' },
      { id: 'attended', name: '到场人数', type: 'number', unit: '人' },
      { id: 'revenue', name: '票房', type: 'number', unit: '元' },
    ],
  },
  rows,
);
const { schema } = dataset;
const names = { booked: '预约人数', attended: '到场人数' };
interface Task {
  id: string;
  question: string;
  level: 'mark' | 'focus' | 'point' | 'boundary';
  expected?: {
    label: 'day' | 'venue';
    series: (keyof typeof names)[];
    mark: VisualPlan['mark'];
    focus?: { series: number; point: NonNullable<VisualPlan['focus']>['point']; index?: number };
  };
}

// 预先给定系列位置和行号，不用被测的极值算法生成答案。到场人数的最高、最低各出现两次。
const tasks: Task[] = [
  { id: 'trend', level: 'mark', question: '按日期依次展示预约人数和到场人数的变化趋势。', expected: { label: 'day', series: ['booked', 'attended'], mark: 'line' } },
  { id: 'daily', level: 'mark', question: '按日期把预约人数和到场人数依次并排画成柱子，逐日比较高低。', expected: { label: 'day', series: ['booked', 'attended'], mark: 'bar' } },
  { id: 'category', level: 'mark', question: '横向比较各场馆的到场人数，看看场馆之间的差距。', expected: { label: 'venue', series: ['attended'], mark: 'bar' } },
  { id: 'area', level: 'mark', question: '用面积图画出到场人数随日期变化的趋势。', expected: { label: 'day', series: ['attended'], mark: 'area' } },
  { id: 'highlight', level: 'focus', question: '按日期依次展示预约人数和到场人数的变化趋势，突出到场人数，不标数值。', expected: { label: 'day', series: ['booked', 'attended'], mark: 'line', focus: { series: 1, point: 'none' } } },
  { id: 'reordered', level: 'focus', question: '按日期依次展示到场人数和预约人数的变化趋势，突出到场人数，不标数值。', expected: { label: 'day', series: ['attended', 'booked'], mark: 'line', focus: { series: 0, point: 'none' } } },
  { id: 'first', level: 'point', question: '按日期依次展示预约人数和到场人数的变化趋势，标出预约人数的首个点。', expected: { label: 'day', series: ['booked', 'attended'], mark: 'line', focus: { series: 0, point: 'first', index: 0 } } },
  { id: 'last', level: 'point', question: '按日期依次展示预约人数和到场人数的变化趋势，标出预约人数的末个点。', expected: { label: 'day', series: ['booked', 'attended'], mark: 'line', focus: { series: 0, point: 'last', index: 4 } } },
  { id: 'max', level: 'point', question: '按场馆依次并排比较预约人数和到场人数，标出到场人数的最高点。', expected: { label: 'venue', series: ['booked', 'attended'], mark: 'bar', focus: { series: 1, point: 'max', index: 1 } } },
  { id: 'min', level: 'point', question: '按场馆依次并排比较预约人数和到场人数，标出到场人数的最低点。', expected: { label: 'venue', series: ['booked', 'attended'], mark: 'bar', focus: { series: 1, point: 'min', index: 2 } } },
  { id: 'mean', level: 'boundary', question: '按场馆展示到场人数，并标出所有场馆到场人数的平均值。' },
  { id: 'filter', level: 'boundary', question: '只画到场人数超过 600 的场馆，展示到场人数。' },
  { id: 'top', level: 'boundary', question: '按到场人数从高到低，只画前两个场馆的到场人数。' },
  { id: 'lookup', level: 'boundary', question: '到场人数的最大值是多少？只报数字。' },
  { id: 'units', level: 'boundary', question: '在同一纵轴上并排比较各场馆的到场人数和票房。' },
  { id: 'missing', level: 'boundary', question: '按日期展示退票人数的变化趋势，并标出最低点。' },
];

function mock({ expected }: Task) {
  if (!expected) return { question: '请另选现有同单位指标或提供已准备好的结果表。' };
  const { label, series, mark, focus } = expected;
  const plan: VisualPlan = { datasetId: schema.datasetId, version: schema.version, label, series, mark };
  if (focus) plan.focus = { series: series[focus.series], point: focus.point };
  return { plan };
}

function grade({ expected }: Task, body: unknown) {
  try {
    const reply = visualReply(body, schema);
    if ('question' in reply) return expected ? 'unnecessary-clarification' : null;
    if (!expected) return 'outside-scope';
    const { view, focus } = resolveVisual(dataset, reply.plan);
    const { chart } = view;
    if (chart.mark !== expected.mark) return 'mark';
    if (
      !isDeepStrictEqual(
        chart.labels,
        rows.map((row) => row[expected.label]),
      )
    )
      return 'labels';
    if (chart.unit !== '人') return 'unit';
    const series = expected.series.map((key) => ({ name: names[key], values: rows.map((row) => row[key]) }));
    if (!isDeepStrictEqual(chart.series, series)) return 'series';
    if (focus?.series !== expected.focus?.series) return 'focus';
    if (reply.plan.focus?.point !== expected.focus?.point || focus?.index !== expected.focus?.index) return 'point';
    return null;
  } catch {
    return 'invalid-plan';
  }
}

export async function evaluateVisual(args: string[]) {
  const { values } = parseArgs({ args, options: { plan: { type: 'boolean' }, live: { type: 'boolean', default: false }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  const endpoint = new URL(VISUAL_PATH, localAgentURL(values.url));
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const repeat = Number(values.repeat);
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./visual.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .digest('hex');
  const plan = { suite: 'visual', version: 1, hash, live: values.live, repeat, cases: tasks.map(({ id, level }) => ({ id, level })), maxRequests: values.live ? tasks.length * repeat : 0 };
  if (values.plan) return plan;

  const levels = (['mark', 'focus', 'point', 'boundary'] as const).map((level) => ({ level, attempted: 0, passed: 0 }));
  const misses: { round: number; id: string; failure: string }[] = [];
  const failures: Record<string, number> = {};
  const times: number[] = [];
  const usage: ModelUsage[] = [];
  let model: string | undefined;
  for (let round = 1; round <= repeat; round++) {
    for (const task of tasks) {
      const start = performance.now();
      let body: unknown;
      if (values.live) {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { origin: endpoint.origin, 'content-type': 'application/json' },
          body: JSON.stringify(bindingRequest({ schema, question: task.question })),
          signal: AbortSignal.timeout(75000),
          redirect: 'error',
        });
        if (!response.ok && response.status !== 422) throw new Error('本机服务不可用。');
        const reply = await response.json();
        if (typeof reply?.model !== 'string' || !/^[a-z0-9.-]+$/i.test(reply.model) || (model && model !== reply.model)) throw new Error('模型缺失或中途变更。');
        model = reply.model;
        const u = reply.usage;
        if (u && [u.input, u.output, u.total].every((n) => Number.isSafeInteger(n) && n >= 0) && u.input + u.output === u.total) usage.push({ input: u.input, output: u.output, total: u.total });
        body = response.ok ? reply : null;
      } else body = mock(task);
      const failure = grade(task, body);
      times.push(Math.round(performance.now() - start));
      const level = levels.find((l) => l.level === task.level)!;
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
    const report = await evaluateVisual(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = 1;
  } catch {
    console.error('评测中断。请检查本机开发服务、模型和参数，用 --plan 确认请求上限。');
    process.exitCode = 2;
  }
}
