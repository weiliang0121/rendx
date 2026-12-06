import type {App, Layer, Node, Plugin} from 'rendx-engine';

import {channelDomain, channelValue, toKey, toNumber} from './channel/channel';
import {Join} from './channel/join';
import {indexByValue, windowIndices} from './channel/window';
import type {JoinResult, SortedIndex, WindowRange} from './channel';
import {builtinMarks} from './mark';
import {scaleResolution} from './scale/resolution';
import type {ResolutionOptions, ScaleResolution} from './scale/resolution';
import type {AnyMarkDefinition, ChannelDomain, ChannelSpec, Coord, Key, MarkContext, MarkDefinition, MarkRow, Scale, ScaleFactory, SeriesMarkDefinition} from './types';

/** 没有系列通道时，整张图算一个系列 */
const ALL_SERIES = '__all__';

/** 超过这个数量就走 `removeChildren` 批量摘，否则逐个删（省一次全层扫描） */
const BATCH_REMOVE = 32;

/** 浏览器里取设备像素比；Node / headless 退化为 1，判定不会因为环境不同而变 */
function defaultDpr(): number {
  const value = (globalThis as {devicePixelRatio?: number}).devicePixelRatio;
  return typeof value === 'number' && value > 0 ? value : 1;
}

/** 图层名：三个都低于 selection 的 zIndex 10，选中框永远压在图上 */
export const CHART_LAYERS = {
  marks: 'chart:marks',
  labels: 'chart:labels',
  guides: 'chart:guides',
} as const;

export interface ChartWindowOptions {
  /** 两侧各多留几行；会画到 plot 之外，等裁剪就位才有意义，默认 0 */
  readonly overscan?: number;
  /** 折线 / 面积在窗口边界多带的邻点，默认 0 */
  readonly pad?: number;
}

export interface ChartPluginOptions<T = Record<string, unknown>> {
  /** 初始数据 */
  data?: readonly T[];
  /** 行身份，默认按数组下标；内容相同的新对象应得到同一个 key */
  key?: (datum: T, index: number) => Key;
  /** 通道 → 字段 + 标度（标度传工厂表示域随数据走） */
  channels?: Record<string, ChannelSpec<T>>;
  /** 旧写法：通道 → 字段名，等价于 `channels[name].field` */
  encoding?: Record<string, string>;
  /** 旧写法：通道 → 标度，等价于 `channels[name].scale` */
  scales?: Record<string, Scale | ScaleFactory>;
  /** 坐标系 */
  coord?: Coord;
  /** 额外注册的 mark 类型 */
  marks?: AnyMarkDefinition<T>[];
  /** 用哪个 mark 类型画，默认 'bar' */
  markType?: string;
  /** 系列通道名，默认 `'series'`；数据里没有这个通道时整张图算一个系列 */
  series?: string;
  /** 窗口：按 x 通道的 domain 推出要建节点的数据区间；不传就是全量 */
  window?: ChartWindowOptions | null;
  /** 节点池容量等预算；数字留到按场景标定，这里只留机制 */
  performance?: {maxParked?: number};
}

/**
 * 图表插件。
 *
 * 每帧三遍，顺序不能换：
 * 1. **域**：按通道扫全量数据聚合出 domain。必须用全量，否则平移时堆叠总高会变；
 * 2. **窗口**：由 x 的 domain 推出这次要建节点的区间——缩放换的就是 domain，节点数随窗口变；
 * 3. **值**：窗口内的行按通道解析原始值，交给 mark 换几何。
 *
 * 不实现 `serialize` / `deserialize`：图表的节点是数据的投影，快照要存输入而不是投影
 * （`app.toJSON()` 只收集实现了 `serialize` 的插件）。
 */
export class ChartPlugin<T = Record<string, unknown>> implements Plugin {
  name = 'chart';

  // 三层分开的目的不只是 z 序：每层的脏标记独立，改标签颜色时 marks 层不会重绘
  layers = [
    {name: CHART_LAYERS.marks, zIndex: 1},
    {name: CHART_LAYERS.labels, zIndex: 2},
    {name: CHART_LAYERS.guides, zIndex: 3},
  ];

  #marksLayer: Layer | null = null;
  #registry = new Map<string, AnyMarkDefinition<T>>();
  /** 逐行 mark 的节点：key → 节点（含池里待命的） */
  #nodes = new Map<Key, Node>();
  #join: Join<Key>;
  /** 系列 mark 的节点：系列 key → 节点。两侧互斥，切 mark 类型时清掉另一侧 */
  #seriesNodes = new Map<Key, Node>();
  #seriesJoin: Join<Key>;
  #seriesChannel = 'series';
  /** 建这批节点时用的是哪个定义；销毁必须用同一个，否则切类型后会用新定义销毁旧节点 */
  #nodeDef: AnyMarkDefinition<T> | null = null;
  #seriesDef: SeriesMarkDefinition<T> | null = null;

  #data: readonly T[] = [];
  #keyFn: (datum: T, index: number) => Key = (_datum, index) => index;
  #encoding: Record<string, string> = {};
  #channels: Record<string, ChannelSpec<T>> = {};
  #scalesIn: Record<string, Scale | ScaleFactory> = {};
  #coord: Coord | null = null;
  #markType = 'bar';
  #window: ChartWindowOptions | null = null;

  // ── 派生状态：全部按版本号失效，避免每帧重算 ──
  #merged: Record<string, ChannelSpec<T>> = {};
  #order: Key[] = [];
  #indexOf = new Map<Key, number>();
  #rows = new Map<Key, T>();
  #dataVersion = 0;
  #configVersion = 0;
  #rowVersion = -1;
  #sorted: {dataVersion: number; configVersion: number; index: SortedIndex} | null = null;
  #resolved: {dataVersion: number; configVersion: number; scales: Record<string, Scale>; domains: Record<string, ChannelDomain>; baselines: Record<string, number>} | null = null;
  #domains = new Map<string, {dataVersion: number; field: ChannelSpec<T>['field']; domain: ChannelDomain}>();
  #windowRange: WindowRange | null = null;

  constructor(options: ChartPluginOptions<T> = {}) {
    if (options.data) this.#data = options.data;
    if (options.key) this.#keyFn = options.key;
    if (options.encoding) this.#encoding = options.encoding;
    if (options.channels) this.#channels = options.channels;
    if (options.scales) this.#scalesIn = options.scales;
    if (options.coord) this.#coord = options.coord;
    if (options.markType) this.#markType = options.markType;
    if (options.window !== undefined) this.#window = options.window;
    if (options.series) this.#seriesChannel = options.series;
    this.#join = new Join<Key>({maxParked: options.performance?.maxParked});
    this.#seriesJoin = new Join<Key>({maxParked: options.performance?.maxParked});
    this.#mergeChannels();
    // 内置四种 mark 都注册上：`markType: 'line'` 不该要求调用方再传一次定义
    for (const def of builtinMarks) this.register(def as AnyMarkDefinition<T>);
    for (const def of options.marks ?? []) this.register(def);
  }

  install(app: App) {
    this.#marksLayer = app.getLayer(CHART_LAYERS.marks) ?? null;
    for (const name of Object.values(CHART_LAYERS)) {
      const layer = app.getLayer(name);
      if (!layer) continue;
      // 图表的坐标全部来自 scale / coord 映射，与 scene 矩阵无关：
      // 即便同一个 App 里装了 zoom-plugin，也不该把图缩放
      layer.independentTransform = true;
      // 只有 marks 接受指针，标签层与坐标轴层不参与命中
      if (name !== CHART_LAYERS.marks) layer.setPointerEvents(false);
    }
    this.render();
  }

  /** 注册一种 mark 类型 */
  register(def: AnyMarkDefinition<T>) {
    this.#registry.set(def.type, def);
    return this;
  }

  /** 替换数据：只换输入，节点仍按 key 复用 */
  setData(data: readonly T[]) {
    if (data === this.#data) return this;
    this.#data = data;
    this.#dataVersion += 1;
    return this;
  }

  setKey(key: (datum: T, index: number) => Key) {
    this.#keyFn = key;
    this.#dataVersion += 1;
    return this;
  }

  setEncoding(encoding: Record<string, string>) {
    this.#encoding = encoding;
    this.#configVersion += 1;
    this.#mergeChannels();
    return this;
  }

  /** 换通道配置。标度传工厂时域从数据聚合，传实例时域由调用方定死。 */
  setChannels(channels: Record<string, ChannelSpec<T>>) {
    this.#channels = channels;
    this.#configVersion += 1;
    this.#mergeChannels();
    return this;
  }

  /** 换标度。缩放就是换这里的 domain，场景矩阵不动。 */
  setScales(scales: Record<string, Scale | ScaleFactory>) {
    this.#scalesIn = scales;
    this.#configVersion += 1;
    this.#mergeChannels();
    return this;
  }

  setCoord(coord: Coord) {
    this.#coord = coord;
    this.#configVersion += 1;
    return this;
  }

  setMarkType(type: string) {
    this.#markType = type;
    return this;
  }

  /** 换系列通道名：折线/面积按这个通道分组，一个系列一个节点 */
  setSeriesChannel(name: string) {
    this.#seriesChannel = name;
    this.#configVersion += 1;
    return this;
  }

  /** 开关窗口。传 `null` 关掉就是全量绘制。 */
  setWindow(window: ChartWindowOptions | null) {
    this.#window = window;
    return this;
  }

  /** 当前存活的节点：key → 节点（含池里待命的），用于命中后的反查 */
  get nodes(): ReadonlyMap<Key, Node> {
    return this.#nodes;
  }

  /** 本次要画的 key，绘制顺序；系列 mark 下是系列 key */
  get keys(): readonly Key[] {
    const def = this.#registry.get(this.#markType);
    return def?.series ? this.#seriesJoin.keys : this.#join.keys;
  }

  /** 系列 mark 的节点：系列 key → 节点 */
  get seriesNodes(): ReadonlyMap<Key, Node> {
    return this.#seriesNodes;
  }

  /** 本次的窗口区间；没开窗口时为 `null` */
  get windowRange(): WindowRange | null {
    return this.#windowRange;
  }

  /** 最近一次 join 的完整结果，用于观察 pool / enter / exit */
  get lastJoin(): JoinResult<Key> {
    return this.#join.last;
  }

  /** 由数据聚合出来的域（只含传了工厂的通道） */
  get domains(): Readonly<Record<string, ChannelDomain>> {
    this.#syncRows();
    return this.#resolve().domains;
  }

  /** 当前生效的标度 */
  get scales(): Readonly<Record<string, Scale>> {
    this.#syncRows();
    return this.#resolve().scales;
  }

  /**
   * 当前每个位置标度在真实像素上的可表达性。
   *
   * 只报告、不改写，也不拦绘制：`level` 为 `warn` 时调用方照样可以画，
   * 窗口化与聚合同样交给调用方决定。框架只回答“这个映射在这段像素里还能不能分辨”。
   * 判定口径（`step` 决定寻址、`bandwidth` 决定成像）见 `scaleResolution`。
   */
  resolution(options: ResolutionOptions = {}): Readonly<Record<string, ScaleResolution>> {
    this.#syncRows();
    const dpr = options.dpr ?? defaultDpr();
    const out: Record<string, ScaleResolution> = {};
    for (const [name, scale] of Object.entries(this.#resolve().scales)) out[name] = scaleResolution(scale, {...options, dpr});
    return out;
  }

  /** 按 key 反查一行数据 */
  rowOf(key: Key) {
    this.#syncRows();
    return this.#rows.get(key);
  }

  /**
   * 按当前数据重算几何。
   *
   * enter / reenter / update 都走 `update`：mark 拿到的总是完整上下文，不需要自己判断三态。
   * `park` 只把节点从层上摘下来（留在 `#nodes` 里），`remove` 才真正销毁。
   */
  render() {
    const layer = this.#marksLayer;
    const def = this.#registry.get(this.#markType);
    const coord = this.#coord;
    if (!layer || !def || !coord) return this;

    this.#syncRows();
    const {scales, baselines} = this.#resolve();
    const ctx: MarkContext = {coord, scales, encoding: this.#encoding, baselines};

    const visible = this.#visibleKeys(scales);
    if (def.series) this.#renderSeries(layer, def, ctx, visible);
    else this.#renderRows(layer, def, ctx, visible);

    return this;
  }

  /** 逐行 mark：一行一个节点 */
  #renderRows(layer: Layer, def: MarkDefinition<T>, ctx: MarkContext, visible: readonly Key[]) {
    this.#clearSeries();
    // 换了 mark 类型，旧节点属于别的定义，必须用它自己的 destroy 清掉
    if (this.#nodeDef !== def) this.#clearRows();
    this.#nodeDef = def;

    const join = this.#join.compare(visible, key => this.#rows.has(key));

    this.#reap(this.#nodes, join.remove, def);
    this.#park(join.park, this.#nodes);

    for (const key of join.keys) {
      const datum = this.#rows.get(key) as T;
      const index = this.#indexOf.get(key) ?? 0;
      let node = this.#nodes.get(key);
      if (!node) {
        node = def.create();
        node.setName(`mark-${String(key)}`);
        if (def.traits?.pickable === false) node.setPointerEvents(false);
        this.#nodes.set(key, node);
      }
      // 池里回来的节点没有父节点，重新挂上去；已经在层上的不要再 add（会重复入 children）
      if (!node.parent) layer.add(node);
      const row: MarkRow<T> = {key, datum, index, values: this.#valuesOf(datum, index)};
      def.update(node, row, ctx);
    }
  }

  /** 系列 mark：一个系列一个节点，一次拿到整组行 */
  #renderSeries(layer: Layer, def: SeriesMarkDefinition<T>, ctx: MarkContext, visible: readonly Key[]) {
    this.#clearRows();
    if (this.#seriesDef !== def) this.#clearSeries();
    this.#seriesDef = def;

    const groups = this.#groupRows(visible);
    const join = this.#seriesJoin.compare([...groups.keys()], key => groups.has(key));

    this.#reap(this.#seriesNodes, join.remove, def);
    this.#park(join.park, this.#seriesNodes);

    for (const key of join.keys) {
      let node = this.#seriesNodes.get(key);
      if (!node) {
        node = def.create();
        node.setName(`series-${String(key)}`);
        if (def.traits?.pickable === false) node.setPointerEvents(false);
        this.#seriesNodes.set(key, node);
      }
      if (!node.parent) layer.add(node);
      def.update(node, groups.get(key) as MarkRow<T>[], ctx);
    }
  }

  /**
   * 把窗口内的行按系列分组，组内保证 x 升序。
   *
   * 顺序不能交给调用方：折线按数据顺序画会来回折，而“数据恰好已经排好”不能当作假设。
   * 类别轴不排序——类别的顺序就是轴上的顺序，它来自 domain，不是数值大小。
   */
  #groupRows(visible: readonly Key[]): Map<Key, MarkRow<T>[]> {
    const groups = new Map<Key, MarkRow<T>[]>();
    const spec = this.#merged[this.#seriesChannel];

    for (const key of this.#inXOrder(visible)) {
      const datum = this.#rows.get(key);
      if (datum === undefined) continue;
      const index = this.#indexOf.get(key) ?? 0;
      const seriesKey = spec ? toKey(channelValue(spec, datum, index)) : ALL_SERIES;
      let bucket = groups.get(seriesKey);
      if (!bucket) {
        bucket = [];
        groups.set(seriesKey, bucket);
      }
      bucket.push({key, datum, index, values: this.#valuesOf(datum, index)});
    }

    return groups;
  }

  /** 按 x 升序重排可见 key；类别轴原样返回 */
  #inXOrder(visible: readonly Key[]): readonly Key[] {
    const x = this.#resolve().scales.x;
    if (!x || typeof x.bandwidth === 'function') return visible;

    const sorted = this.#sortedByX();
    const wanted = new Set(visible);
    const out: Key[] = [];
    for (const i of sorted.order) {
      const key = this.#order[i];
      if (wanted.delete(key)) out.push(key);
    }
    // x 缺值的行不在排序索引里，按原顺序补在末尾，不让它们静默消失
    if (wanted.size > 0) {
      for (const key of visible) if (wanted.delete(key)) out.push(key);
    }
    return out;
  }

  /** 销毁一批节点（并从 key 表里删掉）；批量走一次 `removeChildren` */
  #reap(map: Map<Key, Node>, keys: readonly Key[], def: AnyMarkDefinition<T> | null) {
    if (keys.length === 0) return;
    const nodes: Node[] = [];
    for (const key of keys) {
      const node = map.get(key);
      if (!node) continue;
      def?.destroy?.(node);
      nodes.push(node);
      map.delete(key);
    }
    this.#detach(nodes);
  }

  /** 出窗：从层上摘下来但留在池里，下次回来直接复用 */
  #park(keys: readonly Key[], map: Map<Key, Node>) {
    if (keys.length === 0) return;
    const nodes: Node[] = [];
    for (const key of keys) {
      const node = map.get(key);
      if (node) nodes.push(node);
    }
    this.#detach(nodes);
  }

  /**
   * 把一批节点从 marks 层上摘下来。
   *
   * 逐个 `remove()` 是 O(n²)（`Graphics.remove` 用 `indexOf` 找位置）：数据从一万行
   * 掉到几十行时，这一项会盖过全部几何计算。节点多时改用一次 `removeChildren()`，
   * 把留下的重新挂回去——同样是 O(n)，常数小两个数量级。
   */
  #detach(nodes: readonly Node[]) {
    const layer = this.#marksLayer;
    if (!layer || nodes.length === 0) return;

    const onLayer = nodes.filter(node => node.parent === layer).length;
    if (onLayer === 0) return;

    if (onLayer < BATCH_REMOVE) {
      for (const node of nodes) if (node.parent === layer) layer.remove(node);
      return;
    }

    const doomed = new Set<Node>(nodes);
    const keep = layer.children.filter(child => !doomed.has(child as Node)) as Node[];
    // 层上有来路不明的节点时退回逐个删：宁可慢，也不能动别人的东西
    if (keep.length + onLayer !== layer.children.length) {
      for (const node of nodes) if (node.parent === layer) layer.remove(node);
      return;
    }

    layer.removeChildren();
    for (const child of keep) layer.add(child);
  }

  /** 清掉逐行 mark 的节点（含池），下次全部走 enter */
  #clearRows() {
    const def = this.#nodeDef;
    const nodes = [...this.#nodes.values()];
    for (const node of nodes) def?.destroy?.(node);
    this.#nodes.clear();
    this.#detach(nodes);
    this.#join.reset();
    this.#nodeDef = null;
  }

  /** 清掉系列 mark 的节点（含池） */
  #clearSeries() {
    if (this.#seriesNodes.size === 0) {
      this.#seriesJoin.reset();
      return;
    }
    const def = this.#seriesDef;
    const nodes = [...this.#seriesNodes.values()];
    for (const node of nodes) def?.destroy?.(node);
    this.#seriesNodes.clear();
    this.#detach(nodes);
    this.#seriesJoin.reset();
    this.#seriesDef = null;
  }

  dispose() {
    this.#clearRows();
    this.#clearSeries();
    this.#rows.clear();
    this.#order.length = 0;
    this.#indexOf.clear();
    this.#marksLayer = null;
  }

  /**
   * 三个入口合成一份通道表，优先级：`encoding` < `channels` < `scales`。
   *
   * `scales` 放最后是因为它是**命令式覆盖**：缩放就是「换个 domain 不同的标度实例」，
   * 而 `channels.x.scale` 里写的工厂是声明式的初始值。若反过来，缩放就会被配置默默覆盖掉。
   */
  #mergeChannels() {
    const merged: Record<string, ChannelSpec<T>> = {};
    for (const [name, field] of Object.entries(this.#encoding)) merged[name] = {field};
    for (const [name, spec] of Object.entries(this.#channels)) {
      merged[name] = {...merged[name], ...spec};
    }
    for (const [name, scale] of Object.entries(this.#scalesIn)) {
      merged[name] = {...(merged[name] ?? {field: name}), scale};
    }
    this.#merged = merged;
  }

  /** 数据 → 有序 key、下标、行。重复 key 保留首次出现（与 join 的策略一致）。 */
  #syncRows() {
    if (this.#rowVersion === this.#dataVersion) return;
    this.#order.length = 0;
    this.#indexOf.clear();
    this.#rows.clear();
    const data = this.#data;
    for (let i = 0; i < data.length; i += 1) {
      const key = this.#keyFn(data[i], i);
      if (this.#indexOf.has(key)) continue;
      this.#indexOf.set(key, i);
      this.#rows.set(key, data[i]);
      this.#order.push(key);
    }
    this.#rowVersion = this.#dataVersion;
  }

  /**
   * 第一遍：域 → 标度。传工厂的通道拿全量数据聚合，传实例的照用。
   *
   * 域按通道缓存：平移只换 x 的 domain，y 的聚合不该跟着重跑（那是 O(n) 的一遂）。
   * 失效条件只有两个：数据换了，或者字段换了一一域只跟这两个东西有关。
   */
  #resolve() {
    const cache = this.#resolved;
    if (cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion) return cache;

    const scales: Record<string, Scale> = {};
    const domains: Record<string, ChannelDomain> = {};
    const baselines: Record<string, number> = {};
    for (const [name, spec] of Object.entries(this.#merged)) {
      if (spec.baseline !== undefined) baselines[name] = spec.baseline;
      const def = spec.scale;
      if (!def) continue;
      if (typeof def === 'function') {
        const domain = this.#domainOf(name, spec);
        if (!domain) continue;
        domains[name] = domain;
        scales[name] = def(domain);
      } else {
        scales[name] = def;
      }
    }

    const next = {dataVersion: this.#dataVersion, configVersion: this.#configVersion, scales, domains, baselines};
    this.#resolved = next;
    return next;
  }

  /** 按通道缓存域：域只跟数据与字段有关，与标度怎么建无关 */
  #domainOf(name: string, spec: ChannelSpec<T>): ChannelDomain | undefined {
    const cached = this.#domains.get(name);
    if (cached && cached.dataVersion === this.#dataVersion && cached.field === spec.field) return cached.domain;
    const domain = channelDomain(spec, this.#data);
    if (!domain) {
      this.#domains.delete(name);
      return undefined;
    }
    this.#domains.set(name, {dataVersion: this.#dataVersion, field: spec.field, domain});
    return domain;
  }

  /** 第二遍的前半：把窗口换算成要画哪些 key。 */
  #visibleKeys(scales: Readonly<Record<string, Scale>>): readonly Key[] {
    const config = this.#window;
    const x = scales.x;
    if (!config || !x) {
      this.#windowRange = null;
      return this.#order;
    }

    // 类别标度：domain 本身就是“这一屏有哪几类”，缩放换的是它保留哪些 key
    if (typeof x.bandwidth === 'function') {
      const keys: Key[] = [];
      for (const key of x.domain as readonly Key[]) if (this.#rows.has(key)) keys.push(key);
      this.#windowRange = {start: 0, end: keys.length};
      return keys;
    }

    const domain = x.domain;
    if (domain.length < 2) {
      this.#windowRange = null;
      return this.#order;
    }

    const sorted = this.#sortedByX();
    const range = windowIndices(sorted.values, [Number(domain[0]), Number(domain[1])], config);
    this.#windowRange = range;
    const keys: Key[] = [];
    for (let i = range.start; i < range.end; i += 1) keys.push(this.#order[sorted.order[i]]);
    return keys;
  }

  /** x 通道值的升序索引：输入有序时只扫一遍，乱序才排序 */
  #sortedByX(): SortedIndex {
    const cache = this.#sorted;
    if (cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion) return cache.index;

    const spec = this.#merged.x ?? {field: 'x'};
    const rows = this.#rows;
    const indexOf = this.#indexOf;
    const index = indexByValue(this.#order, key => {
      const datum = rows.get(key);
      if (datum === undefined) return undefined;
      return toNumber(channelValue(spec, datum, indexOf.get(key) ?? 0));
    });
    this.#sorted = {dataVersion: this.#dataVersion, configVersion: this.#configVersion, index};
    return index;
  }

  /** 第二遍的后半：只给窗口内的行解析通道值，全量解析是纯浪费 */
  #valuesOf(datum: T, index: number): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const name of Object.keys(this.#merged)) {
      values[name] = channelValue(this.#merged[name], datum, index);
    }
    return values;
  }
}

/** 创建图表插件 */
export function chartPlugin<T = Record<string, unknown>>(options?: ChartPluginOptions<T>): ChartPlugin<T> {
  return new ChartPlugin<T>(options);
}
