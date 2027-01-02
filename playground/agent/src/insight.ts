import { resolveBinding } from './binding.ts';
import { bindingReply, postBinding, readBindingPlan } from './binding-transport.ts';
import { compareColumns } from './comparison-data.ts';
import { difference, timeline, widest } from './insight-timeline.ts';
import { API_PATH, ChartActionError } from './protocol.ts';

import type { BindingPlan, DatasetSchema } from './binding.ts';
import type { ChartData, View } from './protocol.ts';
import type { SeriesDataset } from '@weiliang0121/rendx-runtime';

export const INSIGHT_PATH = API_PATH + '/insight';
export const READINGS = { auto: '自动选择', swing: '相邻变化', change: '首尾变化', range: '高低对比', gap: '系列差距', turn: '局部转折', streak: '连续走势' };

export interface InsightPlan extends BindingPlan {
  reading: keyof typeof READINGS;
}

type Kind = Exclude<InsightPlan['reading'], 'auto'>;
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

function locate({ labels, series }: ChartData, kind: 'gap' | 'change' | 'range') {
  const a = series[0].values;
  const last = a.length - 1;
  if (kind === 'gap') {
    const { index, tied } = widest(labels, a, series[1].values);
    return { index, from: index, tied };
  }
  if (!last) throw new ChartActionError('只有一行数据，无法比较两个位置。');
  if (kind === 'change') return { index: last, from: 0, tied: false };
  const max = Math.max(...a);
  const min = Math.min(...a);
  const repeated = a.filter((v) => v === min).length > 1 || a.filter((v) => v === max).length > 1;
  return { index: max === min ? last : a.indexOf(max), from: a.indexOf(min), tied: repeated };
}

export function resolveInsight(dataset: SeriesDataset, input: unknown) {
  const { reading, ...binding } = readPlan(input, dataset.schema);
  const { view } = resolveBinding(dataset, binding);
  const time = dataset.schema.fields.find((field) => field.id === binding.label)?.type === 'time';
  const requested: Kind = reading !== 'auto' ? reading : binding.series.length === 2 ? 'gap' : time ? 'swing' : 'range';
  return describeInsight(view, time, requested);
}

// 已校验的表格和图表绑定共用读数与标注。自由绘图的 JSON 输入仍走 resolveBinding 的原有约束。
export function describeInsight(view: View, time: boolean, requested: Kind) {
  const { labels, series, unit } = view.chart;
  const line = time && series.length === 1 && labels.length > 1 ? timeline(view.chart) : undefined;
  const temporal = requested === 'turn' || requested === 'streak' || requested === 'swing';
  const match = temporal ? line?.[requested] : locate(view.chart, requested);
  const kind = match ? requested : 'change';
  const { index, from, tied } = match ?? locate(view.chart, 'change');
  const other = kind === 'gap' ? 1 : 0;
  const a = series[0];
  const b = series[other];
  const value = a.values[index];
  const base = b.values[from];
  const delta = difference(value, base);
  const format = (n: number) => n + (unit ? ' ' + unit : '');
  const amount = format(Math.abs(delta));
  const end = labels[index];
  const start = labels[from];
  const allEqual = a.values.every((v) => v === value);
  let headline: string;
  let detail: string;
  if (kind === 'gap') {
    headline = delta === 0 ? a.name + '与' + b.name + '在每一项都相同' : end + '，' + a.name + '比' + b.name + (delta > 0 ? '多 ' : '少 ') + amount;
    if (delta === 0) detail = '逐项比较后，图中标出第一项。';
    else if (labels.length === 1) detail = '只比较当前这一项的两个数值。';
    else detail = '逐项比较，' + end + ' 的差距最大。' + a.name + '为 ' + format(value) + '，' + b.name + '为 ' + format(base) + '。';
  } else if (kind === 'turn') {
    const next = a.values[index + 1];
    const second = difference(next, value);
    headline = end + '，' + a.name + (delta > 0 ? '由升转降' : '由降转升');
    detail = start + ' 到 ' + end + (delta > 0 ? ' 增加 ' : ' 减少 ') + amount + '，到 ' + labels[index + 1] + (second > 0 ? ' 又增加 ' : ' 又减少 ') + format(Math.abs(second)) + '。';
  } else if (kind === 'streak') {
    headline = start + ' 到 ' + end + '，' + a.name + '连续' + (delta > 0 ? '上升' : '下降') + ' ' + (index - from) + ' 次';
    detail = '从 ' + format(base) + (delta > 0 ? ' 增至 ' : ' 降至 ') + format(value) + (delta > 0 ? '，共增加 ' : '，共减少 ') + amount + '。';
    const otherStart = line?.streak?.other;
    if (otherStart === undefined) detail += '这是连续同向变化次数最多的一段。';
    else {
      const otherEnd = otherStart + index - from;
      detail += labels[otherStart] + ' 到 ' + labels[otherEnd] + ' 连续' + (a.values[otherStart] < a.values[otherEnd] ? '上升' : '下降') + ' ' + (index - from) + ' 次，并列最长。';
    }
  } else if (kind === 'range') {
    headline = allEqual ? a.name + '在各项中都相同' : end + '与' + start + '的' + a.name + '相差 ' + amount;
    detail = allEqual ? '图中标出首尾两项，均为 ' + format(base) + '。' : end + '最高，为 ' + format(value) + '。' + start + '最低，为 ' + format(base) + '。';
  } else {
    headline = allEqual ? a.name + '在这段时间没有变化' : start + ' 到 ' + end + '，' + a.name + (delta === 0 ? '首尾持平' : (delta > 0 ? '增加 ' : '减少 ') + amount);
    if (allEqual) detail = '全部 ' + labels.length + ' 个数值均为 ' + format(base) + '。';
    else if (kind === 'swing') {
      detail = labels.length === 2 ? '从 ' + format(base) + (delta > 0 ? ' 增至 ' : ' 降至 ') + format(value) + '。' : '这是 ' + (labels.length - 1) + ' 次相邻变化中幅度最大的一次。';
      const next = a.values[index + 1];
      if (next !== undefined && !tied) {
        const verb = next === value ? '仍为' : next > value ? (delta < 0 ? '回升至' : '继续升至') : delta > 0 ? '回落至' : '继续降至';
        detail += labels[index + 1] + ' ' + verb + ' ' + format(next) + '。';
      }
    } else {
      const { up, down, equal } = compareColumns(view.chart, 'change');
      detail = delta === 0 ? '中间存在波动，首尾数值相同。' : '从 ' + format(base) + (delta > 0 ? ' 增至 ' : ' 降至 ') + format(value) + '。';
      if (labels.length > 2) detail += '期间有 ' + up.length + ' 次上升、' + down.length + ' 次回落' + (equal.length ? '、' + equal.length + ' 次持平' : '') + '。';
    }
  }
  if (kind !== 'streak' && tied && !(kind === 'gap' ? delta === 0 : allEqual)) detail += kind === 'range' ? '极值有并列，标出首次出现的位置。' : '多处并列，标出首次出现的位置。';
  // 不能把平段算成拐点，也不能用一次增减冒充连续走势。
  if (kind !== requested) detail = (requested === 'turn' ? '未找到严格高于或低于前后两项的转折点。' : '没有连续两次同向变化。') + '改看首尾。' + detail;
  const span = kind === 'turn' || kind === 'streak' ? { from, to: kind === 'turn' ? index + 1 : index } : undefined;
  const focus = { series: 0, index, reference: { series: other, index: from }, ...(span && { span }) };
  return { view, focus, steps: line?.steps ?? [], insight: { kind, headline, detail, delta, base, value, baseLabel: kind === 'gap' ? b.name : start, valueLabel: kind === 'gap' ? a.name : end } };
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
