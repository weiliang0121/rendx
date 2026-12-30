import { channelDomain, channelValue } from '../channel/channel';

import type { ChartPluginOptions } from '../options';
import type { ChannelDomain, ChannelSpec, Key, PlotRect, Scale } from '../types';
import type { FacetLayout } from './facets';
import type { ChartRows } from './rows';
import type { MarkCell, MarkSpecEntry, ResolvedChannels } from './state';

/** 还没有坐标系时用的空 plot：只让标度工厂拿到一个形状，不会真画 */
const DRAWABLE: PlotRect = { x: 0, y: 0, width: 0, height: 0 };

type ChannelOptions<T> = Pick<ChartPluginOptions<T>, 'encoding' | 'channels' | 'scales'>;

interface CachedDomain<T> {
  readonly field: ChannelSpec<T>['field'];
  readonly type: ChannelSpec<T>['type'];
  readonly baseline: number | undefined;
  readonly domain: ChannelDomain;
}

/** 图级和子层都按 encoding、channels、scales 的顺序叠加，后者覆盖前者。 */
function mergeChannels<T>(base: Record<string, ChannelSpec<T>>, { encoding, channels, scales }: ChannelOptions<T>) {
  const merged = { ...base };
  for (const [name, field] of Object.entries(encoding ?? {})) merged[name] = { ...merged[name], field };
  for (const [name, channel] of Object.entries(channels ?? {})) merged[name] = { ...merged[name], ...channel };
  for (const [name, scale] of Object.entries(scales ?? {})) merged[name] = { ...(merged[name] ?? { field: name }), scale };
  return merged;
}

/** 按图、面板与子层解析通道。标度依赖绘图区，聚合域只依赖数据、字段与分组方式。 */
export class ChannelResolver<T> {
  readonly #rows: ChartRows<T>;
  readonly #layout: FacetLayout<T>;
  readonly #options: ChannelOptions<T>;
  #merged: Record<string, ChannelSpec<T>>;
  #configVersion = 0;
  #series: string;
  #resolved: ResolvedChannels | null = null;
  readonly #panelResolved = new Map<string, ResolvedChannels>();
  #domainVersion = -1;
  // 图级域和每个子层的域分开保存。移除子层后不再保留其字段函数与域。
  #domains = new WeakMap<ChannelResolver<T> | MarkSpecEntry<T>, Map<string, CachedDomain<T>>>();

  constructor(rows: ChartRows<T>, layout: FacetLayout<T>, { encoding, channels, scales, series }: ChannelOptions<T> & { series?: string }) {
    this.#rows = rows;
    this.#layout = layout;
    this.#options = { encoding: encoding ?? {}, channels, scales };
    this.#series = series || 'series';
    this.#merged = mergeChannels({}, this.#options);
  }

  get version() {
    return this.#configVersion;
  }

  get merged() {
    return this.#merged;
  }

  get series() {
    return this.#series;
  }

  set series(name: string) {
    this.#series = name;
    this.#configVersion += 1;
  }

  configure(options: ChannelOptions<T>) {
    Object.assign(this.#options, options);
    this.#merged = mergeChannels({}, this.#options);
    this.#configVersion += 1;
  }

  /** 分组字段改变后，同名面板也可能指向不同的行。仅改变绘图区时保留域。 */
  invalidateLayout(regrouped = false) {
    this.#configVersion += 1;
    this.#panelResolved.clear();
    if (regrouped) this.#domains = new WeakMap();
  }

  clear() {
    this.#resolved = null;
    this.#panelResolved.clear();
    this.#domains = new WeakMap();
  }

  /** 未覆盖通道的子层共享整张图的通道表。 */
  mergedFor(decl: MarkSpecEntry<T>) {
    const { spec, merged } = decl;
    if (!spec.encoding && !spec.channels && !spec.scales) return this.#merged;
    if (merged?.version === this.#configVersion) return merged.channels;
    const channels = mergeChannels(this.#merged, spec);
    decl.merged = { version: this.#configVersion, channels };
    return channels;
  }

  encodingOf(decl: MarkSpecEntry<T>): Readonly<Record<string, string>> {
    const encoding = this.#options.encoding ?? {};
    return decl.spec.encoding ? { ...encoding, ...decl.spec.encoding } : encoding;
  }

  /** 绘制和命中按子层实际使用的系列字段补边。 */
  seriesKeys(cell: MarkCell<T>, visible: readonly Key[]) {
    const spec = this.mergedFor(cell.decl)[cell.decl.spec.series ?? this.#series];
    return this.#rows.padSeries(visible, cell, spec, this.#layout.panelByKey);
  }

  #current(cache: ResolvedChannels | null | undefined): cache is ResolvedChannels {
    return cache?.dataVersion === this.#rows.version && cache.configVersion === this.#configVersion;
  }

  /** 扫描全量数据，窗口和各面板都从这份图级域出发。 */
  resolve(): ResolvedChannels {
    if (this.#current(this.#resolved)) return this.#resolved;
    this.#resolved = this.#resolveWith(this.#merged, null, this.#layout.coord?.plot ?? DRAWABLE);
    return this.#resolved;
  }

  /** shared 共享域，各面板仍按自己的绘图区创建标度。free 只聚合面板内的行。 */
  resolvePanel(panel: string | null): ResolvedChannels {
    const layout = this.#layout;
    if (!layout.facet || panel === null) return this.resolve();
    const cache = this.#panelResolved.get(panel);
    if (this.#current(cache)) return cache;
    const free = layout.facet.scales === 'free';
    const plot = layout.plotMap()?.[panel] ?? layout.coord?.plot ?? DRAWABLE;
    const next = this.#resolveWith(this.#merged, free ? panel : null, plot);
    this.#panelResolved.set(panel, next);
    return next;
  }

  /** 子层只解析自己声明的通道，其他标度与所属面板共用实例。 */
  resolveOf(cell: MarkCell<T>): ResolvedChannels {
    const merged = this.mergedFor(cell.decl);
    const base = this.resolvePanel(cell.panel);
    if (merged === this.#merged) return base;
    if (this.#current(cell.resolved)) return cell.resolved;

    const spec = cell.decl.spec;
    const owned = new Set([...Object.keys(spec.encoding ?? {}), ...Object.keys(spec.channels ?? {}), ...Object.keys(spec.scales ?? {})]);
    const panelPlot = cell.panel === null ? undefined : this.#layout.plotMap()?.[cell.panel];
    const plot = panelPlot ?? this.#layout.coord?.plot ?? DRAWABLE;
    // 覆盖通道只改变字段与标度，域的分组方式跟随图级分面配置。
    const domainPanel = this.#layout.facet?.scales === 'free' ? cell.panel : null;
    cell.resolved = this.#resolveWith(merged, domainPanel, plot, { base, owned, decl: cell.decl });
    return cell.resolved;
  }

  #resolveWith(merged: Record<string, ChannelSpec<T>>, panel: string | null, plot: PlotRect, override?: { base: ResolvedChannels; owned: Set<string>; decl: MarkSpecEntry<T> }): ResolvedChannels {
    // 一次换表可能移除任意面板。清掉上一批数据的域和标度，避免旧面板随更新累积。
    if (this.#domainVersion !== this.#rows.version) {
      this.clear();
      this.#domainVersion = this.#rows.version;
    }
    const owner = override?.decl ?? this;
    let cache = this.#domains.get(owner);
    if (!cache) {
      cache = new Map();
      this.#domains.set(owner, cache);
    }
    const scales: Record<string, Scale> = { ...override?.base.scales };
    const domains: Record<string, ChannelDomain> = { ...override?.base.domains };
    const baselines: Record<string, number> = { ...override?.base.baselines };
    for (const name of override?.owned ?? Object.keys(merged)) {
      if (override) {
        // 新通道没有有效数据时，不能留下原来的标度或基线。
        delete scales[name];
        delete domains[name];
        delete baselines[name];
      }
      const spec = merged[name];
      if (!spec) continue;
      if (spec.baseline !== undefined) baselines[name] = spec.baseline;
      const def = spec.scale;
      if (!def) continue;
      if (typeof def === 'function') {
        const domain = this.#domainOf(cache, panel, name, spec);
        if (!domain) continue;
        domains[name] = domain;
        scales[name] = def(domain, plot);
      } else {
        scales[name] = def;
      }
    }

    return { dataVersion: this.#rows.version, configVersion: this.#configVersion, scales, domains, baselines };
  }

  /** 对齐 channelDomain 的聚合输入，标度工厂和绘图区变化不影响域。 */
  #domainOf(cache: Map<string, CachedDomain<T>>, panel: string | null, name: string, spec: ChannelSpec<T>): ChannelDomain | undefined {
    // 显式域也适用于空数据，且不读写从数据聚合的缓存。
    if (spec.domain !== undefined) return spec.domain;
    const key = JSON.stringify([panel, name]);
    const cached = cache.get(key);
    const { field, type, baseline } = spec;
    if (cached && cached.field === field && cached.type === type && cached.baseline === baseline) return cached.domain;
    const indices = this.#layout.indicesOf(panel);
    const data = this.#rows.data;
    const domain = indices ? channelDomain<number>({ ...spec, field: (index) => channelValue(spec, data[index], index) }, indices) : channelDomain(spec, data);
    if (!domain) {
      cache.delete(key);
      return undefined;
    }
    cache.set(key, { field, type, baseline, domain });
    return domain;
  }
}
