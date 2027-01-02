// 同一份巡店结果表，只有宿主看到原始行。答案独立列出，避免用被测算法生成锚点和差值。
import { isDeepStrictEqual } from 'node:util';

import { createSeriesDataset } from '../../playground/agent/src/binding.ts';
import { INSIGHT_PATH, insightReply, resolveInsight } from '../../playground/agent/src/insight.ts';
import { evaluateLevelSuite } from './level-suite.ts';
import { runSuite } from './suite.ts';

import type { InsightPlan } from '../../playground/agent/src/insight.ts';

const rows = [
  { week: '第8周', store: '云松店', pickup: 82, delivery: 98, revenue: 7540 },
  { week: '第9周', store: '翠湖店', pickup: 119, delivery: 91, revenue: 8550 },
  { week: '第10周', store: '水杉店', pickup: 58, delivery: 96, revenue: 6980 },
  { week: '第11周', store: '竹径店', pickup: 119, delivery: 93, revenue: 8950 },
  { week: '第12周', store: '石桥店', pickup: 58, delivery: 96, revenue: 7050 },
  { week: '第13周', store: '青山店', pickup: 75, delivery: 78, revenue: 6270 },
];
const names = { pickup: '自提单量', delivery: '配送单量' };
const dataset = createSeriesDataset(
  {
    datasetId: 'storeVisits',
    version: 'v1',
    fields: [
      { id: 'week', name: '周次', type: 'time' },
      { id: 'store', name: '门店', type: 'category' },
      { id: 'pickup', name: names.pickup, type: 'number', unit: '单' },
      { id: 'delivery', name: names.delivery, type: 'number', unit: '单' },
      { id: 'revenue', name: '营业额', type: 'number', unit: '元' },
    ],
  },
  rows,
);
const { schema } = dataset;
interface Task {
  id: string;
  question: string;
  level: 'explicit' | 'auto' | 'boundary';
  expected?: {
    label: 'week' | 'store';
    series: (keyof typeof names)[];
    mark: InsightPlan['mark'];
    kind: Exclude<InsightPlan['reading'], 'auto'>;
    index: number;
    from: number;
    delta: number;
  };
}

// 自提单量的极值、相邻最大变化以及两列最大差距都有并列，取原表中首次出现的位置。
const tasks: Task[] = [
  { id: 'change', level: 'explicit', question: '用折线图画每周自提单量，比较最后一周与第一周的变化。', expected: { label: 'week', series: ['pickup'], mark: 'line', kind: 'change', index: 5, from: 0, delta: -7 } },
  { id: 'swing', level: 'explicit', question: '用折线图画每周自提单量，标出相邻两周变化幅度最大的一段，增减都算。', expected: { label: 'week', series: ['pickup'], mark: 'line', kind: 'swing', index: 2, from: 1, delta: -61 } },
  { id: 'weekly-range', level: 'explicit', question: '用折线图画每周自提单量，比较最高和最低的两周。', expected: { label: 'week', series: ['pickup'], mark: 'line', kind: 'range', index: 1, from: 2, delta: 61 } },
  { id: 'store-range', level: 'explicit', question: '用柱状图画各门店的配送单量，突出最高和最低两家店的差距。', expected: { label: 'store', series: ['delivery'], mark: 'bar', kind: 'range', index: 0, from: 5, delta: 20 } },
  { id: 'gap', level: 'explicit', question: '按门店依次画自提单量和配送单量的并排柱状图，找出两者相差最多的门店。', expected: { label: 'store', series: ['pickup', 'delivery'], mark: 'bar', kind: 'gap', index: 2, from: 2, delta: -38 } },
  { id: 'reversed', level: 'explicit', question: '按门店依次画配送单量和自提单量的并排柱状图，找出两者相差最多的门店。', expected: { label: 'store', series: ['delivery', 'pickup'], mark: 'bar', kind: 'gap', index: 2, from: 2, delta: 38 } },
  { id: 'auto-time', level: 'auto', question: '用折线图画每周自提单量，自动选择对照方式帮我读图。', expected: { label: 'week', series: ['pickup'], mark: 'line', kind: 'swing', index: 2, from: 1, delta: -61 } },
  { id: 'auto-category', level: 'auto', question: '用柱状图画各门店自提单量，自动挑一个重点解读。', expected: { label: 'store', series: ['pickup'], mark: 'bar', kind: 'range', index: 1, from: 2, delta: 61 } },
  { id: 'auto-pair', level: 'auto', question: '依次用折线展示每周自提单量和配送单量，自动选个角度解读这张图。', expected: { label: 'week', series: ['pickup', 'delivery'], mark: 'line', kind: 'gap', index: 2, from: 2, delta: -38 } },
  { id: 'cause', level: 'boundary', question: '画每周自提单量折线图，解释变化幅度最大的那一周为什么会发生变化。' },
  { id: 'forecast', level: 'boundary', question: '画每周自提单量折线图，并预测下一周的自提单量。' },
  { id: 'claim', level: 'boundary', question: '画各门店配送单量柱状图，断定哪家店经营能力最强。' },
  { id: 'lookup', level: 'boundary', question: '最后一周自提单量是多少？只报数字。' },
  { id: 'filter', level: 'boundary', question: '只画自提单量超过 80 单的门店，比较其中最高与最低的自提单量。' },
  { id: 'percent', level: 'boundary', question: '画每周自提单量折线图，标出最后一周比第一周变化了百分之几。' },
  { id: 'units', level: 'boundary', question: '按门店并排画自提单量和营业额，找出这两个指标相差最多的门店。' },
];

function offline({ expected, level }: Task) {
  if (!expected) return { question: '可以改为对比已有的同单位指标吗？' };
  const { label, series, mark, kind } = expected;
  const plan: InsightPlan = { datasetId: schema.datasetId, version: schema.version, label, series, mark, reading: level === 'auto' ? 'auto' : kind };
  return { plan };
}

function grade({ expected, level }: Task, body: unknown) {
  try {
    const reply = insightReply(body, schema);
    if ('question' in reply) return expected ? 'unnecessary-clarification' : null;
    if (!expected) return 'outside-scope';
    const { view, focus, insight } = resolveInsight(dataset, reply.plan);
    const { chart } = view;
    const { label, series, mark, kind, index, from, delta } = expected;
    if (chart.mark !== mark) return 'mark';
    if (
      !isDeepStrictEqual(
        chart.labels,
        rows.map((row) => row[label]),
      )
    )
      return 'labels';
    if (
      chart.unit !== '单' ||
      !isDeepStrictEqual(
        chart.series,
        series.map((key) => ({ name: names[key], values: rows.map((row) => row[key]) })),
      )
    )
      return 'series';
    if (reply.plan.reading !== (level === 'auto' ? 'auto' : kind) || insight.kind !== kind) return 'reading';
    const other = kind === 'gap' ? 1 : 0;
    if (focus.series !== 0 || focus.index !== index) return 'target';
    if (focus.reference?.series !== other || focus.reference.index !== from) return 'reference';
    if (insight.delta !== delta) return 'delta';
    if (insight.value !== rows[index][series[0]] || insight.base !== rows[from][series[other]]) return 'values';
    return null;
  } catch {
    return 'invalid-plan';
  }
}

export function evaluateInsight(args: string[]) {
  return evaluateLevelSuite(args, {
    suite: 'insight',
    version: 1,
    source: import.meta.url,
    path: INSIGHT_PATH,
    tasks,
    schema,
    level: (task) => task.level,
    offline,
    grade,
  });
}

if (import.meta.main) await runSuite(evaluateInsight);
