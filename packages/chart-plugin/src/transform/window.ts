import { fail } from '../internal/input-error';

import { accumulate, checkField, checkOutput, finite, groupKeys, numeric, sumParts } from './shared';

import type { Row, Rows, Scalar } from './shared';

/** 按当前组内行序计算。缺值占据一个位置，累计和与平均值只统计有效数值。 */
export type WindowTransform = {
  readonly type: 'window';
  readonly groupBy?: readonly string[];
  readonly field: string;
  readonly as: string;
} & ({ readonly op: 'cumulativeSum'; readonly window?: never; readonly lag?: never } | { readonly op: 'movingAverage'; readonly window: number; readonly lag?: never } | { readonly op: 'changeRate'; readonly lag?: number; readonly window?: never });

function windowSize({ op, window, lag }: WindowTransform, path: string) {
  if (op !== 'movingAverage' && window !== undefined) fail(`${path}.window`, 'requires movingAverage');
  if (op !== 'changeRate' && lag !== undefined) fail(`${path}.lag`, 'requires changeRate');
  if (op === 'cumulativeSum') return 0;
  const size = op === 'movingAverage' ? window : (lag ?? 1);
  if (!Number.isSafeInteger(size) || size < 1) fail(`${path}.${op === 'movingAverage' ? 'window' : 'lag'}`, 'must be a positive safe integer');
  return size;
}

interface WindowState {
  values: (number | null)[];
  position: number;
  count: number;
  parts: number[];
}

function changeRate(value: number | null, base: number | null, path: string) {
  if (base === null || base === 0 || value === null) return null;
  if (value === base) return 0;
  // 异号的大数相减可能溢出，此时先除后减。
  const delta = value - base;
  return finite(Number.isFinite(delta) ? delta / base : value / base - 1, path);
}

export function windowRows(data: Rows, transform: WindowTransform, path: string): Row[] {
  const { op, field, groupBy = [], as } = transform;
  const size = windowSize(transform, path);
  const keyOf = groupKeys(data, groupBy, `${path}.groupBy`);
  checkField(data, field, `${path}.field`);
  checkOutput(data, as, `${path}.as`);
  const groups = new Map<Scalar, WindowState>();
  return data.map((row) => {
    const key = keyOf(row);
    let state = groups.get(key);
    if (!state) {
      state = { values: [], position: 0, count: 0, parts: [] };
      groups.set(key, state);
    }
    const value = numeric(row[field], `${path}.field`);
    // 每组的环形缓冲区随输入增长，避免按用户提供的窗口大小预分配。
    const previous = state.values[state.position] ?? null;
    if (size) {
      state.values[state.position] = value;
      state.position = (state.position + 1) % size;
    }
    if (op === 'changeRate') return { ...row, [as]: changeRate(value, previous, path + '.op') };
    if (previous !== null) {
      accumulate(state.parts, -previous);
      state.count--;
    }
    if (value !== null) {
      accumulate(state.parts, value);
      state.count++;
    }
    const sum = sumParts(state.parts, `${path}.op`);
    const result = !state.count ? null : op === 'movingAverage' ? sum / state.count : sum;
    return { ...row, [as]: result };
  });
}
