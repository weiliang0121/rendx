import { createSeriesDataset } from '@weiliang0121/rendx-runtime';

import { ChartActionError } from './protocol.ts';
import { resolveChart } from './resolve-chart.ts';

import type { SeriesBinding, SeriesDataset } from '@weiliang0121/rendx-runtime';
import type { ChartData, View } from './protocol.ts';

export { createSeriesDataset };
export type { DatasetSchema, SeriesBinding } from '@weiliang0121/rendx-runtime';

export interface BindingPlan extends SeriesBinding {
  readonly mark: ChartData['mark'];
}

// 图形和标题由宿主解释。Runtime 仅处理字段引用，不接受绘图声明或行操作。
export function resolveBinding(dataset: SeriesDataset, input: unknown): { view: View; caption: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ChartActionError('请指定字段与图形。');
  const { mark, ...binding } = input as BindingPlan;
  let series;
  try {
    series = dataset.bind(binding);
  } catch {
    throw new ChartActionError('请核对数据版本、横轴和系列。仅支持选择同一单位的现有指标，保留全部行和原顺序。');
  }
  const title = series.series.map(({ name }) => name).join('与');
  const { view } = resolveChart({ source: 'custom', scope: 'all', mark, title: title.length <= 60 ? title : '指标对比', ...series });
  return { view, caption: '沿用宿主提供的 ' + series.labels.length + ' 行数据和原始顺序。' };
}
