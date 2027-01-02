import { resolveBinding } from './binding.ts';
import { bindingReply, postBinding, readBindingPlan } from './binding-transport.ts';
import { API_PATH, ChartActionError } from './protocol.ts';

import type { BindingPlan, DatasetSchema } from './binding.ts';
import type { ChartFocus } from './chart-focus';
import type { SeriesDataset } from '@weiliang0121/rendx-runtime';

export const VISUAL_PATH = API_PATH + '/visual';
export const POINT_NAMES = { none: '不标数值', first: '首个点', last: '末个点', max: '最高点', min: '最低点' };

export interface VisualPlan extends BindingPlan {
  focus?: { series: string; point: keyof typeof POINT_NAMES };
}

type VisualReply = { plan: VisualPlan } | { question: string };

function readPlan(input: unknown, schema: DatasetSchema): VisualPlan {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ChartActionError('请指定字段和图形。');
  const { focus, ...binding } = input as VisualPlan;
  const plan = readBindingPlan(binding, schema);
  if (!('focus' in input)) return plan;
  const keys = focus && typeof focus === 'object' && !Array.isArray(focus) ? Reflect.ownKeys(focus) : [];
  if (!focus || keys.length !== 2 || !keys.includes('series') || !keys.includes('point') || !plan.series.includes(focus.series) || !Object.keys(POINT_NAMES).includes(focus.point)) {
    throw new ChartActionError('请指定已选指标和一个标注位置。');
  }
  return { ...plan, focus: { series: focus.series, point: focus.point } };
}

export function visualReply(input: unknown, schema: DatasetSchema): VisualReply {
  if (input && typeof input === 'object' && 'plan' in input && !('question' in input)) return { plan: readPlan(input.plan, schema) };
  return bindingReply(input, schema);
}

export async function requestVisual(schema: DatasetSchema, question: string, signal: AbortSignal): Promise<VisualReply> {
  return visualReply(await postBinding(VISUAL_PATH, schema, question, signal), schema);
}

// 模型只指定已选的系列和点位规则。坐标、数值、单位和文字都来自宿主当前快照。
export function resolveVisual(dataset: SeriesDataset, input: unknown): ReturnType<typeof resolveBinding> & { focus?: ChartFocus } {
  const { focus, ...binding } = readPlan(input, dataset.schema);
  const result = resolveBinding(dataset, binding);
  if (!focus) return result;
  const series = binding.series.indexOf(focus.series);
  const { name, values } = result.view.chart.series[series];
  const { point } = focus;
  if (point === 'none') return { ...result, focus: { series }, caption: '突出显示' + name + '。' + result.caption };
  const index = point === 'first' ? 0 : point === 'last' ? values.length - 1 : values.indexOf(point === 'max' ? Math.max(...values) : Math.min(...values));
  const tied = (point === 'max' || point === 'min') && values.lastIndexOf(values[index]) !== index;
  const { labels, unit } = result.view.chart;
  const caption = name + ' · ' + POINT_NAMES[point] + ' · ' + labels[index] + ' · ' + values[index] + ' ' + unit;
  return { ...result, focus: { series, index }, caption: caption.trim() + (tied ? '（并列，标出首个）' : '') + '。' + result.caption };
}
