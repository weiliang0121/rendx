import { toNumber, units, validateSeries } from './series';

import type { SeriesData } from './series';

/** 按字段列出的顺序执行。筛选与排序只能引用已选系列。 */
export interface SeriesTransform {
  /** 按给定顺序选择系列。 */
  series?: readonly string[];
  /** 按原顺序保留指定标签。 */
  labels?: readonly string[];
  filter?: { series: string; op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq'; value: number };
  /** 与 aggregate 同时指定。每个剩余标签须恰好归属一组，结果按组排列。 */
  groups?: readonly { name: string; labels: readonly string[] }[];
  aggregate?: 'sum' | 'mean' | 'min' | 'max';
  /** 按时间先后计算环比或同比百分数。标签须统一使用 YYYY、YYYY-Qn 或 YYYY-MM。 */
  change?: 'previous' | 'year';
  /** 聚合与变化率按舍入前的值排序，精确并列时保留上一步的顺序。 */
  sort?: { series: string; order: 'asc' | 'desc' };
  limit?: number;
}

export interface TransformedSeries {
  labels: string[];
  series: { name: string; values: number[] }[];
  /** 仅记录因缺少日历基期而跳过的标签，按时间排列。 */
  skipped: string[];
}

interface Row {
  label: string;
  values: number[];
  key?: { numerator: bigint; denominator: bigint };
}

interface FractionRow {
  label: string;
  values: bigint[];
  divisor: bigint;
}

function fields(value: object, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Reflect.ownKeys(value).some((key) => typeof key !== 'string' || !allowed.includes(key))) throw new TypeError('Invalid transform fields.');
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && Object.getPrototypeOf(proto) !== null) throw new TypeError('Expected a plain object.');
}

function list<T>(items: readonly T[]) {
  if (!Array.isArray(items) || !items.length) throw new TypeError('Expected a nonempty list.');
  return [...items];
}

function filterRows(rows: Row[], column: number, { op, value }: NonNullable<SeriesTransform['filter']>) {
  if (!Number.isFinite(value)) throw new TypeError('Expected a finite filter value.');
  return rows.filter(({ values }) => {
    const x = values[column];
    switch (op) {
      case 'gt':
        return x > value;
      case 'gte':
        return x >= value;
      case 'lt':
        return x < value;
      case 'lte':
        return x <= value;
      case 'eq':
        return x === value;
      case 'neq':
        return x !== value;
      default:
        throw new RangeError('Invalid filter operator.');
    }
  });
}

function groupRows(rows: Row[], groups: NonNullable<SeriesTransform['groups']>, aggregate: SeriesTransform['aggregate']): FractionRow[] {
  const remaining = new Map(rows.map((row) => [row.label, row.values]));
  const names = new Set<string>();
  const result = list(groups).map((group) => {
    fields(group, ['name', 'labels']);
    const { name, labels } = group;
    if (typeof name !== 'string' || !name.trim() || names.has(name)) throw new TypeError('Expected unique group names.');
    names.add(name);
    const members = list(labels).map((label) => {
      const row = remaining.get(label);
      if (!row) throw new RangeError('Unknown or repeated group label.');
      remaining.delete(label);
      return row;
    });
    const values = members[0].map((first, i) => {
      if (aggregate === 'min') return units(members.reduce((min, row) => Math.min(min, row[i]), first));
      if (aggregate === 'max') return units(members.reduce((max, row) => Math.max(max, row[i]), first));
      if (aggregate !== 'sum' && aggregate !== 'mean') throw new RangeError('Expected sum, mean, min or max.');
      return members.reduce((total, row) => total + units(row[i]), 0n);
    });
    return { label: name, values, divisor: aggregate === 'mean' ? BigInt(members.length) : 1n };
  });
  if (remaining.size) throw new RangeError('Groups must cover all remaining labels.');
  return result;
}

// 输出需要逐项检查溢出。只为排序列保留分数，避免不同的值转成同一个 number 后误判并列。
function resultRow({ label, values, divisor }: FractionRow, sortColumn: number, base?: FractionRow): Row {
  let key: Row['key'];
  const numbers = values.map((value, i) => {
    let numerator = value;
    let denominator = divisor;
    if (base) {
      denominator *= base.values[i];
      if (denominator <= 0n) throw new RangeError('Change requires a positive base.');
      numerator = (value * base.divisor - denominator) * units(100);
    }
    if (i === sortColumn) key = { numerator, denominator };
    return toNumber(numerator, denominator);
  });
  return { label, values: numbers, key };
}

function changeRows(rows: FractionRow[], change: SeriesTransform['change'], skipped: string[], sortColumn: number) {
  if (change !== 'previous' && change !== 'year') throw new RangeError('Invalid change period.');
  const calendar = new Map<number, FractionRow>();
  let periods = 0;
  for (const row of rows) {
    const match = /^(\d{4})(?:-(0[1-9]|1[0-2])|-Q([1-4]))?$/.exec(row.label);
    if (!match) throw new RangeError('Expected YYYY, YYYY-Qn or YYYY-MM.');
    const count = match[2] ? 12 : match[3] ? 4 : 1;
    if (periods && periods !== count) throw new RangeError('Mixed calendar periods.');
    periods = count;
    calendar.set(Number(match[1]) * periods + Number(match[2] ?? match[3] ?? 1), row);
  }
  const result: Row[] = [];
  for (const period of [...calendar.keys()].sort((a, b) => a - b)) {
    const row = calendar.get(period)!;
    const base = calendar.get(period - (change === 'year' ? periods : 1));
    if (!base) {
      skipped.push(row.label);
      continue;
    }
    result.push(resultRow(row, sortColumn, base));
  }
  return result;
}

/** 返回独立的对齐系列。无效参数、空结果和数值溢出均抛错。 */
export function transformSeries(input: SeriesData, plan: SeriesTransform): TransformedSeries {
  const { lookup, index } = validateSeries(input);
  fields(plan, ['series', 'labels', 'filter', 'groups', 'aggregate', 'change', 'sort', 'limit']);
  const { series, labels, filter, groups, aggregate, change, sort, limit } = plan;
  const names = list(series === undefined ? input.series.map((item) => item.name) : series);
  if (new Set(names).size !== names.length) throw new TypeError('Expected unique series names.');
  const columns = names.map(lookup);
  function column(name: string) {
    const i = names.indexOf(name);
    if (i === -1) throw new RangeError('Unknown selected series.');
    return i;
  }

  let indices = input.labels.map((_, i) => i);
  if (labels !== undefined) {
    const selected = new Set(list(labels).map(index));
    if (selected.size !== labels.length) throw new TypeError('Expected unique labels.');
    indices = indices.filter((i) => selected.has(i));
  }
  let rows: Row[] = indices.map((i) => ({ label: input.labels[i], values: columns.map((values) => values[i]) }));
  if (filter !== undefined) {
    fields(filter, ['series', 'op', 'value']);
    rows = filterRows(rows, column(filter.series), filter);
  }
  if ((groups === undefined) !== (aggregate === undefined)) throw new TypeError('Expected groups and aggregate together.');
  const grouped = groups === undefined ? undefined : groupRows(rows, groups, aggregate);
  let sortColumn = -1;
  if (sort !== undefined) {
    fields(sort, ['series', 'order']);
    sortColumn = column(sort.series);
    if (sort.order !== 'asc' && sort.order !== 'desc') throw new RangeError('Invalid sort order.');
  }
  const skipped: string[] = [];
  if (change !== undefined) {
    const periods = grouped ?? rows.map(({ label, values }) => ({ label, values: values.map(units), divisor: 1n }));
    rows = changeRows(periods, change, skipped, sortColumn);
  } else if (grouped) {
    rows = grouped.map((row) => resultRow(row, sortColumn));
  }
  if (!rows.length) throw new RangeError('Empty transform result.');
  if (sort !== undefined) {
    const direction = sort.order === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const delta = a.values[sortColumn] - b.values[sortColumn];
      if (delta || !a.key || !b.key) return direction * delta;
      const exact = a.key.numerator * b.key.denominator - b.key.numerator * a.key.denominator;
      return direction * (exact < 0n ? -1 : exact > 0n ? 1 : 0);
    });
  }
  if (limit !== undefined) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Expected a positive integer limit.');
    rows = rows.slice(0, limit);
  }
  return { labels: rows.map((row) => row.label), series: names.map((name, i) => ({ name, values: rows.map((row) => row.values[i]) })), skipped };
}
