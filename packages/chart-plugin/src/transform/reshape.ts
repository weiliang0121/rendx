import { fail } from '../internal/input-error';

import { checkCells, checkField, checkName, checkPair, groupKeys } from './shared';

import type { Row, Rows, Scalar } from './shared';

export interface FoldTransform {
  readonly type: 'fold';
  /** 按声明顺序把这些列转为行，保留其余列。 */
  readonly fields: readonly string[];
  /** 新增的字段名列、值列。 */
  readonly as: readonly [string, string];
}

export interface PivotTransform {
  readonly type: 'pivot';
  /** 同组输出一行，空数组表示整表一组。 */
  readonly groupBy: readonly string[];
  /** 这一列的字符串值用作输出列名。 */
  readonly field: string;
  readonly value: string;
}

// fold 会反复复制保留列。pivot 即使每组只有一条记录，补空后也可能产生平方数量的单元格。
const MAX_FOLD_ROWS = 1_000_000;

export function foldRows(data: Rows, { fields, as }: FoldTransform, path: string): Row[] {
  if (!fields.length) fail(`${path}.fields`, 'must contain at least one field');
  if (data.length * fields.length > MAX_FOLD_ROWS) fail(`${path}.fields`, `must produce at most ${MAX_FOLD_ROWS} rows`);
  const folded = new Set<string>();
  fields.forEach((field, i) => {
    if (folded.has(field)) fail(`${path}.fields[${i}]`, 'must be unique');
    checkField(data, field, `${path}.fields[${i}]`);
    folded.add(field);
  });
  checkPair(data, as, path + '.as');
  const [key, value] = as;

  const output: Row[] = [];
  let cells = 0;
  for (const row of data) {
    const retained = Object.entries(row).filter(([field]) => !folded.has(field));
    cells += (retained.length + 2) * fields.length;
    checkCells(cells, `${path}.fields`);
    const base = Object.fromEntries(retained);
    for (const field of fields) output.push({ ...base, [key]: field, [value]: row[field] ?? null });
  }
  return output;
}

export function pivotRows(data: Rows, { groupBy, field, value }: PivotTransform, path: string): Row[] {
  const keyOf = groupKeys(data, groupBy, `${path}.groupBy`);
  checkField(data, field, `${path}.field`);
  checkField(data, value, `${path}.value`);
  const groups = new Map<Scalar, Row>();
  const columns = new Set<string>();
  for (const row of data) {
    const column = row[field];
    if (typeof column !== 'string') fail(`${path}.field`, 'must contain string column names');
    if (!columns.has(column)) {
      checkName(column, `${path}.field`);
      if (groupBy.includes(column)) fail(`${path}.field`, `conflicts with group column "${column}"`);
      columns.add(column);
    }

    const key = keyOf(row);
    let group = groups.get(key);
    if (!group) {
      group = Object.fromEntries(groupBy.map((name) => [name, row[name] ?? null]));
      groups.set(key, group);
    }
    checkCells(groups.size * (groupBy.length + columns.size), `${path}.field`);
    if (Object.prototype.hasOwnProperty.call(group, column)) fail(`${path}.field`, `contains duplicate column "${column}" in one group`);
    group[column] = row[value] ?? null;
  }

  const output = Array.from(groups.values());
  for (const row of output) {
    for (const column of columns) row[column] ??= null;
  }
  return output;
}
