import { resolveDistribution } from './analysis-distribution.ts';
import { readAnalysisPlan } from './analysis-transport.ts';
import { resolveComposition } from './composition.ts';
import { describeInsight } from './insight-reading.ts';
import { resolveRelation } from './relation.ts';
import { readPeriods } from './table-text.ts';

import type { AnalysisContext, AnalysisSchema } from './analysis-transport.ts';
import type { CompositionTable } from './composition-stats.ts';

export interface AnalysisTable {
  schema: AnalysisSchema;
  labels: string[];
  rows: number[][];
}

// 所有图必须使用完全相同的行。缺测时提示先补齐，避免换图时悄悄更换样本。
function analysisTable({ fields, periods }: CompositionTable, composition: boolean): AnalysisTable {
  if (periods.length < 3) throw new Error('至少需要 3 期完整记录。');
  const rows = periods.map(({ label, values }) => {
    const missing = values.indexOf(null);
    if (missing >= 0) throw new Error(label + ' 的「' + fields[missing] + '」缺测。请补齐数据后再比较。');
    return values.slice() as number[];
  });
  return { schema: { fields: fields.slice(), count: rows.length, composition }, labels: periods.map((p) => p.label), rows };
}

export function parseAnalysisTable(source: string, additive: boolean): AnalysisTable {
  if (typeof additive !== 'boolean') throw new Error('请确认各列是否可以相加。');
  return analysisTable(readPeriods(source, additive), additive);
}

export function analysisSample(table: CompositionTable): AnalysisTable {
  return analysisTable(table, true);
}

export function resolveAnalysis(table: AnalysisTable, input: unknown, start: number, end: number) {
  const { schema } = table;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end >= schema.count || end - start < 2) throw new RangeError('请选择表内连续的至少 3 期。');
  const plan = readAnalysisPlan(input, schema);
  const { reading, field, other } = plan;
  const { fields } = schema;
  const rows = table.rows.slice(start, end + 1);
  const labels = table.labels.slice(start, end + 1);
  const context: AnalysisContext = { reading, start, end, focus: field ?? 0, ...(other !== undefined && { other }) };
  const column = () => rows.map((row) => row[context.focus]);
  switch (reading) {
    case 'overall':
    case 'deviation': {
      const id = (i: number) => 'f' + (i + 1);
      const result = resolveRelation(
        {
          labels,
          rows,
          headers: fields,
          schema: { fields: fields.map((name, i) => ({ id: id(i), name, type: 'number' })) },
        },
        { reading, x: id(context.focus), y: id(other!) },
      );
      return { kind: 'relation' as const, plan, context, result, headline: result.headline, detail: result.detail };
    }
    case 'box': {
      const result = resolveDistribution(fields[context.focus], labels, column());
      return { kind: 'distribution' as const, plan, context, result, headline: result.headline, detail: result.detail };
    }
    case 'change':
    case 'swing':
    case 'range':
    case 'streak':
    case 'turn': {
      const name = fields[context.focus];
      const result = describeInsight({ source: 'custom', chart: { mark: 'line', title: name, unit: '', labels, series: [{ name, values: column() }] }, selection: [] }, true, reading);
      return { kind: 'trend' as const, plan, context, result, headline: result.insight.headline, detail: result.insight.detail };
    }
    default: {
      // 以截取后的首尾为对照期，重复性也只检查这段中的完整周。
      const result = resolveComposition({ fields, periods: rows.map((values, i) => ({ label: labels[i], values })) }, { reading, from: 0, to: rows.length - 1, ...(field !== undefined && { part: field }) });
      context.focus = result.plot.focus;
      return { kind: 'composition' as const, plan, context, result, headline: result.headline, detail: result.detail };
    }
  }
}
export type AnalysisAnswer = ReturnType<typeof resolveAnalysis>;

// 标记使用原表下标。散点图点号从 1 开始，其他读法以选区第一行为 0。
export function analysisEvidence(answer: AnalysisAnswer): number[] {
  const { start } = answer.context;
  switch (answer.kind) {
    case 'trend': {
      const { focus } = answer.result;
      if (focus.span) return Array.from({ length: focus.span.to - focus.span.from + 1 }, (_, i) => start + focus.span!.from + i);
      return [start + focus.reference.index, start + focus.index];
    }
    case 'relation':
      return answer.result.plot.focus ? [start + answer.result.plot.focus.id - 1] : [];
    case 'distribution':
      return answer.result.outliers.map((i) => start + i);
    case 'composition':
      return answer.plan.reading === 'repeat' ? (answer.result.plot.hits ?? []).map((i) => start + i) : [start, answer.context.end];
  }
}
