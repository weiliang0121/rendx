import type { App, Layer, Node, Plugin } from '@weiliang0121/rendx-engine';

import { channelDomain, channelValue, toKey, toNumber } from './channel/channel';
import { Join } from './channel/join';
import { indexByValue, windowIndices } from './channel/window';
import type { JoinResult, SortedIndex, WindowRange } from './channel';
import { cartesian } from './coord';
import { GuideRenderer } from './guide/renderer';
import { defaultDpr } from './internal/dpr';
import { containsPoint, logicalHit } from './interaction';
import { InteractionController } from './interaction/controller';
import { builtinMarks } from './mark';
import { project } from './mark';
import { lerpScales } from './scale/lerp';
import { scaleResolution } from './scale/resolution';
import type { ResolutionOptions, ScaleResolution } from './scale/resolution';
import { TransitionEngine } from './transition/engine';
import { samePlot, scaleSignature } from './transition/layout';

import type { ClipPath } from '@weiliang0121/rendx-core';

import type { BrushOptions, BrushSelection, ChartHit, HitOptions, HitQuery, HitRow, TooltipOptions } from './interaction';
import type { GuideLayerName, GuideSpec } from './guide';
import type { FacetPanel, MarkCell, MarkSpecEntry } from './internal/state';
import type { ChartPluginOptions, ChartTransitionOptions, ChartWindowOptions, FacetOptions, MarkSpec } from './options';
import type { AnyMarkDefinition, ChannelDomain, ChannelSpec, Coord, Key, MarkContext, MarkDefinition, MarkRow, PlotRect, Scale, ScaleFactory, SeriesMarkDefinition } from './types';

// 公开的选项面搬到 `options.ts`：子系统要读它们，而不该反过来 import 插件本体
export type { ChartPluginOptions, ChartTransitionOptions, ChartTransitionStep, ChartUpdateStep, ChartWindowOptions, FacetOptions, MarkSpec } from './options';

/** 没有系列通道时，整张图算一个系列 */
const ALL_SERIES = '__all__';

/** 还没有坐标系时用的空 plot：只让标度工厂拿到一个形状，不会真画 */
const DRAWABLE: PlotRect = { x: 0, y: 0, width: 0, height: 0 };

/** 超过这个数量就走 `removeChildren` 批量摘，否则逐个删（省一次全层扫描） */
const BATCH_REMOVE = 32;

/**
 * 裁剪 id 的序号。
 *
 * 必须**每个插件实例**一个，不能是写死的常量：SVG 的 `url(#id)` 在全文档范围解析，
 * 一个页面挂两张图时，第二张图的 marks 会引用到第一张图的裁剪框，按别人的 plot 矩形裁。
 */
let clipSeq = 0;

/**
 * 图层名：全部低于 selection 的 zIndex 10，选中框永远压在图上。
 *
 * 分层不是为了好看：网格必须在 marks **之下**（横线压在柱子上会把柱子切成条纹），
 * 而刻度标签、轴标题、图例都在 plot **之外**，一旦和 marks 共用一层被同一个裁剪框裁掉，
 * 轴上就什么都不剩了。`overlay` 在最上面：tooltip 与刷选框要压过轴与标签。
 */
export const CHART_LAYERS = {
  grid: 'chart:grid',
  marks: 'chart:marks',
  labels: 'chart:labels',
  guides: 'chart:guides',
  overlay: 'chart:overlay',
} as const;

const NO_JOIN: JoinResult<Key> = { keys: [], enter: [], reenter: [], update: [], park: [], remove: [], duplicate: [] };
const NO_NODES: ReadonlyMap<Key, Node> = new Map<Key, Node>();

/** 逻辑命中的查询条件；字段说明在 `HitOptions` 上 */
export type ChartHitOptions = HitOptions;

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

  // 五层分开的目的不只是 z 序：每层的脏标记独立，改标签颜色时 marks 层不会重绘
  layers = [
    { name: CHART_LAYERS.grid, zIndex: 0 },
    { name: CHART_LAYERS.marks, zIndex: 1 },
    { name: CHART_LAYERS.labels, zIndex: 2 },
    { name: CHART_LAYERS.guides, zIndex: 3 },
    { name: CHART_LAYERS.overlay, zIndex: 4 },
  ];

  #marksLayer: Layer | null = null;
  #guideLayers: Partial<Record<GuideLayerName, Layer | null>> = {};
  /** 最上层：tooltip 与刷选框。除了 marks，只有这层会写东西进来 */
  #overlayLayer: Layer | null = null;
  #tooltip: TooltipOptions<T> | null = null;
  #brushOptions: BrushOptions | null = null;
  #guides: readonly GuideSpec[] = [];
  /** marks 的过渡状态机：进 / 退 / 值 / 映射共用一条时间轴 */
  readonly #engine: TransitionEngine<T>;
  /** guide 的节点生命周期：求值、按 id 复用、进出过渡 */
  readonly #guideRenderer: GuideRenderer;
  /** 提示与刷选框：覆盖层节点 + 指针状态机 */
  readonly #interaction: InteractionController<T>;
  #registry = new Map<string, AnyMarkDefinition<T>>();
  /**
   * 组合里的子层。每个子层有自己的 join、节点表与池。
   *
   * 这是多 mark 能共存的前提：共用一份 `Map<Key, Node>` 时，后画的子层会认为前一个子层
   * 的节点是自己要复用的，于是拿错了对象的形状；共用一份 join 则会让两侧互相挤掉 key。
   */
  /** 子层的声明，按声明顺序；顺序即 z 序 */
  #specs: MarkSpecEntry<T>[] = [];
  /** 运行态：每个声明 × 每个面板一份，按「声明主序、面板次序」排列 */
  #cells: MarkCell<T>[] = [];
  /** 运行态的索引：`声明id\u0000面板id` → cell；面板消失时按它整批回收 */
  #cellIndex = new Map<string, MarkCell<T>>();
  /** facet 配置；`null` 就是一张图一块 plot */
  #facet: FacetOptions<T> | null = null;
  /** 配置问题是否提示；见 `ChartPluginOptions.warnings` */
  #warnings = true;
  /** 已经报过的问题：同一个问题反复报会把别的日志淹掉 */
  #warned = new Set<string>();
  /** 这一帧的面板（目标布局） */
  #panels: FacetPanel[] = [];
  /** 面板计算结果：与数据 / 配置版本绑定，`render()` 每帧都问它 */
  #panelCache: { dataVersion: number; configVersion: number; panels: FacetPanel[]; ofKey: Map<Key, string>; indices: Map<string, number[]> } | null = null;
  /** 面板自己的标度（`scales: 'free'` 时与图级那份不同） */
  #panelResolved = new Map<string, { dataVersion: number; configVersion: number; scales: Record<string, Scale>; domains: Record<string, ChannelDomain>; baselines: Record<string, number> }>();
  /** 上一帧各面板的 plot：格 rect 变没变靠它判断 */
  #lastPlots: Readonly<Record<string, PlotRect>> | null = null;
  #seriesChannel = 'series';
  #maxParked: number | undefined;
  /**
   * 节点 → 属于第几个子层。插入位置靠它算。
   *
   * 不解析节点名前缀：子层重名时会加 `#2`，而且解析字符串比查表慢。
   */
  #rank = new Map<Node, number>();

  #data: readonly T[] = [];
  #keyFn: (datum: T, index: number) => Key = (_datum, index) => index;
  #encoding: Record<string, string> = {};
  #channels: Record<string, ChannelSpec<T>> = {};
  #scalesIn: Record<string, Scale | ScaleFactory> = {};
  #coord: Coord | null = null;
  #markType = 'bar';
  #window: ChartWindowOptions | null = null;
  #clip = true;
  /** 本实例的 plot 裁切路径；所有 mark 节点共用同一份，id 按实例唯一 */
  #clipPath: ClipPath | null = null;
  /** 本帧要挂的裁剪，`render()` 开头算一次，避免逐节点拼路径字符串 */
  #activeClip: ClipPath | null = null;
  #transition: ChartTransitionOptions | null = null;
  /** 装上来的 App：`#kick` 用它请帧；退出后置空 */
  #app: App | null = null;
  /** 帧回调的退订函数 */
  #offFrame: (() => void) | null = null;
  // ── 派生状态：全部按版本号失效，避免每帧重算 ──
  #merged: Record<string, ChannelSpec<T>> = {};
  #order: Key[] = [];
  #indexOf = new Map<Key, number>();
  #rows = new Map<Key, T>();
  #dataVersion = 0;
  #configVersion = 0;
  #rowVersion = -1;
  #sorted: { dataVersion: number; configVersion: number; index: SortedIndex } | null = null;
  #categories: { dataVersion: number; field: ChannelSpec<T>['field']; rows: Map<Key, Key[]> } | null = null;
  #categoryRanks = new WeakMap<Scale, Map<Key, number>>();
  #resolved: { dataVersion: number; configVersion: number; scales: Record<string, Scale>; domains: Record<string, ChannelDomain>; baselines: Record<string, number> } | null = null;
  #domains = new Map<string, { dataVersion: number; field: ChannelSpec<T>['field']; type: ChannelSpec<T>['type']; baseline: number | undefined; domain: ChannelDomain }>();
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
    this.#maxParked = options.performance?.maxParked;
    if (options.guides) this.#guides = options.guides;
    if (options.clip !== undefined) this.#clip = options.clip;
    if (options.transition) this.#transition = options.transition;
    if (options.facet) this.#facet = options.facet;
    if (options.tooltip) this.#tooltip = options.tooltip;
    if (options.brush) this.#brushOptions = options.brush;
    if (options.warnings !== undefined) this.#warnings = options.warnings;
    this.#mergeChannels();
    // 单 mark 就是「只有一个子层」：两种写法走同一套代码，不存在第二份 render
    const specs: readonly MarkSpec<T>[] = options.children?.length ? options.children : [{ type: this.#markType }];
    for (const spec of specs) this.#mount(spec);
    // facet 的面板与 cell 要等数据来才定得下来，这里只把面板算出来，render() 里再对齐 cell
    this.#panelCache = this.#computePanelCache();
    // 内置四种 mark 都注册上：`markType: 'line'` 不该要求调用方再传一次定义
    for (const def of builtinMarks) this.register(def as AnyMarkDefinition<T>);
    for (const def of options.marks ?? []) this.register(def);

    // 三个子系统各自持有自己的状态；插件本体只剩编排与数据域（域 / 窗口 / 标度 / 命中）。
    // 它们只看得到这一个面向下传的接口，拿不到插件本体，也就改不动别的东西。
    this.#engine = new TransitionEngine<T>({
      options: () => this.#transition,
      cells: () => this.#cells,
      coordFor: (plot) => this.#coordFor(plot),
      detach: (nodes) => this.#detach(nodes),
      forgetRank: (node) => {
        this.#rank.delete(node);
      },
      onLayoutFrame: (plotsMoved) => {
        // 格 rect 也在动：裁剪框跟着换（同一个 ClipPath 对象，改 path 即全层生效）
        if (plotsMoved) this.#activeClip = this.#ensureClip();
        // 轴、网格、图例按混合标度重算：那几帧里刻度与柱高必须对得上
        this.#guideRenderer.render();
      },
    });
    this.#guideRenderer = new GuideRenderer({
      coord: () => this.#coord,
      panels: () => this.#panels,
      plotOf: (panel) => this.#plotOf(panel),
      coordFor: (plot) => this.#coordFor(plot),
      panelScales: (panel) => this.#guideScales(panel),
      childScales: (panel) => this.#guideScalesFor(panel),
      layer: (name) => this.#guideLayers[name] ?? null,
      guides: () => this.#guides,
      transition: () => this.#transition,
      edge: () => this.#facet?.guides === 'edge',
      columns: () => this.#facet?.columns ?? 1,
    });
    this.#interaction = new InteractionController<T>({
      app: () => this.#app,
      overlay: () => this.#overlayLayer,
      tooltip: () => this.#tooltip,
      brush: () => this.#brushOptions,
      hitTest: (px, py, hitOptions) => this.hitTest(px, py, hitOptions),
      panelAt: (px, py) => this.#panelAt(px, py),
      plotAt: (panel) => this.#plotAt(panel),
      queryOf: (panel, hitOptions) => this.#queryOf(panel, hitOptions),
      panels: () => this.#panels,
      kick: () => this.#kick(),
    });
  }

  install(app: App) {
    this.#marksLayer = app.getLayer(CHART_LAYERS.marks) ?? null;
    this.#overlayLayer = app.getLayer(CHART_LAYERS.overlay) ?? null;
    this.#guideLayers = {
      grid: app.getLayer(CHART_LAYERS.grid) ?? null,
      labels: app.getLayer(CHART_LAYERS.labels) ?? null,
      guides: app.getLayer(CHART_LAYERS.guides) ?? null,
    };
    for (const name of Object.values(CHART_LAYERS)) {
      const layer = app.getLayer(name);
      if (!layer) continue;
      // 图表的坐标全部来自 scale / coord 映射，与 scene 矩阵无关：
      // 即便同一个 App 里装了 zoom-plugin，也不该把图缩放
      layer.independentTransform = true;
      // 只有 marks 接受指针，标签层与坐标轴层不参与命中
      if (name !== CHART_LAYERS.marks) layer.setPointerEvents(false);
      // 文本没有包围盒（`TextShape` 默认不测量），逐节点比一遍视口只是白算：
      // 而且标签数量由 `maxLabels` 定死，这层本来就不可能放“大量”节点
      if (name === CHART_LAYERS.labels || name === CHART_LAYERS.overlay) layer.culling = false;
    }
    this.#app = app;
    // 刷选占用指针通道：同一 App 里装了 drag / selection 也要让路，优先级写在注册里
    if (this.#brushOptions) app.interaction.register('chart', { channels: ['pointer-exclusive'], priority: 25 });
    this.#interaction.bind(app);
    // 逐帧推进过渡：引擎在 tick 之后、绘制之前调它，改完 opacity 当帧就画出来
    this.#offFrame = app.onFrame(this.#step);
    this.render();
  }

  /**
   * 指针监听。
   *
   * 坐标取 `offsetX / offsetY`：引擎用**事件层画布的 rect** 算它（不是相对 target），
   * 而图表所有层的画布尺寸与位置相同，所以它就是 plot 用的那套 renderer 本地像素。
   * 指针离开画布时不会再收到 pointermove，提示会一直挂在上面，所以额外听一次 `pointerleave`。
   */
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
    // 面板 rect 由外层 plot 均分而来，换坐标系就要重算；上一帧的 plot 也不再是起点
    this.#lastPlots = null;
    return this;
  }

  /**
   * 换 facet 配置；传 `null` 关掉就回到「一张图一块 plot」。
   *
   * 需要再调一次 `render()`。面板集合可能整个换掉，多出来的 cell 会整批卸掉重建。
   */
  setFacet(facet: FacetOptions<T> | null) {
    // 同名面板及其子层可能换了一批行。只调整列数、间距时仍复用聚合结果。
    if (this.#facet?.field !== facet?.field) this.#domains.clear();
    this.#facet = facet;
    this.#configVersion += 1;
    this.#panelCache = null;
    this.#panelResolved.clear();
    this.#lastPlots = null;
    return this;
  }

  setMarkType(type: string) {
    this.#markType = type;
    // 已有子层时改第一个：单 mark 的旧写法不该因为引入组合而断掉
    if (this.#specs[0]) this.#specs[0].type = type;
    return this;
  }

  /**
   * 加一个 mark 子层，返回它的 id。
   *
   * 需要再调一次 `render()` 才会画出来。后加的子层在层上靠后，也就是压在上面。
   */
  addMark(spec: MarkSpec<T>): string {
    return this.#mount(spec).id;
  }

  /**
   * 摧掉一个子层：它自己的节点按它自己的定义销毁，其余子层完全不动。
   *
   * 这正是“子层不能共用节点表”的直接后果：共用一份就只能整张图一起清。
   */
  removeMark(id: string): this {
    const index = this.#specs.findIndex((decl) => decl.id === id);
    if (index < 0) return this;
    const decl = this.#specs[index];
    // 一个声明在 facet 下有几份运行态，必须整批卸：只卸第一格会让其余格的节点变成孤儿
    for (const [key, cell] of [...this.#cellIndex]) {
      if (cell.decl !== decl) continue;
      this.#unmount(cell);
      this.#cellIndex.delete(key);
    }
    this.#cells = this.#cells.filter((cell) => cell.decl !== decl);
    this.#specs.splice(index, 1);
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

  /**
   * 开关 plot 裁剪。需要再调一次 `render()` 才会生效。
   *
   * 关掉时必须把已有节点上的引用**移除**：裁剪是节点上的一个属性，不是渲染器开关，
   * 只改一个布尔值会让旧节点继续带着 `clip-path`。
   */
  setClip(enabled: boolean) {
    if (this.#clip === enabled) return this;
    this.#clip = enabled;
    if (!enabled) this.#detachClip();
    return this;
  }

  /** 当前的 plot 裁剪路径；自建 mark 若自己平移/旋转了节点，需要用反变换后的矩形 */
  get plotClip(): ClipPath | null {
    return this.#clipPath;
  }

  /**
   * plot 矩形的裁剪路径，每帧一次。
   *
   * 矩形只在 plot 变化时改 `path`，对象本身和 id 不变：节点比的是引用，路径变了也不需要重新挂。
   * 两个后端对坐标系的解释一致——`clip` 路径按**节点本地坐标**解释（canvas 在
   * `setTransform` 之后才 `ctx.clip`，SVG 是 `userSpaceOnUse`），而内置 mark 全是单位矩阵，
   * 所以 plot 矩形可以直接当本地矩形用。
   */
  #ensureClip(): ClipPath | null {
    const coord = this.#coord;
    if (!this.#clip || !coord) return null;
    // 一格一个矩形子路径：一个 ClipPath 对象、一条 path，节点不用按格换引用
    const plots = this.#panels.length === 0 ? [coord.plot] : this.#panels.map((panel) => this.#plotOf(panel));
    const path = plots.map(({ x, y, width, height }) => `M${x} ${y} L${x + width} ${y} L${x + width} ${y + height} L${x} ${y + height} Z`).join(' ');
    if (!this.#clipPath) this.#clipPath = { id: `rendx-chart-clip-${(clipSeq += 1)}`, path };
    else if (this.#clipPath.path !== path) this.#clipPath.path = path;
    return this.#clipPath;
  }

  /** 把本帧的裁剪挂到节点上；已经挂过同一个对象就什么也不做 */
  #attachClip(node: Node, override?: boolean) {
    const clip = (override ?? this.#clip) ? this.#activeClip : null;
    if (!clip) {
      // 子层自己关掉时要把旧引用清掉：裁剪是节点上的属性，不是渲染器开关
      if (node.attrs.clipPath) node.attrs.unclip();
      return;
    }
    if (node.attrs.clipPath === clip) return;
    node.attrs.clip(clip);
  }

  /** 关掉裁剪：把已有节点上的引用清掉，池里的节点也算（它们还会被复用） */
  #detachClip() {
    this.#activeClip = null;
    this.#clipPath = null;
    for (const cell of this.#cells) {
      for (const node of cell.rows.nodes.values()) node.attrs.unclip();
      for (const node of cell.series.nodes.values()) node.attrs.unclip();
    }
  }

  /** 组合里的子层 id，按声明顺序；第一个是默认子层 */
  get children(): readonly string[] {
    return this.#specs.map((decl) => decl.id);
  }

  /**
   * 面板 id，按首次出现顺序；没开 facet 时是空表。
   *
   * 空字符串是合法的分面值，只有 null 表示未分面。
   */
  get panels(): readonly string[] {
    return this.#facet ? this.#panels.map((panel) => panel.id).filter((id) => id !== null) : [];
  }

  /** 还在跑过渡的节点数：全淡完就回到 0，可用来判断「动画是否结束」 */
  get transitioning(): number {
    return this.#engine.fading;
  }

  /** 重排过渡是否还在跑：与淡入淡出分开计，`follow` 期间为 true */
  get reflowing(): boolean {
    return this.#engine.reflowing || this.#cells.some((cell) => cell.layout !== null);
  }

  /** 当前存活的节点：key → 节点（含池里待命的），用于命中后的反查 */
  get nodes(): ReadonlyMap<Key, Node> {
    return this.nodesOf();
  }

  /**
   * 某个子层（某一面板）的节点表；不传 id 时取第一个。
   *
   * 多 mark 图里必须带上 id，否则拿到的是柱而不是线；facet 下同一个 key 在每格各有一个节点，
   * 所以要连面板 id 一起写。
   */
  nodesOf(id?: string, panel?: string): ReadonlyMap<Key, Node> {
    return this.#cell(id, panel)?.rows.nodes ?? NO_NODES;
  }

  /** 本次要画的 key，绘制顺序；系列 mark 下是系列 key */
  get keys(): readonly Key[] {
    return this.keysOf();
  }

  keysOf(id?: string, panel?: string): readonly Key[] {
    const cell = this.#cell(id, panel);
    if (!cell) return [];
    return cell.kind === 'series' ? cell.series.join.keys : cell.rows.join.keys;
  }

  /** 系列 mark 的节点：系列 key → 节点 */
  get seriesNodes(): ReadonlyMap<Key, Node> {
    return this.seriesNodesOf();
  }

  seriesNodesOf(id?: string, panel?: string): ReadonlyMap<Key, Node> {
    return this.#cell(id, panel)?.series.nodes ?? NO_NODES;
  }

  /** 本次的窗口区间；没开窗口时为 `null` */
  get windowRange(): WindowRange | null {
    return this.#windowRange;
  }

  /** 最近一次 join 的完整结果，用于观察 pool / enter / exit */
  get lastJoin(): JoinResult<Key> {
    return this.lastJoinOf();
  }

  lastJoinOf(id?: string, panel?: string): JoinResult<Key> {
    const cell = this.#cell(id, panel);
    if (!cell) return NO_JOIN;
    return cell.kind === 'series' ? cell.series.join.last : cell.rows.join.last;
  }

  /** 某个子层生效的标度；没写覆盖时就是图级那份。双轴图靠它分别取两条轴 */
  scalesOf(id?: string, panel?: string): Readonly<Record<string, Scale>> {
    this.#syncRows();
    const cell = this.#cell(id, panel);
    return cell ? this.#resolveOf(cell).scales : this.#resolve().scales;
  }

  /** 某个子层的域；双轴图看这个判两条轴各自的上下界 */
  domainsOf(id?: string, panel?: string): Readonly<Record<string, ChannelDomain>> {
    this.#syncRows();
    const cell = this.#cell(id, panel);
    return cell ? this.#resolveOf(cell).domains : this.#resolve().domains;
  }

  /**
   * 面板与「key → 面板」「面板 → 行」一次算齐。
   *
   * 面板顺序是 `facet.field` 取值的**首次出现顺序**，与类别域同一套口径：
   * 于是格子的排列顺序与类别轴上的顺序是同一件事，不需要再排一次。
   * 缺值的行不进任何一格——给它一个「空面板」等于把「没填」画成一种分类。
   */
  #computePanelCache() {
    const coord = this.#coord;
    const facet = this.#facet;
    const ofKey = new Map<Key, string>();
    const indices = new Map<string, number[]>();
    const panels: FacetPanel[] = [];

    if (coord && !facet) {
      // 没开 facet：外层 plot 就是它自己的 plot，与以前逐值一致
      panels.push({ id: null, value: null, index: 0, cell: coord.plot, plot: coord.plot, title: null });
    } else if (coord && facet) {
      const outer = coord.plot;
      const data = this.#data;
      const order: string[] = [];
      const valueOf = new Map<string, unknown>();
      const idOf = new Map<Key, string>();
      const taken = new Set<string>();
      for (let i = 0; i < data.length; i += 1) {
        const raw = channelValue({ field: facet.field }, data[i], i);
        if (raw === null || raw === undefined) continue;
        const key = toKey(raw);
        let id = idOf.get(key);
        if (id === undefined) {
          id = String(key);
          for (let n = 2; taken.has(id); n += 1) id = `${String(key)}#${n}`;
          taken.add(id);
          idOf.set(key, id);
          order.push(id);
          valueOf.set(id, raw);
          indices.set(id, []);
        }
        ofKey.set(this.#keyFn(data[i], i), id);
        indices.get(id)!.push(i);
      }

      const columns = Math.max(1, Math.floor(facet.columns));
      const gapX = facet.gap?.x ?? 0;
      const gapY = facet.gap?.y ?? 0;
      const titleHeight = facet.titleHeight ?? 0;
      const gridRows = Math.max(1, Math.ceil(order.length / columns));
      const width = (outer.width - gapX * (columns - 1)) / columns;
      const height = (outer.height - gapY * (gridRows - 1)) / gridRows;
      order.forEach((id, index) => {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const cell = { x: outer.x + col * (width + gapX), y: outer.y + row * (height + gapY), width, height };
        const plot = { x: cell.x, y: cell.y + titleHeight, width, height: Math.max(0, height - titleHeight) };
        const value = valueOf.get(id);
        const title = titleHeight > 0 ? (facet.title ? facet.title(value, index) : String(id)) : null;
        panels.push({ id, value, index, cell, plot, title });
      });
    }

    return { dataVersion: this.#dataVersion, configVersion: this.#configVersion, panels, ofKey, indices };
  }

  /** 面板 → cell 对齐：多了面板就补 cell，少了就整批卸掉 */
  #syncPanels() {
    if (!this.#coord) return;
    const cache = this.#panelCache;
    const next = cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion ? cache : (this.#panelCache = this.#computePanelCache());
    this.#panels = next.panels;

    const cells: MarkCell<T>[] = [];
    const used = new Set<MarkCell<T>>();
    for (const decl of this.#specs) {
      for (const panel of next.panels) {
        const key = JSON.stringify([decl.id, panel.id]);
        let cell = this.#cellIndex.get(key);
        if (!cell) {
          cell = this.#createCell(decl, panel);
          this.#cellIndex.set(key, cell);
        }
        cell.plot = panel.plot;
        cell.coord = this.#coordFor(panel.plot);
        cells.push(cell);
        used.add(cell);
      }
    }
    for (const [key, cell] of [...this.#cellIndex]) {
      if (used.has(cell)) continue;
      this.#unmount(cell);
      this.#cellIndex.delete(key);
    }
    this.#cells = cells;
  }

  /**
   * 一块 plot 的坐标系。
   *
   * 没开 facet 时直接用调用方给的那个 coord（不重新建，对象身份也不变）；
   * facet 下每格一块 plot，缺省 `cartesian`，要极坐标就自己给 `facet.coord`。
   */
  #coordFor(plot: PlotRect): Coord {
    const facet = this.#facet;
    if (!facet) return this.#coord as Coord;
    return facet.coord ? facet.coord(plot) : cartesian(plot);
  }

  /** 某一面板这一帧的 plot：重排中返回插值结果 */
  #plotOf(panel: FacetPanel): PlotRect {
    return panel.id === null ? panel.plot : this.#engine.plotOf(panel.id, panel.plot);
  }

  /** 各面板的目标 plot；没开 facet 时是 `null`（不参与重排） */
  #plotMap(): Readonly<Record<string, PlotRect>> | null {
    if (!this.#facet || this.#panels.length === 0) return null;
    const out: Record<string, PlotRect> = {};
    for (const panel of this.#panels) if (panel.id !== null) out[panel.id] = panel.plot;
    return out;
  }

  /** 按原表下标取行，保证面板聚合和 mark 调用字段函数时用同一份 index。 */
  #indicesOf(panel: string | null): readonly number[] | undefined {
    if (panel === null) return undefined;
    return this.#panelCache?.indices.get(panel) ?? [];
  }

  /** 这一格该画哪些 key：窗口之内，且属于这一格 */
  #visibleOf(cell: MarkCell<T>, visible: readonly Key[]): readonly Key[] {
    const panel = cell.panel;
    if (panel === null) return visible;
    const ofKey = this.#panelCache?.ofKey;
    if (!ofKey) return visible;
    return visible.filter((key) => ofKey.get(key) === panel);
  }

  /**
   * 某一面板自己的标度。
   *
   * 默认 `'shared'`：所有面板共用图级那一份，格与格可比。
   * `'free'` 才按这一格的数据子集重算域——那时格与格之间不能比大小，这是调用方选的代价。
   */
  #resolvePanel(panel: string | null) {
    if (!this.#facet || panel === null) return this.#resolve();
    const cache = this.#panelResolved.get(panel);
    if (cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion) return cache;
    // `shared` 共用的是**域**，不是标度实例：每格的 plot 不同，位置标度的 range 也就不一样
    const free = this.#facet.scales === 'free';
    const indices = free ? this.#indicesOf(panel) : undefined;
    const found = this.#panels.find((item) => item.id === panel);
    const next = this.#resolveWith(this.#merged, free ? `panel\u0000${panel}` : '', indices, found?.plot ?? this.#coord?.plot ?? DRAWABLE);
    this.#panelResolved.set(panel, next);
    return next;
  }

  /**
   * 取一份运行态；两个参数都不传时取第一格。
   *
   * 只给子层 id 时取**第一个面板**的那一份——facet 下同一个子层有几份，这个默认值
   * 与「不传 id 就取第一个子层」是同一套口径。要多面板的其它格就把面板 id 一起写上。
   */
  #cell(childId?: string, panel?: string | null): MarkCell<T> | undefined {
    for (const cell of this.#cells) {
      if (childId !== undefined && cell.childId !== childId) continue;
      if (panel !== undefined && cell.panel !== panel) continue;
      return cell;
    }
    return undefined;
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
    for (const [name, scale] of Object.entries(this.#resolve().scales)) out[name] = scaleResolution(scale, { ...options, dpr });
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
   *
   * 配了 `transition` 时多一步：新节点从 `enter.from` 淡入，要走的节点先留在层上淡出，
   * 淡完再按 `park` / `remove` 收场。几何本身仍只由这份函数决定。
   */
  render() {
    const layer = this.#marksLayer;
    const coord = this.#coord;
    // 装配问题不等于「没有数据」：不提示的话画面上只有一张白纸，控制台一句都没有
    if (!layer) this.#warn('install', '还没 install：render() 没有层可画。先 app.use(chartPlugin({...})) 再由引擎调 install。');
    else if (!coord) this.#warn('coord', '没有 coord：整张图什么都不画。传 cartesian(plot) 或 polar({...})。');
    if (!layer || !coord) return this;

    this.#syncRows();
    // 面板与 cell 先对齐：多了面板就补 cell，少了就整批卸掉（各自带自己的 join 与节点表）
    this.#syncPanels();
    // 通道配了字段却没有标度：这些值永远到不了 mark，画面上是白纸
    this.#warnMissingScales();
    // 裁剪每帧只算一次：节点只拿这一个引用，不是一人一份路径
    this.#activeClip = this.#ensureClip();
    // 窗口与行顺序属于整张图，不属于子层：所有 mark 看同一段数据
    const visible = this.#visibleKeys(this.#resolve().scales);

    // 图级重排：标度指纹或面板 grid 任一变了都要插，两者共用一段时长与一个进度
    this.#engine.setGraphLayout(this.#engine.layoutFor(this.#engine.lastGraphScales, this.#resolve().scales, this.#lastPlots, this.#plotMap()));

    // 顺序即 z 序：按声明顺序画，晚进的节点也插回自己那一段（见 #insertPoint）
    for (const cell of this.#cells) {
      const def = this.#registry.get(cell.decl.type);
      if (!def) continue;
      const resolved = this.#resolveOf(cell);
      // 重排记录按 cell 算一次：marks 与读这一格的 guides 共用它，进度自然一致
      cell.layout = this.#engine.layoutFor(cell.lastScales, resolved.scales, null, null);
      const ctx: MarkContext = { coord: cell.coord as Coord, scales: resolved.scales, encoding: this.#encodingOf(cell.decl), baselines: resolved.baselines };
      const keys = this.#visibleOf(cell, visible);
      const order = this.#specs.indexOf(cell.decl);
      if (def.series) this.#renderSeries(layer, cell, order, def as SeriesMarkDefinition<T>, ctx, keys);
      else this.#renderRows(layer, cell, order, def as MarkDefinition<T>, ctx, keys);
    }

    // 这一轮的标度与格 rect 到这里才算落账：下一轮拿它当重排的起点
    this.#engine.commitGraphScales(this.#resolve().scales);
    this.#lastPlots = this.#plotMap();

    // guides 依赖标度与 plot：marks 算完再来一遍，刻度位置和柱子必然是同一套映射
    this.#guideRenderer.render();

    // 数据或布局变了：提示按新标度重算一遍，不然它会停在旧值上（刷选进行中时不弹）
    this.#interaction.refresh();

    // 有过渡就要有帧：挂载时靠 rAF 链推进；未挂载（测试 / 静态导出）交给调用方 advance
    this.#kick();

    return this;
  }

  // ────────────────────────────────────────────
  //  交互：逻辑命中留在这里，提示与刷选框交给 InteractionController
  // ────────────────────────────────────────────

  /** 当前悬停命中的那一行；没有就是 `null` */
  get hover(): ChartHit<T> | null {
    return this.#interaction.hover;
  }

  /**
   * 画面上正显示着的提示节点（盒子 / 行文本 / 十字准线）；没弹提示时是空数组。
   *
   * 节点是常驻池（收起只切 `display`），所以这里回答的是“现在画着什么”，
   * 而不是“池里存了几个”。
   */
  get tooltipNodes(): readonly Node[] {
    return this.#interaction.tooltipNodes;
  }

  /**
   * 画面上正显示着的刷选框节点；没有就是 `null`。
   *
   * 框本身是常驻池：收起只切 `display`，下一次刷选复用同一个节点。
   * 与 `brushSelection` 分开：那个是“选出了哪些行”，这个是“框画着没有”。
   */
  get brushNode(): Node | null {
    return this.#interaction.brushNode;
  }

  /** 最近一次刷选的结果；没选过就是 `null` */
  get brushSelection(): BrushSelection | null {
    return this.#interaction.brushSelection;
  }

  /**
   * 逻辑命中：像素 → 这一列的行。
   *
   * 不用节点命中：`invert` 是除法，所以折线那种细路径、被上层盖住的行、
   * 压到亚像素的类别一样点得中。连续轴给 `radius` 才有“点空了”这一说；
   * 类别轴整列都算命中——带宽就是容差。
   */
  hitTest(px: number, py: number, options: ChartHitOptions = {}): ChartHit<T> | null {
    const context = this.#hitContext(px, py, options);
    if (!context) return null;
    const hit = logicalHit(context.query, px, py);
    if (!hit) return null;

    const primary = hit.rows[0];
    const datum = this.#rows.get(primary.key);
    const index = this.#indexOf.get(primary.key);
    if (datum === undefined || index === undefined) return null;

    // 每个子层里这一行的通道值：柱 + 线的组合图因此一次能拿到两列数
    const values: Record<string, Readonly<Record<string, unknown>>> = {};
    for (const cell of this.#cells) {
      if (cell.panel !== context.panel.id) continue;
      values[cell.childId] = this.#valuesOf(datum, index, this.#mergeFor(cell.decl));
    }

    // 吸附点：驱动轴上落到那一行，另一轴取指针。十字准线画在它上面，
    // 所以“命中的到底是哪一列”是看得见的，而不是靠猜
    const axis = context.query.axis ?? 'x';
    const [lx, ly] = context.query.coord.invert(px, py);
    const at = project(context.query.scales[axis], primary.values[axis]);
    const snap: [number, number] = at === undefined ? [px, py] : axis === 'x' ? context.query.coord.map(at, ly) : context.query.coord.map(lx, at);

    return {
      panel: context.panel.id,
      axis,
      key: primary.key,
      keys: hit.rows.map((row) => row.key),
      datum,
      x: hit.x,
      y: hit.y,
      px,
      py,
      rows: hit.rows,
      values,
      snap,
    };
  }

  /**
   * 让提示出现在某个像素上；`hoverAt(null)` 收起。
   *
   * 指针事件与测试走同一条路径：事件处理器只负责把 `offsetX / offsetY` 喂进来，
   * 所以“测出来什么”与“浏览器里看到什么”是同一段代码。
   */
  hoverAt(px: number, py: number): ChartHit<T> | null;
  hoverAt(px: null, py?: number): null;
  hoverAt(px: number | null, py = 0): ChartHit<T> | null {
    return px === null ? this.#interaction.hoverAt(null) : this.#interaction.hoverAt(px, py);
  }

  /** 开始在某个像素刷选；`false` 表示这个位置不在 plot 里（或没配 brush / 通道被占） */
  startBrush(px: number, py: number): boolean {
    return this.#interaction.startBrush(px, py);
  }

  brushTo(px: number, py: number) {
    this.#interaction.brushTo(px, py);
  }

  /** 松手收尾：算选中了哪些行并回调。框留在画布上，直到 `clearBrush()` */
  endBrush(): BrushSelection | null {
    return this.#interaction.endBrush();
  }

  /** 收起刷选框与选择结果 */
  clearBrush() {
    this.#interaction.clearBrush();
  }

  /** 像素 → 面板：按格 rect 包含判定，不在任何格里就是不命中 */
  #panelAt(px: number, py: number): FacetPanel | undefined {
    this.#syncRows();
    this.#syncPanels();
    return this.#panels.find((item) => containsPoint(this.#plotOf(item), px, py));
  }

  #plotAt(panel: string | null): PlotRect | null {
    const found = this.#panels.find((item) => item.id === panel);
    return found ? this.#plotOf(found) : null;
  }

  #hitContext(px: number, py: number, options: ChartHitOptions): { panel: FacetPanel; query: HitQuery } | null {
    this.#syncRows();
    this.#syncPanels();
    const panel = options.panel === undefined ? this.#panelAt(px, py) : this.#panels.find((item) => item.id === options.panel);
    if (!panel) return null;
    const query = this.#queryOf(panel, options);
    return query ? { panel, query } : null;
  }

  /**
   * 一个面板的命中输入。
   *
   * 驱动子层默认取第一个带这个通道标度的子层；重排进行中交给它**混合标度**，
   * 这样命中的是画面上那一列，而不是 600ms 后才会到的那一列（与 guides 同一口径）。
   */
  #queryOf(panel: FacetPanel, options: ChartHitOptions): HitQuery | null {
    const axis = options.axis ?? 'x';
    const inPanel = this.#cells.filter((cell) => cell.panel === panel.id);
    const cell = options.by === undefined ? inPanel.find((item) => this.#resolveOf(item).scales[axis]) : inPanel.find((item) => item.childId === options.by);
    if (!cell) return null;

    const resolved = this.#resolveOf(cell);
    const layout = cell.layout;
    const scales = layout ? lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout)) : resolved.scales;
    const plot = this.#plotOf(panel);
    const cache = this.#hitRowsOf(cell);
    // 与 render 共用图级窗口，按子层自己的标度反解命中位置。
    const visible = this.#visibleOf(cell, this.#visibleKeys(this.#resolve().scales));
    // 没开窗口时 `#visibleKeys` 返回的就是全量顺序表本身（同一个引用），整表直接给；
    // 开了窗口、或这一格只有一部分行，才按可见 key 取——代价随可见行数走，不随总行数
    let rows: readonly HitRow[];
    if (visible === this.#order) {
      rows = cache.all;
    } else {
      const picked: HitRow[] = [];
      for (const key of visible) {
        const row = cache.byKey.get(key);
        if (row !== undefined) picked.push(row);
      }
      rows = picked;
    }
    return { coord: this.#coordFor(plot), scales, rows, axis, radius: options.radius };
  }

  /**
   * 一个 cell 的命中行表，按「数据版本 + 通道版本」缓存。
   *
   * facet 下每格只收属于自己那一段：判定用的是面板缓存里那份 `ofKey`，
   * 与绘制时的 `#visibleOf` 同一套口径，所以「点得到的那批行」与「画出来的那批行」始终一致。
   */
  #hitRowsOf(cell: MarkCell<T>): { dataVersion: number; configVersion: number; all: readonly HitRow[]; byKey: Map<Key, HitRow> } {
    const cached = cell.hitRows;
    if (cached && cached.dataVersion === this.#dataVersion && cached.configVersion === this.#configVersion) return cached;

    const merged = this.#mergeFor(cell.decl);
    const ofKey = this.#panelCache?.ofKey;
    const all: HitRow[] = [];
    const byKey = new Map<Key, HitRow>();
    for (const key of this.#order) {
      if (cell.panel !== null && ofKey?.get(key) !== cell.panel) continue;
      const datum = this.#rows.get(key);
      const index = this.#indexOf.get(key);
      if (datum === undefined || index === undefined) continue;
      const row: HitRow = { key, index, values: this.#valuesOf(datum, index, merged) };
      all.push(row);
      byKey.set(key, row);
    }

    const next = { dataVersion: this.#dataVersion, configVersion: this.#configVersion, all, byKey };
    cell.hitRows = next;
    return next;
  }

  /**
   * 换一套 guide。需要再调一次 `render()` 才会画出来。
   *
   * guide 节点按 id 复用：只改 `label.rotate` 时，那条轴的花线、刻度线、每个标签
   * 都还是原来那些节点，没有重建。
   */
  setGuides(guides: readonly GuideSpec[]) {
    this.#guides = guides;
    return this;
  }

  /** 当前挂着的 guide 节点：id → 节点，用于观察与命中反查 */
  get guideNodes(): ReadonlyMap<string, Node> {
    return this.#guideRenderer.nodes;
  }

  /**
   * 上一次 `render()` 里，guide 的 `child` 写了但图上没有这个子层。
   *
   * 这种 guide 一个节点也不产出（不拿别的子层顶替），所以这里把它报出来——
   * 否则“轴突然不见了”只能靠肉眼查。
   */
  get guideChildMisses(): readonly string[] {
    return this.#guideRenderer.misses;
  }

  /**
   * guide 按 `child` 取标度的入口。
   *
   * 同一个子层只解析一次：双轴图的左轴与网格往往指向同一个子层，没必要各算一份。
   * 子层不存在时返回 `undefined`（而不是图级标度）——`guideScales` 拿到后会产出空表，
   * 那条轴就不画，同时被记进 `guideChildMisses`。
   * 子层正在重排时给出它的混合标度：右轴与它那条线用的是同一个映射。
   */
  #guideScalesFor(panel: FacetPanel) {
    return (child: string): Readonly<Record<string, Scale>> | undefined => {
      const found = this.#cell(child, panel.id);
      if (!found) return undefined;
      const layout = found.layout;
      return layout ? lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout)) : this.#resolveOf(found).scales;
    };
  }

  /**
   * guide 读的标度：**这一格**的。
   *
   * 不写 `child` 的轴与网格读它。`shared` 下它就是图级那份；`free` 下每格域不同，
   * 共用图级那份会把量程画成别的格子的。重排进行中返回「旧 → 新」的混合标度，
   * 与这一格的 mark 用同一份记录，所以那几帧里刻度位置与柱高始终对得上。
   */
  #guideScales(panel: FacetPanel): Readonly<Record<string, Scale>> {
    const cell = this.#cell(undefined, panel.id);
    if (cell) {
      const layout = cell.layout;
      return layout ? lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout)) : this.#resolveOf(cell).scales;
    }
    // 一个 cell 都没有（空数据 / 没有子层）：退回图级，别让轴整条消失
    const layout = this.#engine.graphLayout;
    if (layout && this.#facet?.scales !== 'free') return lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout));
    return this.#resolvePanel(panel.id).scales;
  }

  /**
   * 记下这一帧的标度指纹，并判断「几何要不要重排」。
   *
   * 只置标志，不落账：指纹要等整轮画完才写成「上一次」，
   * 否则本轮里几个节点先后取起点时会拿到自己。
   */
  #noteScales(child: MarkCell<T>, scales: Readonly<Record<string, Scale>>): string {
    const signature = scaleSignature(scales);
    child.layoutChanged = child.lastSignature !== '' && signature !== child.lastSignature;
    return signature;
  }

  /**
   * 这个子层的节点该插进层上的哪个位置。
  /**
   * 这个子层的节点该插进层上的哪个位置。
   *
   * 层的绘制顺序就是 `children` 的顺序，所以第 i 个子层的节点必须落在
   * 「i 之前的子层节点之后、i 之后的子层节点之前」。从末尾往前走，跳过上层子层的节点即可——
   * 典型的柱 + 线只有一个节点要跳过，代价与「上层子层已有多少节点」成正比，与节点总数无关。
   */
  #insertPoint(layer: Layer, order: number): number {
    if (this.#cells.length === 1) return layer.children.length;
    let at = layer.children.length;
    while (at > 0) {
      const rank = this.#rank.get(layer.children[at - 1] as Node);
      if (rank === undefined || rank <= order) break;
      at -= 1;
    }
    return at;
  }

  /** 逐行 mark：一行一个节点 */
  #renderRows(layer: Layer, child: MarkCell<T>, order: number, def: MarkDefinition<T>, ctx: MarkContext, visible: readonly Key[]) {
    // 同一个子层从系列切回逐行：先按它自己的旧定义把系列节点清掉
    if (child.kind === 'series') this.#clearSeriesOf(child);
    // 换了 mark 定义，旧节点属于别的定义，必须用它自己的 destroy 清掉
    if (child.nodeDef !== def) this.#clearRowsOf(child);
    child.nodeDef = def;
    child.kind = 'rows';

    const merged = this.#mergeFor(child.decl);
    // 标度一变就是重排：先记下这一帧与上一帧的差别，下面按 reflow / exitOnReflow 处置
    const signature = this.#noteScales(child, ctx.scales);
    // 格 rect 变了同样要插：面板数 / 列数一变，格子重排而标度可能一模一样
    const plotMoved = child.lastPlot !== null && child.plot !== null && !samePlot(child.lastPlot, child.plot);
    // 淡出还没画完就同 key 回来：先把节点抢回来，身份不变
    this.#engine.resurrect(child, visible);
    const join = child.rows.join.compare(visible, (key) => this.#rows.has(key));

    this.#engine.exit(child, 'rows', join.remove, 'remove', def);
    this.#engine.exit(child, 'rows', join.park, 'park', def);
    // 这一帧还在的 key 才有「上一次的值」；出场的一律丢掉，回来时从目标值开始
    const live = new Set(join.keys);
    this.#engine.dropUpdatesOf(child, (key) => !live.has(key));

    // 游标一次性算好：池里回来的节点也按这个位置往后排，不会被追加到上层子层之上
    let at = this.#insertPoint(layer, order);
    const stagger = this.#transition?.stagger ?? 0;
    let entered = 0;

    for (const key of join.keys) {
      const datum = this.#rows.get(key) as T;
      const index = this.#indexOf.get(key) ?? 0;
      let node = child.rows.nodes.get(key);
      let created = false;
      if (!node) {
        node = def.create();
        // 名字带上子层 id：同层里两个 mark 的 key 会重复，不带前缀就相互覆盖
        node.setName(`mark-${child.id}-${String(key)}`);
        if (def.traits?.pickable === false) node.setPointerEvents(false);
        child.rows.nodes.set(key, node);
        this.#rank.set(node, order);
        this.#engine.startFade(child, key, node, 'rows', 'enter', entered * stagger);
        entered += 1;
        created = true;
      }
      // 池里回来的节点没有父节点，重新挂上去；已经在层上的不要再 add（会重复入 children）
      if (!node.parent) layer.add(node, at++);
      const target = this.#valuesOf(datum, index, merged);
      // 新节点没有「上一次的值」：直接画目标值，出现这件事交给 enter 淡入
      const next = this.#engine.startUpdate(child, key, node, target, ctx, def, datum, index, created, plotMoved);
      def.update(node, { key, datum, index, values: next.values }, next.ctx);
      this.#attachClip(node, child.decl.spec.clip);
    }
    // 指纹在整轮画完之后才落账：重排插值要拿「上一次」当起点
    child.lastScales = ctx.scales;
    child.lastSignature = signature;
    child.lastPlot = child.plot;
  }

  /** 系列 mark：一个系列一个节点，一次拿到整组行 */
  #renderSeries(layer: Layer, child: MarkCell<T>, order: number, def: SeriesMarkDefinition<T>, ctx: MarkContext, visible: readonly Key[]) {
    this.#clearRowsOf(child);
    if (child.seriesDef !== def) this.#clearSeriesOf(child);
    child.seriesDef = def;
    child.kind = 'series';
    // 系列也吃重排：路径本来就是标度现算的，喂混合标度就是逐帧重算，不需要另一套动画
    const signature = this.#noteScales(child, ctx.scales);
    const plotMoved = child.lastPlot !== null && child.plot !== null && !samePlot(child.lastPlot, child.plot);

    const groups = this.#groupRows(child, visible, ctx.scales.x);
    this.#engine.resurrect(child, [...groups.keys()]);
    const join = child.series.join.compare([...groups.keys()], (key) => groups.has(key));

    this.#engine.exit(child, 'series', join.remove, 'remove', def);
    this.#engine.exit(child, 'series', join.park, 'park', def);
    // 这一帧还在的系列才有「上一次的值」：整条走了的丢掉，回来时从目标值开始
    const live = new Set(join.keys);
    this.#engine.dropSeriesUpdatesOf(child, (key) => !live.has(key));

    let at = this.#insertPoint(layer, order);
    const stagger = this.#transition?.stagger ?? 0;
    let entered = 0;

    for (const key of join.keys) {
      let node = child.series.nodes.get(key);
      let created = false;
      if (!node) {
        node = def.create();
        node.setName(`series-${child.id}-${String(key)}`);
        if (def.traits?.pickable === false) node.setPointerEvents(false);
        child.series.nodes.set(key, node);
        this.#rank.set(node, order);
        this.#engine.startFade(child, key, node, 'series', 'enter', entered * stagger);
        entered += 1;
        created = true;
      }
      if (!node.parent) layer.add(node, at++);
      const next = this.#engine.startSeriesUpdate(child, key, node, groups.get(key) as MarkRow<T>[], ctx, def, created, plotMoved);
      def.update(node, next.rows, next.ctx);
      this.#attachClip(node, child.decl.spec.clip);
    }
    child.lastScales = ctx.scales;
    child.lastSignature = signature;
    child.lastPlot = child.plot;
  }

  /** 按系列分组，组内按该子层实际使用的 x 轴顺序连线。 */
  #groupRows(child: MarkCell<T>, visible: readonly Key[], x: Scale | undefined): Map<Key, MarkRow<T>[]> {
    const groups = new Map<Key, MarkRow<T>[]>();
    const merged = this.#mergeFor(child.decl);
    const spec = merged[child.decl.spec.series ?? this.#seriesChannel];
    const ordinal = typeof x?.bandwidth === 'function';
    const sharedField = merged.x?.field === this.#merged.x?.field;
    const graphX = this.#resolve().scales.x;
    const sharedNumericOrder = !ordinal && sharedField && graphX && !graphX.bandwidth;
    const ordered = sharedNumericOrder && !this.#windowRange ? this.#inXOrder(visible) : visible;

    for (const key of ordered) {
      const datum = this.#rows.get(key);
      if (datum === undefined) continue;
      const index = this.#indexOf.get(key) ?? 0;
      const seriesKey = spec ? toKey(channelValue(spec, datum, index)) : ALL_SERIES;
      let bucket = groups.get(seriesKey);
      if (!bucket) {
        bucket = [];
        groups.set(seriesKey, bucket);
      }
      bucket.push({ key, datum, index, values: this.#valuesOf(datum, index, merged) });
    }

    // 图级类别窗口已按域顺序取行。未开窗口或子层另有横轴时，按实际域排序。
    if (ordinal && !(this.#window && sharedField && x === graphX)) {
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
  #inXOrder(visible: readonly Key[]): readonly Key[] {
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

  /**
   * 一批节点离场。
   *
   * 没配 `transition.exit`（或时长为 0）就是旧行为：`remove` 立刻销毁、`park` 立刻摘下来进池。
   * 配了就先把它们留在层上淡出，淡完再按 `mode` 收场。
   *
   * `#rank` 必须保留到真正摘除为止：`#insertPoint` 遇到 rank 表里没有的节点会当它
   * 「来路不明」直接停下，于是新节点被追加到层末尾、压到上层子层（线）上面——
   * 那正是「子层顺序」修复之前的样子。
   */
  /**
   * 逐帧推进过渡。
   *
   * 由 `App.onFrame` 调，帧时间戳由引擎给：测试用 `app.advance(t)` 就能把动画推到
   * 任意确定的位置，不需要 mock rAF、也不依赖真实耗时。
   * 返回 `true` 表示还有过渡在跑，rAF 链继续——即使这一帧一个属性都没变。
   *
   * 两条时间线各自独立（marks 与 guides），所以 `||` 不能短路：前一条在跑也照样要
   * 推进后一条，否则 guide 的首帧会晚一帧起算。
   */
  #step = (time: number): boolean => {
    const marks = this.#engine.step(time);
    const guides = this.#guideRenderer.step(time);
    return marks || guides;
  };

  /**
   * 请引擎画一帧。未挂载的 App 没有帧循环，交给调用方 `advance`。
   *
   * 不只是有过渡时才请：几何改完画布得跟着变。否则调用方只写了
   * `chart.setData(x).render()` 时，画面上还留着上一帧的像素。
   */
  #kick() {
    if (this.#app?.mounted) this.#app.requestRender();
  }

  /** 配置问题只报一次；同一个 key 反复报会把别的日志淹掉 */
  #warn(key: string, message: string) {
    if (!this.#warnings || this.#warned.has(key)) return;
    this.#warned.add(key);
    console.warn(`[rendx-chart-plugin] ${message}`);
  }

  /**
   * 位置通道没有标度时提示一句。
   *
   * 判据是**每个子层生效的那张表**，不是图级那份：子层可以在 `channels` 里自己补上
   * x 的标度，图级没有并不代表画不出来。只要有一个子层拿得到 x 的标度，就不算问题——
   * 否则组合图（柱 + 线各自声明通道）会被误报。
   */
  #warnMissingScales() {
    if (!this.#warnings) return;
    const tables = this.#cells.length === 0 ? [this.#merged] : this.#cells.map((cell) => this.#mergeFor(cell.decl));
    const declared = (name: 'x' | 'y') => tables.some((table) => table[name] !== undefined);
    const mapped = (name: 'x' | 'y') => tables.some((table) => table[name]?.scale !== undefined);
    if (!declared('x') && !declared('y')) {
      this.#warn('channels', '没有 x / y 通道：数据没有映射到画布。写 channels.x / channels.y（或 encoding + scales）。');
      return;
    }
    for (const name of ['x', 'y'] as const) {
      if (declared(name) && !mapped(name)) this.#warn(`scale:${name}`, `通道 ${name} 没有标度：marks 算不出坐标。补 channels.${name}.scale（传工厂则域随数据走）。`);
    }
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

    const onLayer = nodes.filter((node) => node.parent === layer).length;
    if (onLayer === 0) return;

    if (onLayer < BATCH_REMOVE) {
      for (const node of nodes) if (node.parent === layer) layer.remove(node);
      return;
    }

    const doomed = new Set<Node>(nodes);
    const keep = layer.children.filter((child) => !doomed.has(child as Node)) as Node[];
    // 层上有来路不明的节点时退回逐个删：宁可慢，也不能动别人的东西
    if (keep.length + onLayer !== layer.children.length) {
      for (const node of nodes) if (node.parent === layer) layer.remove(node);
      return;
    }

    layer.removeChildren();
    for (const child of keep) layer.add(child);
  }

  /** 清掉某个子层逐行 mark 的节点（含池），下次全部走 enter */
  #clearRowsOf(child: MarkCell<T>) {
    // 正在淡出的节点可能已经不在节点表里了，先按过渡表清一遍
    this.#engine.dropFadesOf(child, 'rows');
    this.#engine.dropUpdatesOf(child, () => true);
    const def = child.nodeDef;
    const nodes = [...child.rows.nodes.values()];
    for (const node of nodes) {
      def?.destroy?.(node);
      this.#rank.delete(node);
    }
    child.rows.nodes.clear();
    this.#detach(nodes);
    child.rows.join.reset();
    child.nodeDef = null;
  }

  /** 清掉某个子层系列 mark 的节点（含池） */
  #clearSeriesOf(child: MarkCell<T>) {
    this.#engine.dropFadesOf(child, 'series');
    this.#engine.dropSeriesUpdatesOf(child);
    if (child.series.nodes.size === 0) {
      child.series.join.reset();
      child.seriesDef = null;
      if (child.kind === 'series') child.kind = null;
      return;
    }
    const def = child.seriesDef;
    const nodes = [...child.series.nodes.values()];
    for (const node of nodes) {
      def?.destroy?.(node);
      this.#rank.delete(node);
    }
    child.series.nodes.clear();
    this.#detach(nodes);
    child.series.join.reset();
    child.seriesDef = null;
    if (child.kind === 'series') child.kind = null;
  }

  /** 登记一个子层；重名自动加序号，id 同时是节点名前缀 */
  #mount(spec: MarkSpec<T>): MarkSpecEntry<T> {
    const base = spec.id ?? spec.type;
    let id = base;
    for (let n = 2; this.#specs.some((decl) => decl.id === id); n += 1) id = `${base}#${n}`;
    const decl: MarkSpecEntry<T> = { id, type: spec.type, spec, merged: null };
    this.#specs.push(decl);
    return decl;
  }

  /** 建一份运行态：每声明 × 每面板一份 */
  #createCell(decl: MarkSpecEntry<T>, panel: FacetPanel): MarkCell<T> {
    return {
      childId: decl.id,
      panel: panel.id,
      id: panel.id === null ? decl.id : `${decl.id}@${panel.id}`,
      decl,
      kind: null,
      rows: { join: new Join<Key>({ maxParked: this.#maxParked }), nodes: new Map<Key, Node>() },
      series: { join: new Join<Key>({ maxParked: this.#maxParked }), nodes: new Map<Key, Node>() },
      exiting: new Map(),
      values: new Map(),
      seriesValues: new Map(),
      lastScales: null,
      layout: null,
      lastSignature: '',
      layoutChanged: false,
      nodeDef: null,
      seriesDef: null,
      plot: panel.plot,
      coord: this.#coordFor(panel.plot),
      lastPlot: null,
      resolved: null,
      hitRows: null,
    };
  }

  /** 摧掉一份运行态的全部节点；不动其它格 */
  #unmount(cell: MarkCell<T>) {
    this.#clearRowsOf(cell);
    this.#clearSeriesOf(cell);
  }

  beforeRestore() {
    this.#interaction.interrupt();
  }

  /**
   * `app.clear()` 之后调用：图表声明的五层都被清空了。
   *
   * 提示框 / 刷选框的池、guide 节点、过渡引擎里的节点引用全部作废；
   * spec、编码、标度都不动——它们是「要画什么」，节点是「已经画出来的那些」。
   * 丢掉之后立刻按同一份 spec 重画一遍：不重建的话画面是空白，
   * 控制台一句都没有，直到下一次改数据才恢复。
   */
  clear() {
    this.#interaction.clear();
    this.#guideRenderer.clear();
    for (const cell of this.#cells) this.#unmount(cell);
    this.#cells = [];
    this.#cellIndex.clear();
    this.#engine.clear();
    this.render();
  }

  dispose() {
    this.#offFrame?.();
    this.#offFrame = null;
    // 提示、刷选框与事件监听都是交互控制器的：它自己拔干净，插件不代管
    this.#interaction.dispose();
    this.#overlayLayer = null;
    for (const cell of this.#cells) this.#unmount(cell);
    this.#cells = [];
    this.#cellIndex.clear();
    this.#specs = [];
    this.#panels = [];
    this.#panelCache = null;
    this.#panelResolved.clear();
    this.#lastPlots = null;
    this.#engine.clear();
    this.#guideRenderer.clear();
    this.#rows.clear();
    this.#order.length = 0;
    this.#indexOf.clear();
    this.#categories = null;
    this.#domains.clear();
    this.#rank.clear();
    this.#app = null;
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
    for (const [name, field] of Object.entries(this.#encoding)) merged[name] = { field };
    for (const [name, spec] of Object.entries(this.#channels)) {
      merged[name] = { ...merged[name], ...spec };
    }
    for (const [name, scale] of Object.entries(this.#scalesIn)) {
      merged[name] = { ...(merged[name] ?? { field: name }), scale };
    }
    this.#merged = merged;
  }

  /**
   * 子层生效的通道表：在已合并好的图级通道上叠 `encoding` < `channels` < `scales`。
   *
   * 没写任何覆盖时直接返回图级那份（同一个对象），这样单 mark 的路径不多一次拷贝，
   * 也不多一次域聚合。
   */
  #mergeFor(decl: MarkSpecEntry<T>): Record<string, ChannelSpec<T>> {
    const spec = decl.spec;
    if (!spec.encoding && !spec.channels && !spec.scales) return this.#merged;
    const cache = decl.merged;
    if (cache && cache.version === this.#configVersion) return cache.channels;

    const merged: Record<string, ChannelSpec<T>> = { ...this.#merged };
    for (const [name, field] of Object.entries(spec.encoding ?? {})) merged[name] = { ...(merged[name] ?? {}), field };
    for (const [name, channel] of Object.entries(spec.channels ?? {})) merged[name] = { ...(merged[name] ?? { field: name }), ...channel };
    for (const [name, scale] of Object.entries(spec.scales ?? {})) merged[name] = { ...(merged[name] ?? { field: name }), scale };
    decl.merged = { version: this.#configVersion, channels: merged };
    return merged;
  }

  /** 子层的 encoding 表：mark 读 `ctx.encoding` 时看到的是自己那一份 */
  #encodingOf(decl: MarkSpecEntry<T>): Readonly<Record<string, string>> {
    const spec = decl.spec;
    return spec.encoding ? { ...this.#encoding, ...spec.encoding } : this.#encoding;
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
   * 域按通道缓存。平移只换 x 标度时，复用 y 域，避免重复扫描全量数据。
   */
  #resolve() {
    const cache = this.#resolved;
    if (cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion) return cache;
    const next = this.#resolveWith(this.#merged, '');
    this.#resolved = next;
    return next;
  }

  /**
   * 子层生效的标度：没写覆盖就直接用图级那份，不多聚合一次域。
   *
   * 只重算子层真正声明过的通道（`encoding` / `channels` / `scales` 里出现过的），
   * 其余通道直接复用图级那个**实例**。这不是省内存的小优化：x 轴若每个子层各建一份，
   * 两个实例的 domain 相等但对象不同，将来画轴 / 命中反查会拿错那一份。
   */
  #resolveOf(cell: MarkCell<T>) {
    const merged = this.#mergeFor(cell.decl);
    // 基线是这一格自己的标度：`free` 模式下每格的域不同，共用图级那份会把量纲画错
    const base = this.#resolvePanel(cell.panel);
    const plot = cell.plot ?? this.#coord?.plot ?? DRAWABLE;
    if (merged === this.#merged && base === this.#resolve()) return base;
    const cache = cell.resolved;
    if (cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion) return cache;

    const scales: Record<string, Scale> = { ...base.scales };
    const domains: Record<string, ChannelDomain> = { ...base.domains };
    const baselines: Record<string, number> = { ...base.baselines };

    const spec = cell.decl.spec;
    const owned = new Set([...Object.keys(spec.encoding ?? {}), ...Object.keys(spec.channels ?? {}), ...Object.keys(spec.scales ?? {})]);
    for (const name of owned) {
      delete scales[name];
      delete domains[name];
      delete baselines[name];
      const channel = merged[name];
      if (!channel) continue;
      if (channel.baseline !== undefined) baselines[name] = channel.baseline;
      const def = channel.scale;
      if (!def) continue;
      if (typeof def === 'function') {
        const domain = this.#domainOf(JSON.stringify([cell.childId, cell.panel]), name, channel, this.#indicesOf(cell.panel));
        if (!domain) continue;
        domains[name] = domain;
        // 位置标度的 range 常写成 `[0, plot.width]`：这一格多宽就交给它多宽
        scales[name] = def(domain, plot);
      } else {
        scales[name] = def;
      }
    }

    const next = { dataVersion: this.#dataVersion, configVersion: this.#configVersion, scales, domains, baselines };
    cell.resolved = next;
    return next;
  }

  /** 一组通道 → 标度。`scope` 只用来把域缓存分开：两个子层 / 两个面板可以给同名通道绑不同字段 */
  #resolveWith(merged: Record<string, ChannelSpec<T>>, scope: string, indices?: readonly number[], plot: PlotRect = this.#coord?.plot ?? DRAWABLE) {
    const scales: Record<string, Scale> = {};
    const domains: Record<string, ChannelDomain> = {};
    const baselines: Record<string, number> = {};
    for (const [name, spec] of Object.entries(merged)) {
      if (spec.baseline !== undefined) baselines[name] = spec.baseline;
      const def = spec.scale;
      if (!def) continue;
      if (typeof def === 'function') {
        const domain = this.#domainOf(scope, name, spec, indices);
        if (!domain) continue;
        domains[name] = domain;
        scales[name] = def(domain, plot);
      } else {
        scales[name] = def;
      }
    }

    return { dataVersion: this.#dataVersion, configVersion: this.#configVersion, scales, domains, baselines };
  }

  /** 对齐 channelDomain 的聚合输入，标度工厂和绘图区变化不影响域。 */
  #domainOf(scope: string, name: string, spec: ChannelSpec<T>, indices?: readonly number[]): ChannelDomain | undefined {
    const key = JSON.stringify([scope, name]);
    const cached = this.#domains.get(key);
    const { field, type, baseline } = spec;
    if (cached && cached.dataVersion === this.#dataVersion && cached.field === field && cached.type === type && cached.baseline === baseline) return cached.domain;
    const domain = indices ? channelDomain<number>({ ...spec, field: (index) => channelValue(spec, this.#data[index], index) }, indices) : channelDomain(spec, this.#data);
    if (!domain) {
      this.#domains.delete(key);
      return undefined;
    }
    this.#domains.set(key, { dataVersion: this.#dataVersion, field, type, baseline, domain });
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

    // domain 决定类别的可见性和顺序，每个类别下保留所有独立行键。
    if (typeof x.bandwidth === 'function') {
      const rows = this.#rowsByCategory();
      const keys: Key[] = [];
      for (const category of this.#categoryOrder(x).keys()) {
        const bucket = rows.get(category);
        if (bucket) for (const key of bucket) keys.push(key);
      }
      this.#windowRange = { start: 0, end: keys.length };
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
  #rowsByCategory() {
    const spec = this.#merged.x ?? { field: 'x' };
    const cache = this.#categories;
    if (cache && cache.dataVersion === this.#dataVersion && cache.field === spec.field) return cache.rows;
    const rows = new Map<Key, Key[]>();
    for (const key of this.#order) {
      const datum = this.#rows.get(key);
      if (datum === undefined) continue;
      const value = channelValue(spec, datum, this.#indexOf.get(key) ?? 0);
      if (value === null || value === undefined) continue;
      const category = toKey(value);
      const bucket = rows.get(category);
      if (bucket) bucket.push(key);
      else rows.set(category, [key]);
    }
    this.#categories = { dataVersion: this.#dataVersion, field: spec.field, rows };
    return rows;
  }

  /** x 通道值的升序索引：输入有序时只扫一遍，乱序才排序 */
  #sortedByX(): SortedIndex {
    const cache = this.#sorted;
    if (cache && cache.dataVersion === this.#dataVersion && cache.configVersion === this.#configVersion) return cache.index;

    const spec = this.#merged.x ?? { field: 'x' };
    const rows = this.#rows;
    const indexOf = this.#indexOf;
    const index = indexByValue(this.#order, (key) => {
      const datum = rows.get(key);
      if (datum === undefined) return undefined;
      return toNumber(channelValue(spec, datum, indexOf.get(key) ?? 0));
    });
    this.#sorted = { dataVersion: this.#dataVersion, configVersion: this.#configVersion, index };
    return index;
  }

  /** 第二遍的后半：只给窗口内的行解析通道值，全量解析是纯浪费 */
  #valuesOf(datum: T, index: number, merged: Record<string, ChannelSpec<T>>): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const name of Object.keys(merged)) {
      values[name] = channelValue(merged[name], datum, index);
    }
    return values;
  }
}

/** 创建图表插件 */
export function chartPlugin<T = Record<string, unknown>>(options?: ChartPluginOptions<T>): ChartPlugin<T> {
  return new ChartPlugin<T>(options);
}
