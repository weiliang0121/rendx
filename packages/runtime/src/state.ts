// 仅复用本模块已复制并递归冻结的子树，不能信任调用方的浅冻结对象。
const snapshots = new WeakSet<object>();

function copy(value: unknown, copies: WeakMap<object, object | null>): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return value;
  if (typeof value !== 'object') throw new TypeError('Expected JSON data');
  if (snapshots.has(value)) return value;
  const existing = copies.get(value);
  if (existing === null) throw new TypeError('Expected acyclic JSON data');
  if (existing) return existing;
  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (!array && proto !== null && Object.getPrototypeOf(proto) !== null) throw new TypeError('Expected a plain object');
  if (Object.getOwnPropertySymbols(value).length) throw new TypeError('Unexpected symbol key');

  // null 表示仍在访问的父节点。重复引用已完成的子树时只复制一次。
  copies.set(value, null);
  const keys = Object.keys(value);
  if (array && keys.length !== value.length) throw new TypeError('Expected a dense array');
  const entries: [string, unknown][] = [];
  for (const [index, key] of keys.entries()) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field || !('value' in field) || (array && key !== String(index))) throw new TypeError('Expected a data field');
    if (!array && field.value === undefined) continue;
    entries.push([key, copy(field.value, copies)]);
  }
  // fromEntries 将 __proto__ 作为普通数据键保留。
  const result = Object.freeze(array ? entries.map(([, child]) => child) : Object.fromEntries(entries));
  copies.set(value, result);
  snapshots.add(result);
  return result;
}

export function snapshotState<T>(value: T): T {
  return copy(value, new WeakMap()) as T;
}
