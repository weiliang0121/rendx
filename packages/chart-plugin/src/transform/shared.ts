import { toNumber } from '../channel/channel';
import { fail } from '../internal/input-error';
import { propertyName } from '../spec/schema';

export type Row = Record<string, unknown>;
export type Rows = readonly Row[];
export type Scalar = string | number | boolean | null;

export const MAX_CELLS = 5_000_000;

export function checkCells(count: number, path: string) {
  if (count > MAX_CELLS) fail(path, `must produce at most ${MAX_CELLS} cells`);
}

const namePattern = /* @__PURE__ */ new RegExp(propertyName.pattern + '\\s*\\S');

// 直接调用变换函数和 pivot 动态产生的列名也必须符合 ChartSpec 的字段约束。
export function checkName(field: string, path: string) {
  if (typeof field !== 'string' || !namePattern.test(field)) fail(path, 'must be a non-blank, non-reserved field name');
}

function hasField(data: Rows, field: string) {
  return data.some((row) => Object.prototype.hasOwnProperty.call(row, field));
}

export function checkField(data: Rows, field: string, path: string) {
  checkName(field, path);
  if (data.length && !hasField(data, field)) fail(path, `references an unknown field "${field}"`);
}

export function checkOutput(data: Rows, field: string, path: string) {
  checkName(field, path);
  if (hasField(data, field)) fail(path, `must not overwrite the existing field "${field}"`);
}

export function finite(value: number, path: string): number {
  if (!Number.isFinite(value)) fail(path, 'must produce a finite number');
  return value;
}

export function scalar(value: unknown, path: string): Scalar {
  if (value == null) return null;
  if (typeof value === 'number') return finite(value, path);
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  fail(path, 'must reference scalar values');
}

export function numeric(value: unknown, path: string): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'string' || typeof value === 'number' ? toNumber(value) : undefined;
  if (n === undefined) fail(path, 'must reference numeric values');
  return n;
}

// Neumaier 补偿求和。大数相消或移出窗口时仍保留被舍入的小量。
export function add(state: { sum: number; correction: number }, value: number) {
  const { sum } = state;
  const next = sum + value;
  state.correction += Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
  state.sum = next;
}

// 按量级从小到大保留互不重叠的浮点分量。单个补偿值也会吞掉更小的数，
// 逐项拆出舍入误差才能在大数离窗后恢复它们。分量数受双精度指数范围限制。
export function accumulate(parts: number[], value: number) {
  const state = { sum: value, correction: 0 };
  let write = 0;
  for (const part of parts) {
    add(state, part);
    if (state.correction) parts[write++] = state.correction;
    state.correction = 0;
  }
  parts[write] = state.sum;
  parts.length = write + 1;
}

export function sumParts(parts: number[], path: string) {
  return finite(
    parts.reduce((a, b) => a + b, 0),
    path,
  );
}

/** 单列直接用原始标量，多列编码为 JSON 元组，避免分隔符和不同标量类型相撞。 */
export function groupKeys(data: Rows, groupBy: readonly string[], path: string): (row: Row) => Scalar {
  const seen = new Set<string>();
  const paths = groupBy.map((field, i) => {
    const item = `${path}[${i}]`;
    checkField(data, field, item);
    if (seen.has(field)) fail(item, 'must be a unique grouping field');
    seen.add(field);
    return item;
  });
  if (!groupBy.length) return () => null;
  if (groupBy.length === 1) return (row) => scalar(row[groupBy[0]], paths[0]);
  return (row) => JSON.stringify(groupBy.map((field, i) => scalar(row[field], paths[i])));
}

/** 堆叠和瀑布图的终点可以替换原数值列。 */
export function checkPair(data: Rows, [start, end]: readonly [string, string], path: string, replace?: string) {
  checkOutput(data, start, path + '[0]');
  if (start === end) fail(path + '[1]', 'must be different from the first output field');
  if (end !== replace) checkOutput(data, end, path + '[1]');
}
