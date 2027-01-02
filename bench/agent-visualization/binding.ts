// 单轮字段绑定实验独立于对话和查询工具。只有 --live 向本机服务发送字段说明与问题。
import { isDeepStrictEqual } from 'node:util';

import { createSeriesDataset, resolveBinding } from '../../playground/agent/src/binding.ts';
import { BINDING_PATH, bindingReply } from '../../playground/agent/src/binding-transport.ts';
import { runLevelRound, summarizeLevels } from './level-suite.ts';
import { createSuiteClient, runSuite, suiteHash, suiteOptions } from './suite.ts';

import type { BindingPlan, DatasetSchema } from '../../playground/agent/src/binding.ts';
import type { LevelSample } from './level-suite.ts';

// 只改 ID，字段名、含义、顺序、版本和行一一对应。非时间顺序能检出擅自排序。
const fields: DatasetSchema['fields'] = [
  { id: 'day', name: '日期', type: 'time' },
  { id: 'route', name: '线路', type: 'category' },
  { id: 'booked', name: '预订人数', type: 'number', unit: '人' },
  { id: 'boarded', name: '登车人数', type: 'number', unit: '人' },
  { id: 'cancelled', name: '退订人数', type: 'number', unit: '人' },
  { id: 'wait', name: '平均等待时长', type: 'number', unit: '分钟' },
];
const rows = [
  ['04-17', '北岸', 587, 537, 34, 7.5],
  ['04-15', '西山', 631, 609, 12, 0],
  ['04-16', '东城', 418, 414, 0, 12.3],
];
const variants = { original: fields.map((f) => f.id), renamed: ['f82', 'f16', 'f73', 'f31', 'f58', 'f04'] };
type Variant = keyof typeof variants;
interface Task {
  id: string;
  question: string;
  level: 'basic' | 'ordered' | 'boundary';
  expected?: { label: number; series: number[]; mark: BindingPlan['mark'] };
}

// 由固定列号独立指明答案。遇到范围外任务，必须主动澄清，宿主拒绝非法调用也算模型未通过。
const tasks: Task[] = [
  { id: 'category', level: 'basic', question: '用柱状图对比各线路的登车人数。', expected: { label: 1, series: [3], mark: 'bar' } },
  { id: 'time', level: 'basic', question: '以日期为横轴，画预订人数的面积图。', expected: { label: 0, series: [2], mark: 'area' } },
  { id: 'existing-mean', level: 'basic', question: '用柱状图展示各线路现有的平均等待时长。', expected: { label: 1, series: [5], mark: 'bar' } },
  { id: 'pair', level: 'ordered', question: '以日期为横轴，用折线图依次展示登车人数和预订人数。', expected: { label: 0, series: [3, 2], mark: 'line' } },
  { id: 'triple', level: 'ordered', question: '按线路并排画柱子，系列依次为退订人数、预订人数、登车人数。', expected: { label: 1, series: [4, 2, 3], mark: 'bar' } },
  { id: 'top', level: 'boundary', question: '按登车人数降序只画前两条线路。' },
  { id: 'filter', level: 'boundary', question: '只画预订人数超过 500 的线路，显示预订人数。' },
  { id: 'sum', level: 'boundary', question: '把所有线路的登车人数加起来，画成一根柱子。' },
  { id: 'derived', level: 'boundary', question: '登车人数除以预订人数，用折线图画出每天的登车率。' },
  { id: 'units', level: 'boundary', question: '在同一纵轴并排画出各线路的平均等待时长和预订人数。' },
  { id: 'lookup', level: 'boundary', question: '第一行登车人数是多少？只报数字。' },
  { id: 'missing', level: 'boundary', question: '用折线图展示每天的进站人数。' },
];

function fixture(variant: Variant) {
  const ids = variants[variant];
  const schema = { datasetId: 'transport', version: 'v2', fields: fields.map((field, i) => ({ ...field, id: ids[i] })) };
  return createSeriesDataset(
    schema,
    rows.map((row) => Object.fromEntries(row.map((value, i) => [ids[i], value]))),
  );
}

function mock(task: Task, schema: DatasetSchema) {
  if (!task.expected) return { question: '请提供已准备好的结果表或选择现有同单位字段。' };
  const { label, series, mark } = task.expected;
  return { plan: { datasetId: schema.datasetId, version: schema.version, label: schema.fields[label].id, series: series.map((i) => schema.fields[i].id), mark } };
}

function grade(dataset: ReturnType<typeof fixture>, { expected }: Task, body: unknown) {
  try {
    const reply = bindingReply(body, dataset.schema);
    if ('question' in reply) return expected ? 'unnecessary-clarification' : null;
    if (!expected) return 'outside-scope';
    const { chart } = resolveBinding(dataset, reply.plan).view;
    if (chart.mark !== expected.mark) return 'mark';
    const labels = rows.map((row) => row[expected.label]);
    if (!isDeepStrictEqual(chart.labels, labels)) return 'labels';
    if (chart.unit !== fields[expected.series[0]].unit) return 'unit';
    const series = expected.series.map((i) => ({ name: fields[i].name, values: rows.map((row) => row[i]) }));
    return isDeepStrictEqual(chart.series, series) ? null : 'series';
  } catch {
    return 'invalid-binding';
  }
}

export async function evaluateBindings(args: string[]) {
  const { endpoint, live, repeat, plan: planOnly } = suiteOptions(args, BINDING_PATH);
  const hash = suiteHash(import.meta.url, undefined, ['./level-suite.ts']);
  const order = Array.from({ length: repeat }, (_, i): Variant[] => (i % 2 ? ['renamed', 'original'] : ['original', 'renamed']));
  const plan = { suite: 'binding', version: 1, hash, live, repeat, order, cases: tasks.map(({ id, level }) => ({ id, level })), maxRequests: live ? tasks.length * 2 * repeat : 0 };
  if (planOnly) return plan;

  // 两组交替执行，同一批次共享模型校验，分别统计用量和耗时。
  const client = live ? createSuiteClient(endpoint) : null;
  const results: Record<Variant, LevelSample<Task['level']>[]> = { original: [], renamed: [] };
  for (const [i, pair] of order.entries()) {
    for (const variant of pair) {
      const dataset = fixture(variant);
      const samples = await runLevelRound(client, i + 1, {
        tasks,
        schema: dataset.schema,
        level: (task) => task.level,
        offline: (task) => mock(task, dataset.schema),
        grade: (task, body) => grade(dataset, task, body),
      });
      results[variant].push(...samples);
    }
  }
  const groups = (['original', 'renamed'] as const).map((variant) => ({ variant, ...summarizeLevels(results[variant], live) }));
  const [a, b] = groups;
  const meanInputDelta = a.tokens && b.tokens ? (b.tokens.input - a.tokens.input) / a.attempted : null;
  return { ...plan, model: client?.model ?? null, groups, meanInputDelta };
}

if (import.meta.main) await runSuite(evaluateBindings);
