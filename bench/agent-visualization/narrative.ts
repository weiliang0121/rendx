// 每周一站的巡展。原始列只留在宿主，转折和连续段的答案预先逐项核定。
import { isDeepStrictEqual } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { INSIGHT_PATH, insightReply, resolveInsight } from '../../playground/agent/src/insight.ts';
import { evaluateLevelSuite } from './level-suite.ts';
import { runSuite } from './suite.ts';

import type { InsightPlan } from '../../playground/agent/src/insight.ts';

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

export function evaluateNarrative(args: string[]) {
  return evaluateLevelSuite(args, {
    suite: 'narrative',
    version: 1,
    source: import.meta.url,
    path: INSIGHT_PATH,
    tasks,
    schema,
    level: ({ expected }) => expected?.reading ?? 'boundary',
    offline,
    grade,
  });
}

if (import.meta.main) await runSuite(evaluateNarrative);
