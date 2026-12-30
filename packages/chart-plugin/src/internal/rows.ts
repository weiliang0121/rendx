import { channelValue, groupKey, toKey, toNumber } from '../channel/channel';
import { indexByValue, lowerBound, windowIndices } from '../channel/window';

import type { SortedIndex, WindowRange } from '../channel/window';
import type { ChartPluginOptions, ChartWindowOptions } from '../options';
import type { ChannelSpec, Key, MarkRow, Scale } from '../types';
import type { MarkCell, MarkSpecEntry } from './state';

/** 没有系列通道时，整张图算一个系列 */
const ALL_SERIES = '__all__';
const INDEX_KEY = (_datum: unknown, index: number) => index;

type Field<T> = ChannelSpec<T>['field'];

interface SeriesIndex<T> {
  readonly sorted: SortedIndex;
  readonly field: Field<T> | undefined;
  readonly panels: ReadonlyMap<Key, string> | null;
  /** 面板 → 系列 → 该系列各行在全图 x 升序索引中的位置。 */
  readonly positions: Map<string | null, Map<Key, number[]>>;
}

interface SeriesChannels<T> {
  readonly merged: Record<string, ChannelSpec<T>>;
  readonly series: string;
  readonly x: Scale | undefined;
  readonly graphX: Scale | undefined;
  readonly graphField: Field<T> | undefined;
}

/** 保留原表下标。绘制、命中和系列分组按同一套字段函数取值。 */
export function channelValues<T>(datum: T, index: number, merged: Record<string, ChannelSpec<T>>): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const name in merged) values[name] = channelValue(merged[name], datum, index);
  return values;
}

/** 维护行身份、横轴索引和窗口。图级横轴筛选候选行，子层横轴决定组内连线顺序。 */
export class ChartRows<T> {
  #data: readonly T[];
  #key: (datum: T, index: number) => Key;
  #version = 0;
  #rowVersion = -1;

  readonly order: Key[] = [];
  /** 按原下标保存同步时的行引用。默认键就是下标，仅自定义键需要反查表。 */
  readonly snapshot: T[] = [];
  private _indices: Map<Key, number> | null = null;

  window: ChartWindowOptions | null;
  windowRange: WindowRange | null = null;
  #sorted: { dataVersion: number; field: Field<T>; index: SortedIndex } | null = null;
  #padding: { sorted: SortedIndex; inner: WindowRange; pad: number } | null = null;
  #seriesIndices: WeakMap<MarkSpecEntry<T>, SeriesIndex<T>> | null = null;
  #categories: { dataVersion: number; field: Field<T>; rows: Map<Key, Key[]> } | null = null;
  readonly #categoryRanks = new WeakMap<Scale, Map<Key, number>>();

  constructor(options: Pick<ChartPluginOptions<T>, 'data' | 'key' | 'window'>) {
    this.#data = options.data ?? [];
    this.#key = options.key ?? INDEX_KEY;
    this.window = options.window ?? null;
  }

  get version() {
    return this.#version;
  }

  get data() {
    return this.#data;
  }

  setData(data: readonly T[]) {
    if (data === this.#data) return;
    this.#data = data;
    this.#version += 1;
  }

  setKey(key: (datum: T, index: number) => Key) {
    this.#key = key;
    this.#version += 1;
  }

  keyAt(index: number): Key {
    return this.#key(this.#data[index], index);
  }

  indexOf(key: Key): number | undefined {
    if (this._indices) return this._indices.get(key);
    return typeof key === 'number' && Number.isInteger(key) && key >= 0 && key < this.order.length ? key : undefined;
  }

  /** 数据 → 有序 key、下标、行。重复 key 保留首次出现（与 join 的策略一致）。 */
  sync() {
    if (this.#rowVersion === this.#version) return;
    this.#seriesIndices = null;
    this.order.length = 0;
    this.snapshot.length = 0;
    this._indices = this.#key === INDEX_KEY ? null : new Map();
    const data = this.#data;
    for (let i = 0; i < data.length; i += 1) {
      let key: Key = i;
      if (this._indices) {
        key = this.#key(data[i], i);
        if (this._indices.has(key)) continue;
        this._indices.set(key, i);
      }
      this.snapshot[i] = data[i];
      this.order.push(key);
    }
    this.#rowVersion = this.#version;
  }

  /** 第二遍的前半：把窗口换算成要画哪些 key。 */
  visibleKeys(x: Scale | undefined, channel: ChannelSpec<T> | undefined): readonly Key[] {
    const config = this.window;
    this.#padding = null;
    // 恒等标度的 [0, 1] 是接口占位值，不能用来筛选像素坐标。
    if (!config || !x || x.kind === 'identity') {
      this.windowRange = null;
      return this.order;
    }

    const field = channel?.field ?? 'x';
    // domain 决定类别的可见性和顺序，每个类别下保留所有独立行键。
    if (typeof x.bandwidth === 'function') {
      const rows = this.#rowsByCategory(field);
      const keys: Key[] = [];
      for (const category of this.#categoryOrder(x).keys()) {
        const bucket = rows.get(category);
        if (bucket) for (const key of bucket) keys.push(key);
      }
      this.windowRange = { start: 0, end: keys.length };
      return keys;
    }

    const domain = x.domain;
    if (domain.length < 2) {
      this.windowRange = null;
      return this.order;
    }

    const sorted = this.#sortedByX(field);
    const bounds = [Number(domain[0]), Number(domain[1])] as const;
    const range = windowIndices(sorted.values, bounds, config);
    this.windowRange = range;
    if (config.pad && config.pad > 0 && (range.start > 0 || range.end < sorted.order.length)) {
      const inner = windowIndices(sorted.values, bounds, { overscan: config.overscan });
      this.#padding = { sorted, inner, pad: config.pad };
    }
    const keys: Key[] = [];
    for (let i = range.start; i < range.end; i += 1) keys.push(this.order[sorted.order[i]]);
    return keys;
  }

  /** 只扩展系列的候选行。overscan 和逐行 mark 仍用图级窗口，补边从 overscan 的两端算起。 */
  padSeries(visible: readonly Key[], cell: MarkCell<T>, spec: ChannelSpec<T> | undefined, panels: ReadonlyMap<Key, string> | null) {
    const range = this.windowRange;
    if (!this.#padding || !range || (!spec && !panels)) return visible;
    const { sorted, inner, pad } = this.#padding;
    const groups = this.#seriesPositions(cell.decl, spec, sorted, panels).get(cell.panel);
    if (!groups) return visible;

    const left: number[] = [];
    const right: number[] = [];
    for (const positions of groups.values()) {
      // 窗内没有行但两侧都有点时，这个系列仍有跨窗线段。不能跳过 y 缺值的邻行。
      if (positions[0] >= inner.end || positions[positions.length - 1] < inner.start) continue;
      const start = lowerBound(positions, inner.start);
      const end = lowerBound(positions, inner.end);
      for (let i = Math.max(0, start - pad); i < start; i++) if (positions[i] < range.start) left.push(positions[i]);
      for (let i = end; i < Math.min(end + pad, positions.length); i++) if (positions[i] >= range.end) right.push(positions[i]);
    }
    if (!left.length && !right.length) return visible;
    // 只排序额外的邻行。相同 x 的输入次序与不设窗口时一致。
    const keys = (positions: number[]) => positions.sort((a, b) => a - b).map((i) => this.order[sorted.order[i]]);
    return [...keys(left), ...visible, ...keys(right)];
  }

  #seriesPositions(decl: MarkSpecEntry<T>, spec: ChannelSpec<T> | undefined, sorted: SortedIndex, panels: ReadonlyMap<Key, string> | null) {
    this.#seriesIndices ??= new WeakMap();
    const cached = this.#seriesIndices.get(decl);
    const field = spec?.field;
    if (cached && cached.sorted === sorted && cached.field === field && cached.panels === panels) return cached.positions;
    const positions: SeriesIndex<T>['positions'] = new Map();
    for (let i = 0; i < sorted.order.length; i++) {
      const key = this.order[sorted.order[i]];
      const panel = panels ? panels.get(key) : null;
      if (panel === undefined) continue;
      let groups = positions.get(panel);
      if (!groups) {
        groups = new Map();
        positions.set(panel, groups);
      }
      const index = this.indexOf(key)!;
      const series = spec ? groupKey(channelValue(spec, this.#data[index], index), index, field) : ALL_SERIES;
      const group = groups.get(series);
      if (group) group.push(i);
      else groups.set(series, [i]);
    }
    this.#seriesIndices.set(decl, { sorted, field, panels, positions });
    return positions;
  }

  /** 窗口与系列共用同一个类别顺序。重复类别按 bandScale.map 的最后一次位置取一次。 */
  #categoryOrder(scale: Scale) {
    const cached = this.#categoryRanks.get(scale);
    if (cached) return cached;
    const rank = new Map<Key, number>();
    for (const [index, key] of (scale.domain as readonly Key[]).entries()) {
      rank.delete(key);
      rank.set(key, index);
    }
    this.#categoryRanks.set(scale, rank);
    return rank;
  }

  /** 只换窗口时沿用类别索引，不再对屏外的行求值。 */
  #rowsByCategory(field: Field<T>) {
    const spec = { field };
    const cache = this.#categories;
    if (cache && cache.dataVersion === this.#version && cache.field === field) return cache.rows;
    const rows = new Map<Key, Key[]>();
    for (const key of this.order) {
      const index = this.indexOf(key)!;
      const datum = this.snapshot[index];
      if (datum === undefined) continue;
      const value = channelValue(spec, datum, index);
      if (value === null || value === undefined) continue;
      const category = toKey(value);
      const bucket = rows.get(category);
      if (bucket) bucket.push(key);
      else rows.set(category, [key]);
    }
    this.#categories = { dataVersion: this.#version, field, rows };
    return rows;
  }

  /** x 通道值的升序索引：输入有序时只扫一遍，乱序才排序 */
  #sortedByX(field: Field<T>): SortedIndex {
    const cache = this.#sorted;
    if (cache && cache.dataVersion === this.#version && cache.field === field) return cache.index;

    const spec = { field };
    const index = indexByValue(this.order, (key) => {
      const i = this.indexOf(key)!;
      const datum = this.snapshot[i];
      if (datum === undefined) return undefined;
      return toNumber(channelValue(spec, datum, i));
    });
    this.#sorted = { dataVersion: this.#version, field, index };
    return index;
  }

  /** 按系列分组，组内按该子层实际使用的 x 轴顺序连线。 */
  groupRows(visible: readonly Key[], { merged, series, x, graphX, graphField }: SeriesChannels<T>): Map<Key, MarkRow<T>[]> {
    const groups = new Map<Key, MarkRow<T>[]>();
    const spec = merged[series];
    const ordinal = typeof x?.bandwidth === 'function';
    const sharedField = merged.x?.field === graphField;
    const sharedNumericOrder = !ordinal && sharedField && graphX && !graphX.bandwidth;
    const ordered = sharedNumericOrder && !this.windowRange ? this.#inXOrder(visible, graphField ?? 'x') : visible;

    for (const key of ordered) {
      const index = this.indexOf(key)!;
      const datum = this.snapshot[index];
      if (datum === undefined) continue;
      const values = channelValues(datum, index, merged);
      const seriesKey = spec ? groupKey(values[series], index, spec.field) : ALL_SERIES;
      let bucket = groups.get(seriesKey);
      if (!bucket) {
        bucket = [];
        groups.set(seriesKey, bucket);
      }
      bucket.push({ key, datum, index, values });
    }

    // 图级类别窗口已按域顺序取行。未开窗口或子层另有横轴时，按实际域排序。
    if (ordinal && !(this.window && sharedField && x === graphX)) {
      const rank = this.#categoryOrder(x);
      const position = (row: MarkRow<T>) => (row.values.x == null ? undefined : rank.get(toKey(row.values.x)));
      const compare = (a: MarkRow<T>, b: MarkRow<T>) => position(a)! - position(b)! || a.index - b.index;
      // 缺失或域外的 x 是断点。只在连续段内排序，避免把断点移到末尾后连出假线。
      for (const rows of groups.values()) {
        let start = 0;
        for (let end = 0; end <= rows.length; end++) {
          if (end < rows.length && position(rows[end]) !== undefined) continue;
          if (start === 0 && end === rows.length) rows.sort(compare);
          else if (end - start > 1) {
            const segment = rows.slice(start, end).sort(compare);
            for (let i = 0; i < segment.length; i++) rows[start + i] = segment[i];
          }
          start = end + 1;
        }
      }
    } else if (x && !ordinal && !sharedNumericOrder) {
      const position = (row: MarkRow<T>) => toNumber(row.values.x) ?? Infinity;
      for (const rows of groups.values()) rows.sort((a, b) => position(a) - position(b) || a.index - b.index);
    }
    return groups;
  }

  /** 连续横轴未开窗口时，按全量索引重排可见 key。 */
  #inXOrder(visible: readonly Key[], field: Field<T>): readonly Key[] {
    const sorted = this.#sortedByX(field);
    // 升序时序数据已按目标顺序排列。缺失 x 时仍需将断点移到末尾。
    if (visible === this.order && sorted.sorted && sorted.order.length === visible.length) return visible;
    const wanted = new Set(visible);
    const out: Key[] = [];
    for (const i of sorted.order) {
      const key = this.order[i];
      if (wanted.delete(key)) out.push(key);
    }
    // x 缺值的行不在排序索引里，按原顺序补在末尾，不让它们静默消失
    if (wanted.size > 0) {
      for (const key of visible) if (wanted.delete(key)) out.push(key);
    }
    return out;
  }

  clear() {
    this.#rowVersion = -1;
    this.windowRange = null;
    this.snapshot.length = 0;
    this._indices = null;
    this.order.length = 0;
    this.#categories = null;
    this.#sorted = null;
    this.#padding = null;
    this.#seriesIndices = null;
  }
}
