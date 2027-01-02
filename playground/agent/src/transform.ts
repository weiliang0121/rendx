import { transformSeries } from '@weiliang0121/rendx-runtime';

import { roundPercent } from './percent.ts';
import { ChartActionError, scopedSeries } from './protocol.ts';
import { decodeReferences } from './references.ts';
import { resolveChart } from './resolve-chart.ts';

import type { SeriesTransform } from '@weiliang0121/rendx-runtime';
import type { FigureView, View } from './protocol.ts';

const OPERATORS = { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=', neq: '≠' };
const AGGREGATES = { sum: '求和', mean: '求平均值', min: '取最小值', max: '取最大值' };

function describe(plan: SeriesTransform, selected: boolean, count: number, skipped: string[]) {
  const { series, labels, filter, aggregate, change, sort, limit } = plan;
  const steps = [selected ? '从主图选区' : '从主图可见数据'];
  if (series) steps.push('保留系列 ' + series.join('、'));
  if (labels) steps.push('选取 ' + labels.length + ' 个分类');
  if (filter) steps.push('筛选 ' + filter.series + ' ' + OPERATORS[filter.op] + ' ' + filter.value);
  if (aggregate) steps.push('分组' + AGGREGATES[aggregate]);
  if (change) steps.push(change === 'year' ? '计算同比变化率' : '计算环比变化率');
  if (sort) steps.push('按' + sort.series + (sort.order === 'asc' ? '升序' : '降序') + '排列');
  if (limit) steps.push('取前 ' + limit + ' 项');
  return steps.join('，') + '，新图共 ' + count + ' 项。' + (skipped.length ? '缺少对应基期，已跳过 ' + skipped.join('、') + '。' : '');
}

// 数据来自提问时的主图，工具参数里不能出现自定义值、单位或更新目标。
export function resolveTransform(args: unknown, view?: FigureView, references = false, legacyRounding = false): { view: View; caption: string } {
  if (!view || view.source === 'diagram') throw new ChartActionError('请先选择一张数值图。');
  if (references) args = decodeReferences('transform_chart', args, view);
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ChartActionError('请提供数据变换参数。');
  const { scope, title = view.chart.title, mark = view.chart.mark, ...plan } = args as Record<string, unknown> & SeriesTransform;
  if (scope !== 'selection' && scope !== 'visible') throw new ChartActionError('请指定主图范围 visible 或 selection。');
  if (!Object.values(plan).some((value) => value !== undefined)) throw new ChartActionError('请指定筛选、分组聚合、同比、环比、排序或截取等操作。');
  const selected = scope === 'selection';
  const input = scopedSeries(view.chart, view.selection, selected);
  let result;
  try {
    if (legacyRounding && plan.sort && (plan.groups || plan.change)) {
      // 旧存档在聚合和变化率转成 number 后排序，分两次调用以复用相同的校验与计算。
      const { sort, limit, ...steps } = plan;
      const computed = transformSeries(input, steps);
      result = { ...transformSeries(computed, { sort, limit }), skipped: computed.skipped };
    } else result = transformSeries(input, plan);
  } catch (error) {
    if (error instanceof RangeError && error.message === 'Empty transform result.') throw new ChartActionError(plan.change ? '没有可比较的时期，请保留对应的基期数据。' : '筛选后没有数据，请调整范围或条件。');
    if (error instanceof RangeError && error.message === 'Change requires a positive base.') throw new ChartActionError('计算变化率要求每个基期数值大于零，请检查数据范围。');
    if (plan.change) throw new ChartActionError('请核对变换参数。时间分类须统一使用 YYYY、YYYY-Qn 或 YYYY-MM，并保留对应基期。');
    if (plan.groups || plan.aggregate) throw new ChartActionError('请同时指定分组和聚合方法。每个筛选后的分类必须恰好归入一组。');
    throw new ChartActionError('无法变换数据，请检查操作、范围、分类和系列名。筛选和排序只能使用保留的系列。');
  }
  const { labels, series, skipped } = result;
  if (plan.change) for (const row of series) row.values = row.values.map(roundPercent);
  const unit = plan.change ? '%' : view.chart.unit;
  const output = resolveChart({ source: 'custom', scope: 'all', title, mark, labels, series, unit });
  return { view: output.view, caption: describe(plan, selected, labels.length, skipped) };
}
