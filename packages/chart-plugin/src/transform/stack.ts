import { fail } from '../internal/input-error';

import { accumulate, checkField, checkPair, finite, groupKeys, numeric, sumParts } from './shared';

import type { Rows, Scalar } from './shared';
import type { StackTransform, WaterfallTransform } from './types';

export function stackFields({ as, field }: StackTransform | WaterfallTransform): readonly [string, string] {
  return as ?? [field + '0', field];
}

function planStack(data: Rows, transform: StackTransform | WaterfallTransform, path: string) {
  const { field, groupBy = [] } = transform;
  const fields = stackFields(transform);
  const [start, end] = fields;
  const source = path + '.field';
  checkField(data, field, source);
  checkPair(data, fields, path + '.as', field);
  const keyOf = groupKeys(data, groupBy, path + '.groupBy');
  return { field, start, end, source, keyOf };
}

export function waterfallRows(data: Rows, transform: WaterfallTransform, path: string): Rows {
  const { field, start, end, source, keyOf } = planStack(data, transform, path);
  const { total } = transform;
  if (total !== undefined) {
    checkField(data, total, path + '.total');
    if (total === field) fail(path + '.total', 'must be different from the value field');
  }
  const groups = new Map<Scalar, { parts: number[]; balance: number }>();
  return data.map((row) => {
    const key = keyOf(row);
    const flag = total === undefined ? undefined : row[total];
    if (flag != null && typeof flag !== 'boolean') fail(path + '.total', 'must reference boolean values');
    const value = numeric(row[field], source);
    let group = groups.get(key);
    if (flag) return { ...row, [start]: 0, [end]: group?.balance ?? 0 };
    if (value === null) return { ...row, [start]: null, [end]: null };
    if (!group) {
      group = { parts: [], balance: 0 };
      groups.set(key, group);
    }
    const base = group.balance;
    accumulate(group.parts, value);
    group.balance = sumParts(group.parts, source);
    return { ...row, [start]: base, [end]: group.balance };
  });
}

export function stackRows(data: Rows, transform: StackTransform, path: string): Rows {
  const { field, start, end, source, keyOf } = planStack(data, transform, path);
  const totals = new Map<Scalar, { positive: number; negative: number }>();
  const result = data.map((row) => {
    const key = keyOf(row);
    const value = numeric(row[field], source);
    if (value === null) return { ...row, [start]: null, [end]: null };
    let total = totals.get(key);
    if (!total) {
      total = { positive: 0, negative: 0 };
      totals.set(key, total);
    }
    const side = value < 0 ? 'negative' : 'positive';
    const base = total[side];
    total[side] = finite(base + value, source);
    return { ...row, [start]: base, [end]: total[side] };
  });

  // 只在归一化时回看刚生成的行，直接除以最终组总量，避免百分比逐项累积的误差。
  if (transform.normalize) {
    for (let i = 0; i < result.length; i++) {
      const row = result[i];
      const value = row[end] as number | null;
      if (value === null) continue;
      const total = totals.get(keyOf(data[i]))!;
      const scale = value < 0 ? -total.negative : total.positive;
      if (!scale) continue;
      row[start] = (row[start] as number) / scale;
      row[end] = value / scale;
    }
  }
  return result;
}
