import { resolveBinding } from './binding.ts';
import { bindingReply, postBinding, readBindingPlan } from './binding-transport.ts';
import { describeInsight, READINGS } from './insight-reading.ts';
import { difference } from './insight-timeline.ts';
import { API_PATH, ChartActionError } from './protocol.ts';

import type { BindingPlan, DatasetSchema } from './binding.ts';
import type { SeriesDataset } from '@weiliang0121/rendx-runtime';

export const INSIGHT_PATH = API_PATH + '/insight';

export { describeInsight, READINGS };

export interface InsightPlan extends BindingPlan {
  reading: keyof typeof READINGS;
}

type Reply = { plan: InsightPlan } | { question: string };

function readPlan(input: unknown, schema: DatasetSchema): InsightPlan {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ChartActionError('请指定要解读的字段。');
  const { reading, ...binding } = input as InsightPlan;
  const plan = readBindingPlan(binding, schema);
  const axis = schema.fields.find((field) => field.id === plan.label);
  const columns = plan.series.map((id) => schema.fields.find((field) => field.id === id));
  if (!axis || axis.type === 'number' || columns.some((field) => field?.type !== 'number') || new Set(plan.series).size !== columns.length || !Object.keys(READINGS).includes(reading)) throw new ChartActionError('请核对横轴、指标和解读方式。');
  if (columns.length > 2 || (reading !== 'auto' && columns.length !== (reading === 'gap' ? 2 : 1)) || (columns.length === 2 && (columns[0]?.unit ?? '') !== (columns[1]?.unit ?? ''))) throw new ChartActionError('比较差距需要两个同单位指标，其他方式请选择一个指标。');
  if (axis.type !== 'time' && !['auto', 'range', 'gap'].includes(reading)) throw new ChartActionError('对比先后变化需要时间横轴。');
  return { ...plan, reading };
}

export function insightReply(input: unknown, schema: DatasetSchema): Reply {
  if (input && typeof input === 'object' && 'plan' in input && !('question' in input)) return { plan: readPlan(input.plan, schema) };
  const reply = bindingReply(input, schema);
  if ('question' in reply) return reply;
  throw new ChartActionError('缺少解读方式。');
}

export async function requestInsight(schema: DatasetSchema, question: string, signal: AbortSignal): Promise<Reply> {
  return insightReply(await postBinding(INSIGHT_PATH, schema, question, signal), schema);
}

export function resolveInsight(dataset: SeriesDataset, input: unknown) {
  const { reading, ...binding } = readPlan(input, dataset.schema);
  const { view } = resolveBinding(dataset, binding);
  const time = dataset.schema.fields.find((field) => field.id === binding.label)?.type === 'time';
  const requested = reading !== 'auto' ? reading : binding.series.length === 2 ? 'gap' : time ? 'swing' : 'range';
  return describeInsight(view, time, requested);
}

// 目标仅来自页面单独设置的下限。它没有原表行号，不能作为虚构的基准点传给图表。
export function withGoal(figure: ReturnType<typeof resolveInsight>, goal: number) {
  if (!figure.steps.length || !Number.isFinite(goal) || Math.abs(goal) > 1e15) throw new ChartActionError('请为一个时间指标设置绝对值不超过 10¹⁵ 的目标。');
  const { view, steps } = figure;
  const { labels, series, unit } = view.chart;
  const { name, values } = series[0];
  const index = labels.length - 1;
  const value = values[index];
  const delta = difference(value, goal);
  const first = values.findIndex((v) => v >= goal);
  const count = values.filter((v) => v >= goal).length;
  const format = (n: number) => n + (unit ? ' ' + unit : '');
  const headline = labels[index] + '，' + name + (delta === 0 ? '刚好达到目标' : (delta > 0 ? '高出目标 ' : '距目标还差 ') + format(Math.abs(delta)));
  const detail = '以 ' + format(goal) + ' 为目标，' + (first < 0 ? '共 ' + labels.length + ' 期，均未达到。' : labels.length + ' 期中有 ' + count + ' 期达到或超过目标，首次出现在 ' + labels[first] + '。');
  const focus = { series: 0, index, goal, reference: undefined, span: undefined };
  return { view, focus, steps, insight: { kind: 'goal' as const, headline, detail, delta, base: goal, value, baseLabel: '目标', valueLabel: labels[index] } };
}

export type InsightFigure = ReturnType<typeof resolveInsight> | ReturnType<typeof withGoal>;
