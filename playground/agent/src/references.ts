import { createSeriesReferences } from '@weiliang0121/rendx-runtime';

import { ChartActionError, relatedChart } from './protocol.ts';

import type { FigureView, View } from './protocol.ts';

type Operation = 'calculate_chart' | 'transform_chart';
type Fields = Record<string, unknown>;

export class ReferenceError extends ChartActionError {}

function snapshot(view: View, related: boolean) {
  if (related && view.detail?.type !== 'linked') throw new ReferenceError('当前图没有联动副图。');
  const chart = related ? relatedChart(view) : view.chart;
  // 相同数值在不同来源、面板或单位下不能混用。选区与展示样式不改变数据集。
  const ids = createSeriesReferences(chart, JSON.stringify([view.source, related ? 'related' : 'main', chart.unit]));
  return { chart, ids };
}

// 变换计划只需字典。读图仍需要明细，用于直接读取已有值。
export function referenceCatalog(view: View, related = false, withValues = false) {
  const { chart, ids } = snapshot(view, related);
  return {
    datasetId: ids.datasetId,
    title: chart.title,
    unit: chart.unit,
    mark: chart.mark,
    labels: Object.fromEntries(chart.labels.map((label, i) => [ids.labels[i], label])),
    series: Object.fromEntries(chart.series.map(({ name, values }, i) => [ids.series[i], withValues ? { name, values } : name])),
    selection: ids.labels.filter((_, i) => view.selection.includes(chart.labels[i])),
  };
}

function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ReferenceError('数据引用格式无效。');
  return value as Fields;
}

function mapList(input: unknown, map: (item: unknown) => unknown) {
  if (!Array.isArray(input)) throw new ReferenceError('请用数组指定要引用的分类或系列。');
  return input.map(map);
}

// 只转换协议中引用既有名称的字段。新标题和分组名即使长得像 ID 也保留原文。
// 保留所有额外字段，交给原工具的参数校验，防止转换时悄悄丢弃错误。
function remap(name: Operation, input: unknown, view: FigureView | undefined, encode: boolean): Fields {
  if (!view || view.source === 'diagram') throw new ReferenceError('数据引用需要提问时的数值图。');
  const { datasetId, ...args } = fields(input);
  const { chart, ids } = snapshot(view, name === 'calculate_chart' && args.panel === 'related');
  if (encode) {
    if (datasetId !== undefined) throw new ReferenceError('参数已经包含数据集 ID。');
  } else if (datasetId !== ids.datasetId) throw new ReferenceError('数据集 ID 与当前图不符，请按提问时的图表重新选择。');

  function lookup(keys: string[], names: string[], label: boolean) {
    return (value: unknown) => {
      const index = typeof value === 'string' ? (encode ? names : keys).indexOf(value) : -1;
      if (index < 0) throw new ReferenceError(label ? '分类 ID 不属于当前图，请核对分类。' : '系列 ID 不属于当前图，请核对系列。');
      if (label && args.scope === 'selection' && !viewSelection.includes(names[index])) throw new ReferenceError('引用的分类不在提问时的选区内。');
      return (encode ? keys : names)[index];
    };
  }

  const viewSelection = view.selection;
  const label = lookup(ids.labels, chart.labels, true);
  const series = lookup(
    ids.series,
    chart.series.map((item) => item.name),
    false,
  );
  if (name === 'calculate_chart') {
    for (const key of ['series', 'other']) if (key in args) args[key] = series(args[key]);
    for (const key of ['label', 'from', 'to']) if (key in args) args[key] = label(args[key]);
  } else {
    if ('series' in args) args.series = mapList(args.series, series);
    if ('labels' in args) args.labels = mapList(args.labels, label);
    for (const key of ['filter', 'sort']) {
      if (!(key in args)) continue;
      const item = fields(args[key]);
      args[key] = { ...item, series: series(item.series) };
    }
    if ('groups' in args) {
      args.groups = mapList(args.groups, (item) => {
        const group = fields(item);
        return { ...group, labels: mapList(group.labels, label) };
      });
    }
  }
  return encode ? { datasetId: ids.datasetId, ...args } : args;
}

export function encodeReferences(name: Operation, args: unknown, view?: FigureView) {
  return remap(name, args, view, true);
}

export function decodeReferences(name: Operation, args: unknown, view?: FigureView) {
  return remap(name, args, view, false);
}
