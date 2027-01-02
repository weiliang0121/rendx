import { createSeriesDataset } from '@weiliang0121/rendx-runtime';

import type { SeriesDataset } from '@weiliang0121/rendx-runtime';
import type { BindingPlan } from './binding';
import type { VisualPlan } from './visual';

interface BindingSample {
  title: string;
  dataset: SeriesDataset;
  initial: BindingPlan;
  prompts: readonly string[];
  focus: NonNullable<VisualPlan['focus']>;
  visualPrompts: readonly string[];
}

// 这里是宿主已经准备好的结果表。维度和指标的口径由宿主决定，行顺序就是展示顺序。
const orders = createSeriesDataset(
  {
    datasetId: 'orders-weekly',
    version: '2025-W12',
    fields: [
      { id: 'week', name: '周次', type: 'time' },
      { id: 'weekStart', name: '周一日期', type: 'time' },
      { id: 'web', name: '线上订单', type: 'number', unit: '单' },
      { id: 'store', name: '门店订单', type: 'number', unit: '单' },
      { id: 'paid', name: '实收金额', type: 'number', unit: '元' },
    ],
  },
  [
    { week: 'W01', weekStart: '2024-12-30', web: 182, store: 96, paid: 35710 },
    { week: 'W02', weekStart: '2025-01-06', web: 224, store: 139, paid: 45820 },
    { week: 'W03', weekStart: '2025-01-13', web: 215, store: 126, paid: 48220 },
    { week: 'W04', weekStart: '2025-01-20', web: 269, store: 171, paid: 54960 },
    { week: 'W05', weekStart: '2025-01-27', web: 188, store: 143, paid: 39740 },
    { week: 'W06', weekStart: '2025-02-03', web: 237, store: 180, paid: 52980 },
    { week: 'W07', weekStart: '2025-02-10', web: 284, store: 162, paid: 59400 },
    { week: 'W08', weekStart: '2025-02-17', web: 342, store: 205, paid: 68670 },
    { week: 'W09', weekStart: '2025-02-24', web: 311, store: 178, paid: 63120 },
    { week: 'W10', weekStart: '2025-03-03', web: 321, store: 227, paid: 65750 },
    { week: 'W11', weekStart: '2025-03-10', web: 396, store: 212, paid: 81360 },
    { week: 'W12', weekStart: '2025-03-17', web: 428, store: 255, paid: 88250 },
  ],
);
const delivery = createSeriesDataset(
  {
    datasetId: 'delivery-regions',
    version: '2025-Q1',
    fields: [
      { id: 'region', name: '地区', type: 'category' },
      { id: 'shipped', name: '发货量', type: 'number', unit: '件' },
      { id: 'signed', name: '签收量', type: 'number', unit: '件' },
      { id: 'hours', name: '平均配送时长', type: 'number', unit: '小时' },
    ],
  },
  [
    { region: '华东', shipped: 3720, signed: 3421, hours: 21.8 },
    { region: '华南', shipped: 2960, signed: 2410, hours: 25.4 },
    { region: '华北', shipped: 3140, signed: 2816, hours: 23.6 },
    { region: '华中', shipped: 1850, signed: 1668, hours: 28.7 },
    { region: '西南', shipped: 2460, signed: 2098, hours: 32.1 },
    { region: '西北', shipped: 1290, signed: 1093, hours: 37.8 },
  ],
);

export const BINDING_SAMPLES: readonly BindingSample[] = [
  {
    title: '每周订单',
    dataset: orders,
    focus: { series: 'store', point: 'last' },
    visualPrompts: ['按周次对比线上和门店趋势，标出门店末个点', '用面积图展示每周实收金额，标出最低点', '按周次并排比较线上和门店，突出线上'],
    initial: { datasetId: orders.schema.datasetId, version: orders.schema.version, label: 'week', series: ['web', 'store'], mark: 'line' },
    prompts: ['按周次用折线对比线上和门店订单', '按周一日期画实收金额面积图', '按周次画门店订单柱状图'],
  },
  {
    title: '地区履约',
    dataset: delivery,
    focus: { series: 'signed', point: 'max' },
    visualPrompts: ['比较发货量和签收量，突出签收量', '标出各地区平均配送时长的最高点', '各地区发货量和签收量并排展示，不突出任何指标'],
    initial: { datasetId: delivery.schema.datasetId, version: delivery.schema.version, label: 'region', series: ['shipped', 'signed'], mark: 'bar' },
    prompts: ['并排比较各地区发货量与签收量', '用柱状图对比平均配送时长', '用柱状图展示各地区签收量'],
  },
];
