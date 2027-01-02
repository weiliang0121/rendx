import { briefReply } from './brief-transport.ts';
import { resolveInsight } from './insight.ts';
import { difference, widest } from './insight-timeline.ts';
import { ChartActionError } from './protocol.ts';

import type { ChartFocus } from './chart-focus.ts';
import type { ChartData } from './protocol.ts';
import type { SeriesDataset } from '@weiliang0121/rendx-runtime';

interface Metric {
  label: string;
  value: number;
  unit: string;
  signed: boolean;
}

export function signed(value: number) {
  return (value < 0 ? '−' : value > 0 ? '+' : '') + Math.abs(value);
}

// 原值、差值和摘要使用同一次绑定的结果。辅助图没有独立的取数、筛选或排序规则。
export function createCompanion(chart: ChartData, countUnit: string) {
  const { labels, series, unit } = chart;
  const [first, second] = series;
  const last = labels.length - 1;
  const a = first.values;
  const paired = series.length === 2;
  // 首行没有上期，不补零。同行差按用户列出的指标顺序计算。
  const offset = paired ? 0 : 1;
  const values = a.slice(offset).map((v, i) => difference(v, paired ? second.values[i] : a[i]));
  const name = paired ? first.name + ' − ' + second.name : '较上期增减';
  const companion: ChartData = { title: name, mark: 'bar', unit, labels: labels.slice(offset), series: [{ name, values }] };
  const up = values.filter((v) => v > 0).length;
  const down = values.filter((v) => v < 0).length;
  const metrics: Metric[] = paired
    ? [
        { label: first.name + '较高', value: up, unit: countUnit, signed: false },
        { label: second.name + '较高', value: down, unit: countUnit, signed: false },
        { label: '两者相同', value: values.length - up - down, unit: countUnit, signed: false },
      ]
    : [
        { label: '末期 · ' + labels[last], value: a[last], unit, signed: false },
        { label: '首尾净变化', value: difference(a[last], a[0]), unit, signed: true },
        { label: '期间回落', value: down, unit: '次', signed: false },
      ];

  return { companion, metrics, offset, up, down };
}

export function resolveBrief(dataset: SeriesDataset, input: unknown, countUnit = '项') {
  const reply = briefReply({ plan: input }, dataset.schema);
  if (!('plan' in reply)) throw new ChartActionError('请先选择要比较的指标。');
  const primary = resolveInsight(dataset, reply.plan);
  const { labels, series, unit } = primary.view.chart;
  const { companion, metrics, offset, up, down } = createCompanion(primary.view.chart, countUnit);
  const values = companion.series[0].values;
  const last = labels.length - 1;
  const a = series[0].values;
  const paired = offset === 0;
  const { focus, insight } = primary;
  let highlights: number[] = [];
  let note: string;
  let detail = insight.detail;
  const amount = (n: number) => Math.abs(n) + (unit ? ' ' + unit : '');
  if (paired) {
    const magnitudes = values.map(Math.abs);
    const nearest = magnitudes.indexOf(Math.min(...magnitudes));
    const min = magnitudes[nearest];
    highlights = [focus.index];
    if (values.length === 1) note = '仅有一项可比较。';
    else if (!up && !down) note = '每项差额都为零。';
    else if (min === magnitudes[focus.index]) note = '各项差距相同。';
    else if (!min) note = labels[nearest] + ' 的两项数值相同。';
    else note = labels[nearest] + ' 的差距最小，相差 ' + amount(min) + '。';
  } else if (focus.span) {
    // 区间首点是基准，只有从下一项开始的差值属于该区间。
    const { from, to } = focus.span;
    highlights = Array.from({ length: to - from }, (_, i) => from + i);
    note = labels[from] + ' 到 ' + labels[to] + '，' + (to - from) + ' 次变化合计 ' + signed(difference(a[to], a[from])) + (unit ? ' ' + unit : '') + '。';
  } else if (!up && !down) {
    note = '各期与上期持平。';
  } else {
    const { index, tied } = widest(companion.labels, a.slice(1), a.slice(0, -1));
    highlights = [index];
    // 对首尾净增但中途回落的序列，交代何时首次回到回落前的数值。只比较原表中的观测。
    if (reply.plan.reading === 'change' && insight.delta > 0 && values[index] < 0 && !tied) {
      const back = a.findIndex((v, i) => i > index + 1 && v >= a[index]);
      const raw = (v: number) => v + (unit ? ' ' + unit : '');
      detail = labels[index + 1] + ' 降至 ' + raw(a[index + 1]) + '。' + (back < 0 ? '截至 ' + labels[last] + ' 仍低于 ' + labels[index] + ' 的 ' + raw(a[index]) + '。' : labels[back] + ' 回升至 ' + raw(a[back]) + '，' + (a[back] === a[index] ? '追平 ' : '超过 ') + labels[index] + ' 的 ' + raw(a[index]) + '。');
    }
    note = insight.kind === 'swing' ? '全程上升 ' + up + ' 次，回落 ' + down + ' 次，持平 ' + (last - up - down) + ' 次。' : labels[index] + ' 到 ' + labels[index + 1] + (values[index] > 0 ? ' 增加 ' : ' 减少 ') + amount(values[index]) + '，变化幅度' + (tied ? '并列' : '') + '最大。';
  }
  return { primary, companion, metrics, offset, highlights, note, detail };
}

// 展示双图时只依赖原图、标注与摘要，逐行比较不必指定唯一的极值点。
type ResolvedBrief = ReturnType<typeof resolveBrief>;
export type Brief = Omit<ResolvedBrief, 'primary'> & { primary: { view: ResolvedBrief['primary']['view']; focus: ChartFocus; insight: { kind: ResolvedBrief['primary']['insight']['kind'] | 'higher'; headline: string; detail: string } } };

export function briefSelection({ primary, companion, offset }: Brief, selected: string[]) {
  const { labels, series, unit } = primary.view.chart;
  const picked = labels.filter((label) => selected.includes(label));
  if (!picked.length) return '';
  if (picked.length > 1) return '选中 ' + picked.length + ' 项，解读和关键数字仍基于完整结果表。';
  const index = labels.indexOf(picked[0]);
  const suffix = unit ? ' ' + unit : '';
  const value = series[0].values[index];
  if (index < offset) return picked[0] + ' 为 ' + value + suffix + '，首期没有上期可比。';
  const other = offset ? series[0].values[index - 1] : series[1].values[index];
  const pair = offset ? labels[index - 1] + ' → ' + labels[index] : picked[0] + ' · ' + companion.title;
  const operand = (n: number) => (n < 0 ? '(' + n + ')' : String(n));
  return pair + '　' + operand(value) + ' − ' + operand(other) + ' = ' + signed(companion.series[0].values[index - offset]) + suffix;
}
