import { resolveBinding } from './binding.ts';
import { createCompanion, resolveBrief } from './brief.ts';
import { compareColumns } from './comparison-data.ts';
import { resolveInsight } from './insight.ts';
import { difference, widest } from './insight-timeline.ts';
import { presentationReply } from './presentation-transport.ts';
import { ChartActionError } from './protocol.ts';

import type { Brief } from './brief.ts';
import type { ChartFocus } from './chart-focus.ts';
import type { PresentationPlan } from './presentation-transport.ts';
import type { ChartData } from './protocol.ts';
import type { BoundSeries, SeriesDataset } from '@weiliang0121/rendx-runtime';

interface Amount {
  value: number;
  unit: string;
  signed: boolean;
  /** 计算所依据的原表行号，从 0 开始。 */
  indices: number[];
}

export type Presentation = { headline: string; detail: string } & ({ format: 'number'; amount: Amount } | { format: 'chart'; reading?: PresentationPlan['reading']; chart: ChartData; focus?: ChartFocus } | { format: 'pair'; chart: ChartData; focus: ChartFocus; brief: Brief });

function point({ labels, series, unit }: BoundSeries, reading: 'latest' | 'max' | 'min') {
  const { values, name } = series[0];
  const last = values.length - 1;
  const value = reading === 'latest' ? values[last] : values.reduce((a, b) => (reading === 'max' ? Math.max(a, b) : Math.min(a, b)));
  const indices = reading === 'latest' ? [last] : values.flatMap((v, i) => (v === value ? [i] : []));
  const headline = name + ' · ' + (reading === 'latest' ? '最新值' : reading === 'max' ? '最高值' : '最低值');
  const shown = indices
    .slice(0, 3)
    .map((i) => labels[i])
    .join('、');
  const detail = indices.length === 1 ? shown : shown + (indices.length > 3 ? ' 等' : '') + '（共 ' + indices.length + ' 项并列）';
  return { headline, detail, amount: { value, unit, signed: false, indices } };
}

// 只读数时直接在完整结果表上计算，不创建图表，也不要求模型给出依据行号。
function readNumber(data: BoundSeries, reading: PresentationPlan['reading']): Presentation {
  const { labels, series, unit } = data;
  if (reading === 'latest' || reading === 'max' || reading === 'min') return { format: 'number', ...point(data, reading) };
  const [a, b] = series;
  const values = a.values;
  const last = labels.length - 1;
  const operand = (value: number) => (value < 0 ? '(' + value + ')' : String(value));
  function comparison(headline: string, context: string, value: number, base: number, indices: number[], tied = false): Presentation {
    const detail = context + '　' + operand(value) + ' − ' + operand(base) + (tied ? '（并列，取首次）' : '');
    return { format: 'number', headline, detail, amount: { value: difference(value, base), unit, signed: reading !== 'range', indices } };
  }
  if (reading === 'gap') {
    const { index, tied } = widest(labels, values, b.values);
    return comparison(a.name + ' − ' + b.name + ' · 最大差距', labels[index], values[index], b.values[index], [index], tied);
  }
  if (!last) throw new ChartActionError('至少需要两行数据才能比较。');
  const span = (from: number, to: number) => labels[from] + ' → ' + labels[to];
  if (reading === 'change') return comparison(a.name + ' · 首尾净变化', span(0, last), values[last], values[0], [0, last]);
  if (reading === 'swing') {
    const { index, tied } = widest(labels.slice(1), values.slice(1), values.slice(0, last));
    return comparison(a.name + ' · 幅度最大的相邻变化', span(index, index + 1), values[index + 1], values[index], [index, index + 1], tied);
  }
  if (reading === 'range') {
    const lo = point(data, 'min').amount;
    const hi = point(data, 'max').amount;
    if (lo.value === hi.value) return { format: 'number', headline: a.name + ' · 高低差', detail: '各项均为 ' + lo.value + (unit ? ' ' + unit : ''), amount: { value: 0, unit, signed: false, indices: [0, last] } };
    const indices = [lo.indices[0], hi.indices[0]];
    return comparison(a.name + ' · 高低差', labels[indices[1]] + ' 与 ' + labels[indices[0]], hi.value, lo.value, indices, lo.indices.length > 1 || hi.indices.length > 1);
  }
  throw new ChartActionError('这个问题需要查看完整走势。');
}

// “哪些位置高于”是整图上的逐行标记。它不改变列顺序、不筛选行，也不接受模型传入的行号。
function higher(view: ReturnType<typeof resolveBinding>['view'], countUnit: string) {
  const chart = view.chart;
  const [a, b] = chart.series;
  const { up, equal } = compareColumns(chart, 'higher');
  const headline = a.name + '高于' + b.name + ' · ' + up.length + ' ' + countUnit;
  const sample = up
    .slice(0, 6)
    .map((i) => chart.labels[i])
    .join('、');
  const detail = (up.length ? sample + (up.length > 6 ? ' 等，图中标出全部位置' : '') : '没有符合条件的项') + '。' + (equal.length ? '另有 ' + equal.length + ' ' + countUnit + '持平。' : '');
  const focus: ChartFocus = { series: 0, comparison: 'higher' };
  return { primary: { view, focus, insight: { kind: 'higher' as const, headline, detail } }, highlights: up, detail, note: '标出第一列严格高于第二列的位置，持平不计入。' };
}

export function presentationFocus(result: Exclude<Presentation, { format: 'number' }>): ChartFocus | undefined {
  if (result.format === 'chart' && result.reading === 'change' && result.focus) return { ...result.focus, comparison: 'change' };
  return result.focus;
}

export function resolvePresentation(dataset: SeriesDataset, input: unknown, countUnit = '项'): Presentation {
  const reply = presentationReply({ plan: input }, dataset.schema);
  if (!('plan' in reply)) throw new ChartActionError('请先指定要查看的指标。');
  const { format, reading, mark, ...binding } = reply.plan;
  if (format === 'number') return readNumber(dataset.bind(binding), reading);
  if (reading === 'higher') {
    const { view } = resolveBinding(dataset, { ...binding, mark });
    const comparison = higher(view, countUnit);
    const {
      focus,
      insight: { headline, detail },
    } = comparison.primary;
    const answer = { chart: view.chart, focus, headline, detail };
    if (format === 'chart') return { ...answer, format, reading };
    const { companion, metrics, offset } = createCompanion(view.chart, countUnit);
    return { ...answer, format, brief: { ...comparison, companion, metrics, offset } };
  }
  if (format === 'pair') {
    const brief = resolveBrief(dataset, { ...binding, mark, reading }, countUnit);
    const { view, focus, insight } = brief.primary;
    return { format, headline: insight.headline, detail: brief.detail, chart: view.chart, focus, brief };
  }
  if (reading === 'plain' || reading === 'latest' || reading === 'max' || reading === 'min') {
    const {
      view: { chart },
    } = resolveBinding(dataset, { ...binding, mark });
    if (reading === 'plain') return { format, chart, headline: chart.title, detail: '' };
    const { amount, detail, headline } = point(chart, reading);
    const value = amount.value + (amount.unit ? ' ' + amount.unit : '');
    return { format, chart, headline: headline + ' ' + value, detail: detail + (amount.indices.length > 1 ? '，标出首次出现的位置。' : ''), focus: { series: 0, index: amount.indices[0] } };
  }
  const { view, focus, insight } = resolveInsight(dataset, { ...binding, mark, reading });
  return { format, reading: insight.kind, chart: view.chart, headline: insight.headline, detail: insight.detail, focus };
}
