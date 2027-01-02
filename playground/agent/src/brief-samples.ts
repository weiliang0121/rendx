import { createSeriesDataset } from './binding';
import { BINDING_SAMPLES } from './binding-samples';

import type { SeriesDataset } from '@weiliang0121/rendx-runtime';
import type { BriefPlan } from './brief-transport';

interface BriefSample {
  title: string;
  countUnit: string;
  dataset: SeriesDataset;
  initial: BriefPlan;
  questions: string[];
}

// 模拟收支中两条线有交叉和重合，便于核对差值方向与零值。
const cashflow = createSeriesDataset(
  {
    datasetId: 'cashflow',
    version: '2025-08',
    fields: [
      { id: 'month', name: '月份', type: 'time' },
      { id: 'income', name: '收入', type: 'number', unit: '万元' },
      { id: 'cost', name: '支出', type: 'number', unit: '万元' },
    ],
  },
  [
    [72, 88],
    [81, 79],
    [93, 93],
    [88, 96],
    [96, 84],
    [106, 90],
    [104, 78],
    [126, 108],
  ].map(([income, cost], i) => ({ month: i + 1 + ' 月', income, cost })),
);

const [orders, delivery] = BINDING_SAMPLES;
export const BRIEF_SAMPLES: BriefSample[] = [
  { title: orders.title, countUnit: '周', dataset: orders.dataset, initial: { ...orders.initial, series: ['web'], reading: 'change' }, questions: ['线上订单整体怎么变？也看看每周的增减。', '线上订单和门店订单的差距在哪周最大？', '按周一日期画实收金额的面积图，找出最明显的转折。'] },
  { title: '月度收支', countUnit: '个月', dataset: cashflow, initial: { datasetId: cashflow.schema.datasetId, version: cashflow.schema.version, label: 'month', series: ['income', 'cost'], mark: 'line', reading: 'gap' }, questions: ['比较每月收入与支出，看看各月差额。', '画并排柱状图，按支出、收入的顺序对比每个月。', '哪段时间收入连续同向变化最久？'] },
  { title: delivery.title, countUnit: '个地区', dataset: delivery.dataset, initial: { ...delivery.initial, reading: 'gap' }, questions: ['各地区的发货量和签收量差多少？', '按地区并排画签收量和发货量，比较两者差额。'] },
];
