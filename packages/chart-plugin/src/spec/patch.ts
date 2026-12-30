import { fail } from '../internal/input-error';

import { parseInput } from './input';
import { chartRequestSchema } from './request';
import { chartSpecSchema, freeze, numeric, object } from './schema';

import type { Key } from '../types';
import type { ChartRequest } from './request';
import type { Schema } from './schema';
import type { ChartSpec } from './types';

const CLEARABLE = ['transform', 'plot', 'mark', 'children', 'theme', 'guides', 'coord', 'facet', 'series', 'window', 'clip'] as const;

/** 顶层字段整体替换，null 清除可选字段。行编辑按变换前的 key 匹配，仅合并一层。 */
export type ChartPatch = Partial<Pick<ChartRequest, 'data' | 'channels'>> & {
  readonly [K in (typeof CLEARABLE)[number]]?: ChartRequest[K] | null;
} & {
  readonly upsert?: ChartSpec['data'];
  readonly remove?: readonly Key[];
};

function createPatchSchema() {
  const { $schema, $defs } = chartRequestSchema;
  const properties: Record<string, Schema> = chartRequestSchema.properties;
  const fields: Record<string, Schema> = {
    data: properties.data,
    channels: properties.channels,
    upsert: { ...chartSpecSchema.properties.data, description: 'Merge or append inline rows by key before transforms.' },
    remove: { type: 'array', items: { anyOf: [{ type: 'string' }, numeric] } },
  };
  // 解析器按类型直接选择 anyOf 的分支。保持分支扁平，window 已包含 null。
  for (const field of CLEARABLE) {
    const rule = properties[field];
    const choices = rule.anyOf ?? [rule];
    fields[field] = choices.some((branch) => branch.type === 'null') ? rule : { anyOf: [...choices, { type: 'null' }] };
  }
  const present = { not: { type: 'null' } };
  return freeze({
    $schema,
    title: 'Rendx ChartPatch',
    ...object(fields),
    not: { anyOf: [{ required: ['data', 'upsert'] }, { required: ['data', 'remove'] }, { required: ['mark', 'children'], properties: { mark: present, children: present } }] },
    $defs,
  });
}

export const chartPatchSchema = /* @__PURE__ */ createPatchSchema();

function patchRows({ data, key }: ChartRequest, upsert: ChartSpec['data'] = [], remove: readonly Key[] = []) {
  if ('dataset' in data) fail('data', 'row edits require inline data');
  if (!key) fail('key', 'is required for row edits');

  const readKey = (id: unknown, source: string, i: number, seen: Set<Key> | Map<Key, unknown>) => {
    if (typeof id !== 'string' && !(typeof id === 'number' && Number.isFinite(id))) fail(`${source}[${i}].${key}`, 'must be a string or finite number');
    if (seen.has(id)) fail(`${source}[${i}].${key}`, 'must be unique');
    return id;
  };
  // 原始行键可能在过滤、聚合后才唯一，必须在此单独校验。Map 保持旧行顺序，新行按输入顺序追加。
  const rows = new Map<Key, Record<string, unknown>>();
  data.forEach((row, i) => rows.set(readKey(row[key], 'data', i, rows), row));
  const edited = new Set<Key>();
  let changed = false;
  upsert.forEach((row, i) => {
    const id = readKey(row[key], 'upsert', i, edited);
    edited.add(id);
    const previous = rows.get(id);
    if (previous && Object.keys(row).every((field) => Object.is(row[field], previous[field]))) return;
    rows.set(id, previous ? { ...previous, ...row } : row);
    changed = true;
  });
  for (const [i, id] of remove.entries()) {
    if (edited.has(id)) fail(`remove[${i}]`, 'cannot edit a key twice');
    if (!rows.delete(id)) fail(`remove[${i}]`, 'references an unknown key');
    edited.add(id);
  }
  return changed || remove.length ? [...rows.values()] : data;
}

/** 仅复制补丁。宿主在提交前用合并后的原始声明重新执行变换、引用校验与布局。 */
export function patchRequest(previous: ChartRequest, input: unknown): ChartRequest {
  return parseInput(input, chartPatchSchema, (value) => {
    const { upsert, remove, ...changes } = value as ChartPatch;
    const next = { ...previous, ...changes };
    if (changes.mark && changes.children) fail('children', 'cannot be used together with mark');
    if (changes.mark) delete next.children;
    if (changes.children) delete next.mark;
    for (const field of CLEARABLE) if (changes[field] === null) delete next[field];
    if (upsert || remove) {
      if (changes.data) fail('data', 'cannot be combined with row edits');
      next.data = patchRows(previous, upsert, remove);
    }
    return next as ChartRequest;
  });
}
