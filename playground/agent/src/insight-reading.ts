import { compareColumns } from './comparison-data.ts';
import { difference, timeline, widest } from './insight-timeline.ts';
import { ChartActionError } from './protocol.ts';

import type { ChartData, View } from './protocol.ts';

export const READINGS = { auto: '自动选择', swing: '相邻变化', change: '首尾变化', range: '高低对比', gap: '系列差距', turn: '局部转折', streak: '连续走势' };

type Kind = Exclude<keyof typeof READINGS, 'auto'>;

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
