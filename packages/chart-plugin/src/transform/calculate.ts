import { fail } from '../internal/input-error';

import { checkField, checkOutput, checkPair, finite, numeric } from './shared';

import type { Row, Rows } from './shared';
import type { BinTransform, DeriveTransform } from './types';

function operand(data: Rows, field: string | number, path: string) {
  if (typeof field === 'number') {
    finite(field, path);
    return () => field;
  }
  checkField(data, field, path);
  return (row: Row) => numeric(row[field], path);
}

export function deriveRows(data: Rows, transform: DeriveTransform, path: string): Rows {
  const { op, as } = transform;
  const left = operand(data, transform.left, path + '.left');
  const right = operand(data, transform.right, path + '.right');
  checkOutput(data, as, path + '.as');
  function calculate(a: number | null, b: number | null) {
    if (a === null || b === null || (op === 'divide' && b === 0)) return null;
    const value = op === 'add' ? a + b : op === 'subtract' ? a - b : op === 'multiply' ? a * b : a / b;
    return finite(value, path + '.op');
  }
  return data.map((row) => ({ ...row, [as]: calculate(left(row), right(row)) }));
}

function decimalPlaces(value: number) {
  const [digits, exponent] = String(value).split('e');
  return (digits.split('.')[1]?.length ?? 0) - Number(exponent ?? 0);
}

// 用十进制整数计算常用小数的边界，保证相邻区间共用同一个端点。
function createBoundary(step: number, anchor: number) {
  const scale = 10 ** Math.max(0, decimalPlaces(step), decimalPlaces(anchor));
  const width = Math.round(step * scale);
  const origin = Math.round(anchor * scale);
  if (scale !== 1 && Number.isSafeInteger(width) && Number.isSafeInteger(origin) && width / scale === step && origin / scale === anchor) {
    return (index: number) => (origin + index * width) / scale;
  }
  return (index: number) => anchor + index * step;
}

export function binRows(data: Rows, { field, step, anchor = 0, as = [field + '0', field + '1'] }: BinTransform, path: string): Rows {
  const source = path + '.field';
  checkField(data, field, source);
  checkPair(data, as, path + '.as');
  if (!Number.isFinite(step) || step <= 0) fail(path + '.step', 'must be positive and finite');
  finite(anchor, path + '.anchor');
  const [start, end] = as;
  const boundary = createBoundary(step, anchor);
  return data.map((row) => {
    const value = numeric(row[field], source);
    if (value === null) return { ...row, [start]: null, [end]: null };
    const index = Math.floor((value - anchor) / step);
    let lo = boundary(index);
    let hi = boundary(index + 1);
    // 除法或减法可能把边界点移到相邻区间，例如 0.3 / 0.1 略小于 3。
    if (value >= hi) {
      lo = hi;
      hi = boundary(index + 2);
    } else if (value < lo) {
      hi = lo;
      lo = boundary(index - 1);
    }
    if (!(Number.isFinite(lo) && Number.isFinite(hi) && lo <= value && value < hi)) fail(path + '.step', 'must produce finite, distinct bin boundaries');
    return { ...row, [start]: lo, [end]: hi };
  });
}
