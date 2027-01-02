import { DECIMAL, readTableText, validCell } from './table-text.ts';

import type { RelationPlan, RelationSchema } from './relation-transport.ts';
import type { RelationPoint } from './relation-stats.ts';

type Cell = string | number | null;

export interface RelationTable {
  headers: string[];
  rows: Cell[][];
  labels: string[];
  schema: RelationSchema;
}

export function parseRelationTable(source: string): RelationTable {
  const [headers, ...rows] = readTableText(source);
  return createRelationTable(headers, rows);
}

/** 行号只由宿主分配。空值保留到选列后再做成对排除，不把空白或缺测转成零。 */
export function createRelationTable(headers: string[], input: readonly (readonly (number | string)[])[]): RelationTable {
  if (headers.length < 2 || headers.length > 12 || new Set(headers).size !== headers.length || headers.some((h) => !h.trim() || h.length > 40 || !validCell(h))) throw new Error('首行需要 2 至 12 个不同的列名，每个 1 至 40 字。请用制表符或英文逗号分列。');
  if (input.length < 3 || input.length > 500) throw new Error('请在表头下粘贴 3 至 500 行记录。');
  const rows: Cell[][] = input.map((row, i) => {
    if (row.length !== headers.length) throw new Error('第 ' + (i + 2) + ' 行的列数与表头不一致。');
    return row.map((cell) => {
      const text = String(cell);
      if (text.length > 64 || !validCell(text)) throw new Error('请检查第 ' + (i + 2) + ' 行。单元格限 64 个可见字符。');
      return text || null;
    });
  });
  const fields: RelationSchema['fields'] = [];
  let labels: string[] | undefined;
  for (const [index, name] of headers.entries()) {
    const id = 'f' + (index + 1);
    const values = rows.flatMap((row) => (row[index] === null ? [] : [String(row[index])]));
    if (!values.length) continue;
    const unique = new Set(values).size;
    const identifier = /^(id|编号|序号|样本|样本名|记录|名称)$/i.test(name);
    if (!identifier && values.every((v) => DECIMAL.test(v))) {
      for (const row of rows) {
        const cell = row[index];
        if (cell === null) continue;
        const value = Number(cell);
        if (!Number.isFinite(value) || Math.abs(value) > 1e12 || (value === 0 && /[1-9]/.test(String(cell).split(/[eE]/)[0]))) throw new Error('请检查「' + name + '」的数值范围或换算单位，绝对值上限为 10¹²。');
        row[index] = value;
      }
      fields.push({ id, name, type: 'number' });
    } else if (!labels && unique === rows.length) labels = values;
    else if (!identifier && unique >= 2 && unique <= 6 && unique < values.length) fields.push({ id, name, type: 'category' });
  }
  if (fields.filter((f) => f.type === 'number').length < 2) throw new Error('至少需要两列数值。请把单位写在表头，缺测留空，数字中不要加千位分隔符。');
  return { headers: [...headers], rows, labels: labels ?? rows.map((_, i) => '记录 ' + (i + 1)), schema: { fields } };
}

export function relationPoints(table: RelationTable, plan: RelationPlan): RelationPoint[] {
  const column = (field: string) => Number(field.slice(1)) - 1;
  const points: RelationPoint[] = [];
  for (const [i, row] of table.rows.entries()) {
    const x = row[column(plan.x)];
    const y = row[column(plan.y)];
    const group = plan.group ? row[column(plan.group)] : undefined;
    if (typeof x !== 'number' || typeof y !== 'number' || group === null) continue;
    points.push({ id: i + 1, label: table.labels[i], x, y, ...(group !== undefined && { group: String(group) }) });
  }
  return points;
}

export function initialRelation(table: RelationTable): RelationPlan {
  const numbers = table.schema.fields.filter((f) => f.type === 'number');
  const group = table.schema.fields.find((f) => f.type === 'category');
  // 优先保留列顺序。前两列可能完全错开，仍应允许读者使用表中其他成对的列。
  let fallback: RelationPlan | undefined;
  for (const [i, x] of numbers.entries()) {
    for (const y of numbers.slice(i + 1)) {
      const pair: RelationPlan = { x: x.id, y: y.id, reading: 'overall' };
      const points = relationPoints(table, pair);
      if (points.length < 3) {
        if (points.length) fallback ??= pair;
        continue;
      }
      if (group) {
        const split: RelationPlan = { ...pair, reading: 'groups', group: group.id };
        const grouped = relationPoints(table, split);
        if (grouped.length === points.length && new Set(grouped.map((p) => p.group)).size >= 2) return split;
      }
      return pair;
    }
  }
  if (fallback) return fallback;
  throw new Error('表中没有成对出现的数值，请检查缺测。');
}
