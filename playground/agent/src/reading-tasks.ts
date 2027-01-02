import { createSeriesDataset } from './binding.ts';
import { resolvePresentation } from './presentation.ts';

import type { SeriesDataset } from '@weiliang0121/rendx-runtime';
import type { Presentation } from './presentation.ts';
import type { PresentationPlan } from './presentation-transport.ts';

export interface ReadingTask {
  id: string;
  family: 'value' | 'trend' | 'difference';
  question: string;
  options: readonly string[];
  /** 正确选项在原题中的位置，从 0 开始。 */
  correct: number;
  explanation: string;
  dataset: SeriesDataset;
  plan: PresentationPlan;
  countUnit: string;
}

interface TaskInput extends Omit<ReadingTask, 'dataset' | 'plan'> {
  axis: [type: 'time' | 'category', name: string, labels: string[]];
  columns: [name: string, values: number[]][];
  unit: string;
  reading: PresentationPlan['reading'];
}

// 每题的标准答案在出题时独立写定。三种呈现共用同一份快照，不调用模型。
function createTask({ axis, columns, unit, reading, ...item }: TaskInput): ReadingTask {
  const [type, name, labels] = axis;
  const datasetId = 'reading-' + item.id;
  const version = '1';
  const series = columns.map((_, i) => 'v' + i);
  const dataset = createSeriesDataset(
    {
      datasetId,
      version,
      fields: [{ id: 'label', type, name }, ...columns.map(([title], i) => ({ id: series[i], type: 'number' as const, name: title, unit }))],
    },
    labels.map((label, row) => ({ label, ...Object.fromEntries(columns.map(([, values], i) => [series[i], values[row]])) })),
  );
  const format = { value: 'number', trend: 'chart', difference: 'pair' } as const;
  const mark = item.family === 'value' ? 'none' : type === 'time' ? 'line' : 'bar';
  return { ...item, dataset, plan: { datasetId, version, label: 'label', series, mark, format: format[item.family], reading } };
}

const WEEK = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const MONTHS = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月', '7 月'];

export const PRACTICE_TASK = createTask({
  id: 'practice',
  family: 'value',
  question: '图书馆周日借出了多少本书？',
  axis: ['time', '星期', WEEK],
  columns: [['借书量', [35, 42, 37, 48, 33, 56, 51]]],
  unit: '本',
  countUnit: '天',
  reading: 'latest',
  options: ['42 本', '48 本', '51 本', '56 本'],
  correct: 2,
  explanation: '找到横轴最右侧的周日，这一天的借书量为 51 本。',
});

export const READING_TASKS: readonly ReadingTask[] = [
  createTask({
    id: 'museum',
    family: 'value',
    question: '博物馆这周最后一天的入馆人数是多少？',
    axis: ['time', '星期', WEEK],
    columns: [['入馆人数', [242, 315, 278, 324, 267, 305, 288]]],
    unit: '人',
    countUnit: '天',
    reading: 'latest',
    options: ['278 人', '288 人', '305 人', '315 人'],
    correct: 1,
    explanation: '这周最后一天是周日，入馆人数为 288 人。周六的 305 人是前一天的读数。',
  }),
  createTask({
    id: 'temperature',
    family: 'trend',
    question: '温室气温在哪个时刻由升转降？',
    axis: ['time', '时刻', ['8 时', '10 时', '12 时', '14 时', '16 时', '18 时', '20 时']],
    columns: [['温室气温', [11, 14, 17, 23, 19, 16, 13]]],
    unit: '℃',
    countUnit: '次',
    reading: 'turn',
    options: ['10 时', '12 时', '14 时', '16 时'],
    correct: 2,
    explanation: '12 时为 17 ℃，14 时升到 23 ℃，16 时降至 19 ℃。转折点在 14 时。',
  }),
  createTask({
    id: 'inventory',
    family: 'difference',
    question: '与前一天相比，哪天库存变化幅度最大？是增还是减？',
    axis: ['time', '星期', WEEK],
    columns: [['库存', [128, 147, 115, 124, 162, 118, 148]]],
    unit: '件',
    countUnit: '天',
    reading: 'swing',
    options: ['周三减少', '周五增加', '周日增加', '周六减少'],
    correct: 3,
    explanation: '周五库存 162 件，周六 118 件，减少 44 件。其余几天的增减幅度都不超过 38 件。',
  }),
  createTask({
    id: 'workshop',
    family: 'value',
    question: '报名人数最多的工坊有多少人报名？',
    axis: ['category', '工坊', ['陶艺', '木工', '插画', '编织', '摄影', '花艺']],
    columns: [['报名人数', [26, 38, 44, 35, 41, 32]]],
    unit: '人',
    countUnit: '个工坊',
    reading: 'max',
    options: ['44 人', '41 人', '47 人', '38 人'],
    correct: 0,
    explanation: '插画工坊报名人数最多，为 44 人。人数第二多的是摄影工坊，有 41 人。',
  }),
  createTask({
    id: 'recycling',
    family: 'trend',
    question: '回收量连续上升或连续下降最久的是哪段时间？',
    axis: ['time', '月份', MONTHS],
    columns: [['回收量', [52, 63, 54, 42, 39, 51, 47]]],
    unit: '吨',
    countUnit: '个月',
    reading: 'streak',
    options: ['1 月到 4 月', '2 月到 5 月', '3 月到 6 月', '4 月到 7 月'],
    correct: 1,
    explanation: '2 月到 5 月的回收量依次为 63、54、42、39 吨，连续下降三次。其他时段都没有这么长的连续升降。',
  }),
  createTask({
    id: 'bikes',
    family: 'difference',
    question: '哪个站点的借车与还车次数相差最多？哪一项更多？',
    axis: ['category', '站点', ['东门', '车站', '码头', '公园', '书店', '剧院']],
    columns: [
      ['借车', [42, 33, 56, 27, 39, 52]],
      ['还车', [45, 24, 41, 49, 30, 52]],
    ],
    unit: '次',
    countUnit: '个站点',
    reading: 'gap',
    options: ['公园还车多', '码头借车多', '公园借车多', '车站借车多'],
    correct: 0,
    explanation: '公园站借车 27 次，还车 49 次，还车多 22 次。其次是码头站，借车多 15 次。',
  }),
  createTask({
    id: 'queue',
    family: 'value',
    question: '六个展馆中，最短的平均排队时间是多少？',
    axis: ['category', '展馆', ['海洋馆', '昆虫馆', '植物馆', '天文馆', '地质馆', '飞鸟馆']],
    columns: [['平均排队时间', [18, 14, 11, 23, 16, 13]]],
    unit: '分钟',
    countUnit: '个展馆',
    reading: 'min',
    options: ['13 分钟', '9 分钟', '11 分钟', '14 分钟'],
    correct: 2,
    explanation: '植物馆平均排队 11 分钟，比排队时间第二短的飞鸟馆少 2 分钟。',
  }),
  createTask({
    id: 'energy',
    family: 'trend',
    question: '7 月比 1 月用电更多还是更少？这段时间有几次比上月减少？',
    axis: ['time', '月份', MONTHS],
    columns: [['用电量', [85, 79, 96, 91, 104, 109, 107]]],
    unit: '度',
    countUnit: '个月',
    reading: 'change',
    options: ['更少，2 次', '更多，2 次', '更少，3 次', '更多，3 次'],
    correct: 3,
    explanation: '用电量从 1 月的 85 度增至 7 月的 107 度。2 月、4 月和 7 月分别比上月少用了 6 度、5 度和 2 度。',
  }),
  createTask({
    id: 'postcards',
    family: 'difference',
    question: '哪几天明信片销量高于书签销量？',
    axis: ['time', '星期', WEEK],
    columns: [
      ['明信片销量', [16, 23, 21, 17, 31, 32, 26]],
      ['书签销量', [28, 22, 28, 20, 31, 17, 16]],
    ],
    unit: '张',
    countUnit: '天',
    reading: 'higher',
    options: ['周二、周五、周六', '周二、周六、周日', '周三、周六、周日', '周五、周六、周日'],
    correct: 1,
    explanation: '周二、周六和周日分别多售出 1 张、15 张和 10 张明信片。周五两种商品都售出 31 张。',
  }),
];

export function taskPresentation(task: ReadingTask, mode: 'plain' | 'annotated' | 'adaptive'): Presentation {
  const { dataset, plan, countUnit } = task;
  if (mode === 'adaptive') return resolvePresentation(dataset, plan, countUnit);
  const mark = dataset.schema.fields.find((field) => field.id === plan.label)?.type === 'time' ? 'line' : 'bar';
  return resolvePresentation(dataset, { ...plan, format: 'chart', mark, reading: mode === 'plain' ? 'plain' : plan.reading }, countUnit);
}
