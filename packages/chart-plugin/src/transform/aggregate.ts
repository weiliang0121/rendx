import { fail } from '../internal/input-error';

import { add, checkCells, checkField, checkName, finite, groupKeys, MAX_CELLS, numeric, scalar } from './shared';
import { MEASURES } from './types';

import type { Row, Rows, Scalar } from './shared';
import type { AggregateMeasure, AggregateTransform } from './types';

interface Measure {
  op: AggregateMeasure['op'];
  field?: string;
  as: string;
  path: string;
}

function planMeasures(data: Rows, transform: AggregateTransform, path: string) {
  const outputs = new Set(transform.groupBy);
  function plan(op: Measure['op'], field: string | undefined, alias: string | undefined, source: string, asPath: string): Measure {
    if (field === undefined && op !== 'count') fail(source, `is required for ${op}`);
    if (field !== undefined) checkField(data, field, source);
    const as = alias ?? (op === 'count' ? 'count' : field!);
    checkName(as, asPath);
    if (outputs.has(as)) fail(asPath, `must be unique among group and measure fields ("${as}")`);
    outputs.add(as);
    return { op, field, as, path: source };
  }

  const ops = MEASURES.filter((op) => op in transform);
  if ('measures' in transform) {
    if (ops.length) fail(`${path}.${ops[0]}`, 'must not be combined with measures');
    if ('as' in transform) fail(path + '.as', 'must be specified per measure');
    if (!transform.measures.length) fail(path + '.measures', 'must contain at least one measure');
    return transform.measures.map(({ op, field, as }, i) => {
      const item = `${path}.measures[${i}]`;
      return plan(op, field, as, item + '.field', item + '.as');
    });
  }
  if (!ops.length) fail(path, 'requires an aggregate operation or a measures array');
  if (ops.length > 1) fail(`${path}.${ops[1]}`, `must not be combined with ${ops[0]}. Use measures for multiple operations`);
  const op = ops[0];
  const value = (transform as Partial<Record<Measure['op'], string | true>>)[op];
  if (typeof value !== 'string' && !(op === 'count' && value === true)) fail(`${path}.${op}`, 'must be a field name or true for count');
  return [plan(op, value === true ? undefined : value, transform.as, `${path}.${op}`, path + '.as')];
}

interface Accumulator {
  count: number;
  sum: number;
  correction: number;
  distinct?: Set<Scalar>;
}

function accumulate(state: Accumulator, { op, field, path }: Measure, row: Row) {
  if (field === undefined || op === 'count') {
    if (field === undefined || row[field] != null) state.count++;
  } else if (op === 'distinct') {
    const value = scalar(row[field], path);
    if (value !== null) (state.distinct ??= new Set()).add(value);
  } else {
    const n = numeric(row[field], path);
    if (n === null) return;
    if (op === 'min') state.sum = state.count ? Math.min(state.sum, n) : n;
    else if (op === 'max') state.sum = state.count ? Math.max(state.sum, n) : n;
    else add(state, n);
    state.count++;
  }
}

function result(state: Accumulator, { op, path }: Measure) {
  if (op === 'count') return state.count;
  if (op === 'distinct') return state.distinct?.size ?? 0;
  if (!state.count) return null;
  const value = state.sum + state.correction;
  return finite(op === 'mean' ? value / state.count : value, path);
}

/** 按分组初次出现的顺序输出。只保留统计状态，无须为每组另存原始行。 */
export function aggregateRows(data: Rows, transform: AggregateTransform, path: string): Rows {
  const { groupBy = [] } = transform;
  const keyOf = groupKeys(data, groupBy, path + '.groupBy');
  const measures = planMeasures(data, transform, path);
  const width = groupBy.length + measures.length;
  // 仅当输出可能过大时先数实际组数，避免在报错前就分配数百万个统计状态。
  if (data.length * width > MAX_CELLS) {
    const keys = new Set<Scalar>();
    for (const row of data) {
      keys.add(keyOf(row));
      checkCells(keys.size * width, path + ('measures' in transform ? '.measures' : '.groupBy'));
    }
  }
  const groups = new Map<Scalar, { output: Row; states: Accumulator[] }>();
  for (const row of data) {
    const key = keyOf(row);
    let group = groups.get(key);
    if (!group) {
      const output: Row = {};
      for (const field of groupBy) output[field] = row[field] ?? null;
      group = { output, states: measures.map(() => ({ count: 0, sum: 0, correction: 0 })) };
      groups.set(key, group);
    }
    for (let i = 0; i < measures.length; i++) accumulate(group.states[i], measures[i], row);
  }
  return Array.from(groups.values(), ({ output, states }) => {
    for (let i = 0; i < measures.length; i++) output[measures[i].as] = result(states[i], measures[i]);
    return output;
  });
}
