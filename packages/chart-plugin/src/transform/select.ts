import { fail } from '../internal/input-error';

import { checkField, scalar } from './shared';

import type { Rows, Scalar } from './shared';
import type { FilterTransform, LimitTransform, SortTransform } from './types';

function predicate({ op, value }: FilterTransform, path: string): (current: Scalar) => boolean {
  if (op === 'isNull' || op === 'notNull') {
    if (value !== undefined) fail(path, `must be omitted for ${op}`);
    return (current) => (current === null) === (op === 'isNull');
  }
  if (op === 'in' || op === 'notIn') {
    if (!Array.isArray(value)) fail(path, `must be an array for ${op}`);
    const set = new Set(value);
    return (current) => set.has(current) === (op === 'in');
  }
  if (value === undefined || Array.isArray(value)) fail(path, `must be a scalar for ${op}`);
  const target = scalar(value, path);
  if (op === 'eq' || op === 'ne') return (current) => (current === target) === (op === 'eq');
  if (target === null) fail(path, `must not be null for ${op}`);
  return (current) => {
    if (current === null || typeof current !== typeof target) return false;
    if (op === 'lt') return current < target;
    if (op === 'lte') return current <= target;
    if (op === 'gt') return current > target;
    return current >= target;
  };
}

export function filterRows(data: Rows, transform: FilterTransform, path: string): Rows {
  const source = path + '.field';
  checkField(data, transform.field, source);
  const keep = predicate(transform, path + '.value');
  return data.filter((row) => keep(scalar(row[transform.field], source)));
}

export function sortRows(data: Rows, { field, order }: SortTransform, path: string): Rows {
  const source = path + '.field';
  checkField(data, field, source);
  const sign = order === 'desc' ? -1 : 1;
  // 在排序前只校验一次，也覆盖单行表。稳定排序只需浅复制行数组。
  for (const row of data) scalar(row[field], source);
  return data.slice().sort((left, right) => {
    const a = (left[field] ?? null) as Scalar;
    const b = (right[field] ?? null) as Scalar;
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    // 混合列按 boolean、number、string 排序，不隐式转换类型。
    if (typeof a !== typeof b) return typeof a < typeof b ? -sign : sign;
    return a < b ? -sign : sign;
  });
}

export function limitRows(data: Rows, { count, offset = 0 }: LimitTransform, path: string): Rows {
  if (!Number.isSafeInteger(count) || count < 0) fail(path + '.count', 'must be a non-negative safe integer');
  if (!Number.isSafeInteger(offset) || offset < 0) fail(path + '.offset', 'must be a non-negative safe integer');
  return data.slice(offset, offset + count);
}
