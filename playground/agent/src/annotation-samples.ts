import { createSeriesDataset } from './binding.ts';
import { COLD_STORAGE, COLD_STORAGE_PLAN } from './cold-storage.ts';
import { resolvePresentation } from './presentation.ts';
import { READING_TASKS, taskPresentation } from './reading-tasks.ts';

import type { Presentation } from './presentation.ts';

export { localWindow } from './local-window.ts';

export type AnnotationSample = {
  id: string;
  title: string;
  question: string;
  result: Extract<Presentation, { format: 'chart' }>;
};

function createSample(id: string, question: string, result: Presentation, title?: string): AnnotationSample {
  if (result.format !== 'chart' || !result.focus) throw new Error('标注示例需要带重点的单图。');
  return { id, title: title ?? result.chart.title, question, result };
}

interface Simulation {
  id: string;
  title: string;
  question: string;
  axis: [type: 'time' | 'category', name: string, labels: string[]];
  columns: [name: string, values: number[]][];
  unit: string;
  reading: 'turn' | 'gap';
}

// 固定模拟数据只描述原表。转折、两列差距和标注位置与正式题走同一套计算。
function createSimulation({ id, title, question, axis, columns, unit, reading }: Simulation) {
  const [type, name, labels] = axis;
  const datasetId = 'annotation-' + id;
  const version = '1';
  const series = columns.map((_, i) => 'v' + i);
  const dataset = createSeriesDataset(
    {
      datasetId,
      version,
      fields: [{ id: 'label', type, name }, ...columns.map(([name], i) => ({ id: series[i], type: 'number' as const, name, unit }))],
    },
    labels.map((label, i) => ({ label, ...Object.fromEntries(columns.map(([, values], j) => [series[j], values[i]])) })),
  );
  const mark = type === 'time' ? 'line' : 'bar';
  const result = resolvePresentation(dataset, { datasetId, version, label: 'label', series, mark, format: 'chart', reading });
  return createSample(id, question, result, title);
}

export const ANNOTATION_SAMPLES: AnnotationSample[] = [
  createSample('dense', '冷库温度在哪个时刻的转折最明显？', resolvePresentation(COLD_STORAGE, { ...COLD_STORAGE_PLAN, format: 'chart' }), '冷库温度'),
  createSimulation({
    id: 'crossing',
    title: '两馆客流',
    question: '哪天两馆的入馆人数相差最多？',
    axis: ['time', '日期', Array.from({ length: 21 }, (_, i) => i + 1 + ' 日')],
    columns: [
      ['东馆', [242, 265, 253, 279, 306, 389, 377, 271, 246, 277, 302, 268, 357, 394, 269, 283, 256, 294, 317, 401, 376]],
      ['西馆', [258, 253, 272, 261, 311, 376, 392, 254, 261, 268, 283, 311, 339, 406, 263, 268, 279, 278, 329, 388, 397]],
    ],
    unit: '人',
    reading: 'gap',
  }),
  createSimulation({
    id: 'signed',
    title: '门店净增会员',
    question: '哪家店本月和上月的净增会员数相差最多？',
    axis: ['category', '门店', ['湖滨', '西山', '南桥', '新城', '东港', '青松', '花园', '江湾', '北街', '中山', '柳岸', '长堤', '海棠', '文昌', '云谷', '林荫']],
    columns: [
      ['本月', [12, -8, 7, 11, -6, 8, -11, 17, -7, 13, -4, 8, 5, -9, 16, -8]],
      ['上月', [-4, 9, 11, -8, -12, 14, 9, -14, 12, 4, -7, -9, 10, 6, -5, 3]],
    ],
    unit: '人',
    reading: 'gap',
  }),
  ...READING_TASKS.map((task) => createSample(task.id, task.question, taskPresentation(task, 'annotated'))),
];
