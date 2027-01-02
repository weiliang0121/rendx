import { calculateSeries } from '@weiliang0121/rendx-runtime';

import { roundPercent } from './percent.ts';
import { ChartActionError, relatedChart, scopedSeries } from './protocol.ts';
import { decodeReferences, ReferenceError } from './references.ts';

import type { SeriesQuery } from '@weiliang0121/rendx-runtime';
import type { FigureView, ModelTool } from './protocol.ts';

export type Calculation = SeriesQuery & {
  scope: 'visible' | 'selection';
  panel?: 'main' | 'related';
  format?: 'summary' | 'value' | 'labels';
};

const PARAMETERS = {
  sum: [],
  difference: ['from', 'to'],
  maxGap: ['other'],
  rank: ['order'],
  share: ['label'],
} satisfies Record<SeriesQuery['operation'], string[]>;

function validQuery(value: unknown): value is Calculation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const args = value as Record<string, unknown>;
  const { operation, scope, panel, format } = args;
  if (typeof operation !== 'string' || !Object.prototype.hasOwnProperty.call(PARAMETERS, operation)) return false;
  if (scope !== 'visible' && scope !== 'selection') return false;
  if (panel !== undefined && panel !== 'main' && panel !== 'related') return false;
  if (format !== undefined && format !== 'summary' && format !== (operation === 'rank' ? 'labels' : 'value')) return false;
  if (operation === 'rank' && args.order !== 'asc' && args.order !== 'desc') return false;
  const required = ['series', ...PARAMETERS[operation as SeriesQuery['operation']]];
  const allowed = ['operation', 'scope', 'panel', 'format', ...required];
  return (
    Object.keys(args).every((key) => allowed.includes(key)) &&
    required.every((key) => {
      const field = args[key];
      return typeof field === 'string' && !!field.trim() && field.length <= 32;
    })
  );
}

export function readCalculation(tool: ModelTool, view?: FigureView, references = false): Calculation | undefined {
  if (tool.name !== 'calculate_chart') return;
  try {
    const input: unknown = JSON.parse(tool.arguments);
    const parsed = references ? decodeReferences('calculate_chart', input, view) : input;
    if (validQuery(parsed)) return parsed;
  } catch (error) {
    if (error instanceof ReferenceError) throw error;
    return;
  }
}

// 用提问时的图重算，模型只指定查询，不允许传入数值、表达式或其他图号。
export function calculationAnswer(tool: ModelTool, view?: FigureView, references = false, legacyRounding = false): string {
  if (!view || view.source === 'diagram') throw new ChartActionError('请先选择一张数值图。');
  const query = readCalculation(tool, view, references);
  if (!query) throw new ChartActionError('计算参数无效，请检查操作、范围和所需的系列或分类。');
  const { scope, panel, format, ...operation } = query;
  if (panel === 'related' && view.detail?.type !== 'linked') throw new ChartActionError('当前图没有联动副图。');
  const chart = panel === 'related' ? relatedChart(view) : view.chart;
  const { labels, series } = scopedSeries(chart, view.selection, scope === 'selection');
  let result;
  try {
    result = calculateSeries({ labels, series }, operation);
  } catch {
    throw new ChartActionError('无法计算，请核对范围内的分类和系列。占比要求各项非负且合计大于零。');
  }
  const unit = chart.unit;
  const name = query.series;
  if (result.operation === 'rank') {
    if (format === 'labels') return result.rows.map((row) => row.label).join('、');
    return name + '排名\n' + result.rows.map((row) => row.rank + '. ' + row.label + '  ' + row.value + unit).join('\n');
  }
  // 旧存档按当时的规则复核。新回复和实时校验与变换图共用十进制舍入。
  let { value } = result;
  if (result.operation === 'share') value = legacyRounding ? Number(value.toFixed(2)) : roundPercent(value);
  if (format === 'value') return String(value);
  if (result.operation === 'maxGap') return result.labels.join('、') + '的两系列差距最大，相差 ' + value + unit + '。';
  if (query.operation === 'difference') return name + '从' + query.from + '到' + query.to + '的变化量为 ' + value + unit + '。';
  if (query.operation === 'share') return query.label + '占' + (scope === 'selection' ? '选区内' : '图中') + name + '合计的 ' + value + '%。';
  return name + (scope === 'selection' ? '选区内合计 ' : '合计 ') + value + unit + '。';
}
