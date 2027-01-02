import type { ChartFocus } from './chart-focus.ts';
import type { ChartData } from './protocol.ts';

/** 原表索引从 0 开始，窗口含首尾。只平移原有标注，不在截取的数据上重选极值或转折。 */
export function localWindow(chart: ChartData, focus: ChartFocus, center?: number) {
  const { series, index, reference, span, comparison, goal } = focus;
  const count = chart.labels.length;
  const target = index ?? (count - 1) / 2;
  const from = span?.from ?? reference?.index ?? target;
  const to = span?.to ?? target;
  const distance = Math.abs(to - from);
  const size = Math.min(count, distance < 5 ? 5 : 7);
  // 两端放不下时，先展示主点附近。手动移动时保持窗口大小。
  const middle = center !== undefined && Number.isFinite(center) ? center : distance < size ? (from + to) / 2 : target;
  const start = Math.max(0, Math.min(count - size, Math.round(middle - (size - 1) / 2)));
  const end = start + size - 1;
  const visible = (i: number) => i >= start && i <= end;
  const local: ChartFocus = { series };
  if (comparison === 'higher' || (comparison === 'change' && size === count)) local.comparison = comparison;
  if (index !== undefined && visible(index)) {
    local.index = index - start;
    if (goal !== undefined) local.goal = goal;
    if (reference && visible(reference.index)) local.reference = { series: reference.series, index: reference.index - start };
    if (span && visible(span.from) && visible(span.to)) local.span = { from: span.from - start, to: span.to - start };
  } else if (reference && visible(reference.index)) {
    local.series = reference.series;
    local.index = reference.index - start;
  } else if (span && visible(span.to)) {
    local.index = span.to - start;
  }
  const labels = chart.labels.slice(start, end + 1);
  const columns = chart.series.map(({ name, values }) => ({ name, values: values.slice(start, end + 1) }));
  return { start, end, chart: { ...chart, labels, series: columns }, focus: local };
}
