import type { ChannelSpec, ChannelDomain, Key } from '../types';

/**
 * 取一行在某个通道上的原始值。
 *
 * 这是整条管线里唯一“按字段名读数据”的地方：mark 拿到的是已经解析好的 `values`，
 * 所以换字段名只需要改编码，不需要改 mark。
 */
export function channelValue<T>(channel: Pick<ChannelSpec<T>, 'field'>, datum: T, index: number): unknown {
  const { field } = channel;
  if (typeof field === 'function') return field(datum, index);
  if (datum === null || typeof datum !== 'object') return undefined;
  return (datum as Record<string, unknown>)[field];
}

/**
 * 数值化。`Date` 取时间戳，其余交给 `Number`。
 *
 * 无效值返回 `undefined` 而不是 0：缺值点在轴上贴在原点会看起来像真实的零，
 * 而 `undefined` 一路传下去会变成 `NaN`，由 mark 决定画不画。
 */
export function toNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = value instanceof Date ? value.getTime() : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * 把任意值收成 join 用的 key。
 *
 * 只接受字符串与数字；`Date` 收成时间戳，其余转字符串——key 必须能稳定比较，
 * 对象引用不行（内容相同的新对象应当判为同一行）。
 */
export function toKey(value: unknown): Key {
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  return String(value);
}

/** 分组键不能将不同的对象都收成 "[object Object]"。函数式通道仍可返回 Date。 */
export function groupKey(value: unknown, index: number, field: unknown): Key {
  if ((typeof value === 'object' && value !== null && !(value instanceof Date)) || typeof value === 'function') {
    const path = typeof field === 'string' ? `data[${index}].${field}` : `data[${index}]`;
    throw new TypeError(`${path} must be a scalar grouping value`);
  }
  return toKey(value);
}

/**
 * 判断域的形态。
 *
 * 优先级是：显式 `type` → 已有标度的能力（有 `bandwidth` 就是类别，有 `ticks` 就是连续）
 * → 数据里是否全是有限数字。最后这条只是默认值：用数字当类别（年份、编码）时必须显式写
 * `type: 'ordinal'`，否则会被当成连续轴。
 */
export function channelType<T>(channel: ChannelSpec<T>, data: readonly T[]): 'continuous' | 'ordinal' {
  if (channel.type) return channel.type;
  const { scale } = channel;
  if (scale && typeof scale !== 'function') {
    if (typeof scale.bandwidth === 'function') return 'ordinal';
    if (typeof scale.ticks === 'function') return 'continuous';
  }
  for (let i = 0; i < data.length; i += 1) {
    const value = channelValue(channel, data[i], i);
    if (value === null || value === undefined || value === '') continue;
    if (toNumber(value) === undefined) return 'ordinal';
  }
  return 'continuous';
}

/**
 * 一个通道在一批数据上的域。没有任何有效值时返回 `undefined`——调用方据此跳过这支标度，
 * 而不是拿 `[0, 1]` 蒙一个域出来。
 */
export function channelDomain<T>(channel: ChannelSpec<T>, data: readonly T[]): ChannelDomain | undefined {
  if (data.length === 0) return undefined;

  if (channelType(channel, data) === 'ordinal') {
    const seen = new Set<Key>();
    const keys: Key[] = [];
    for (let i = 0; i < data.length; i += 1) {
      const value = channelValue(channel, data[i], i);
      if (value === null || value === undefined) continue;
      const key = toKey(value);
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    return keys.length === 0 ? undefined : { type: 'ordinal', keys };
  }

  let min = Infinity;
  let max = -Infinity;
  let count = 0;
  for (let i = 0; i < data.length; i += 1) {
    const n = toNumber(channelValue(channel, data[i], i));
    if (n === undefined) continue;
    if (n < min) min = n;
    if (n > max) max = n;
    count += 1;
  }
  if (count === 0) return undefined;
  // 基线也算进域：柱状图的 0 必须落在域内，否则柱底会跑到 plot 外
  const baseline = channel.baseline;
  if (baseline !== undefined && Number.isFinite(baseline)) {
    if (baseline < min) min = baseline;
    if (baseline > max) max = baseline;
  }
  return { type: 'continuous', min, max, count };
}

/**
 * 合并多个域。
 *
 * 类型冲突时以类别为准：字符串放不进线性域，而数字放在类别域里至少还能画出来。
 * 合并结果保持 key 的首次出现顺序——轴上的刻度顺序就是它。
 */
export function unionDomain(domains: readonly (ChannelDomain | undefined)[]): ChannelDomain | undefined {
  let min = Infinity;
  let max = -Infinity;
  let count = 0;
  let keys: Key[] | null = null;
  const seen = new Set<Key>();

  for (const domain of domains) {
    if (!domain) continue;
    if (domain.type === 'ordinal') {
      keys ??= [];
      for (const key of domain.keys) {
        if (seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
      }
      continue;
    }
    if (domain.min < min) min = domain.min;
    if (domain.max > max) max = domain.max;
    count += domain.count;
  }

  if (keys) return { type: 'ordinal', keys };
  if (count === 0) return undefined;
  return { type: 'continuous', min, max, count };
}

/** 连续域取端点。退化域（只有一个值）会得到相同的两端，由标度负责居中。 */
export function domainRange(domain: ChannelDomain | undefined): readonly [number, number] {
  if (!domain) return [0, 1];
  if (domain.type === 'ordinal') return [0, Math.max(1, domain.keys.length - 1)];
  return [domain.min, domain.max];
}

/** 类别域取 key 列表；连续域返回空数组（调用方应先用 `channelType` 判断）。 */
export function domainKeys(domain: ChannelDomain | undefined): readonly Key[] {
  return domain && domain.type === 'ordinal' ? domain.keys : [];
}
