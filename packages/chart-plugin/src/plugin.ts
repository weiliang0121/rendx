import { Node } from '@weiliang0121/rendx-engine';

import { Join } from './channel/join';
import { GuideRenderer } from './guide/renderer';
import { ChannelResolver } from './internal/channels';
import { defaultDpr } from './internal/dpr';
import { FacetLayout } from './internal/facets';
import { validateChartId } from './internal/id';
import { MarkRenderer } from './internal/marks';
import { channelValues, ChartRows } from './internal/rows';
import { containsPoint, logicalHit } from './interaction';
import { ChartAccessibility } from './interaction/accessibility';
import { InteractionController } from './interaction/controller';
import { axisTooltipLines } from './interaction/tooltip';
import { builtinMarks, project } from './mark';
import { groupOffset } from './mark/bar';
import { lerpScales } from './scale/lerp';
import { scaleResolution } from './scale/resolution';
import { TransitionEngine } from './transition/engine';
import { SNAP_SCALE } from './transition/layout';

import type { ClipPath } from '@weiliang0121/rendx-core';
import type { App, Layer, Plugin, RectShape } from '@weiliang0121/rendx-engine';

import type { JoinResult, WindowRange } from './channel';
import type { GuideLayerName, GuideSpec } from './guide';
import type { FacetPanel, MarkCell, MarkSpecEntry } from './internal/state';
import type { BrushOptions, BrushSelection, ChartHit, HitOptions, HitQuery, HitRow, LogicalHit, TooltipOptions } from './interaction';
import type { ChartPluginOptions, ChartTransitionOptions, ChartWindowOptions, FacetOptions, MarkSpec } from './options';
import type { ResolutionOptions, ScaleResolution } from './scale/resolution';
import type { AnyMarkDefinition, ChannelDomain, ChannelSpec, Coord, Key, PlotRect, Scale, ScaleFactory } from './types';

export type { ChartPluginOptions, ChartTransitionOptions, ChartTransitionStep, ChartUpdateStep, ChartWindowOptions, FacetOptions, MarkSpec } from './options';

function chartLayers<P extends string>(name: P) {
  return {
    grid: `${name}:grid`,
    marks: `${name}:marks`,
    labels: `${name}:labels`,
    guides: `${name}:guides`,
    overlay: `${name}:overlay`,
  } as const;
}

/** 默认图表的五层。具名图表的实际层名通过实例的 layerNames 读取。 */
export const CHART_LAYERS = /* @__PURE__ */ chartLayers('chart');

// 只供声明式会话提交已校验的配置，避免将完整请求编译器带入低层插件。
export const APPLY_CHART = Symbol('applyChart');

const NO_JOIN: JoinResult<Key> = { keys: [], enter: [], reenter: [], update: [], park: [], remove: [], duplicate: [] };
const NO_NODES: ReadonlyMap<Key, Node> = new Map<Key, Node>();

/** 逻辑命中的查询条件；字段说明在 `HitOptions` 上 */
export type ChartHitOptions = HitOptions;

/**
 * 图表插件先聚合域，再按图级 x 域筛选候选行，最后由各子层更新几何。
 * 标度和域按数据与配置版本缓存。分面使用 free 时，各面板分别聚合域。
 * 图表不实现 serialize / deserialize。宿主可保存原始声明和数据集版本。
 */
export class ChartPlugin<T = Record<string, unknown>> implements Plugin {
  readonly name: string;
  readonly layerNames: Readonly<Record<keyof typeof CHART_LAYERS, string>>;
  readonly layers: { name: string; zIndex: number }[];

  #background?: string;
  #backgroundNode: Node<RectShape> | null = null;
  #restoreLayers: (() => void)[] = [];
  readonly #rows: ChartRows<T>;
  readonly #layout: FacetLayout<T>;
  readonly #channels: ChannelResolver<T>;
  readonly #marks: MarkRenderer<T>;
  #guideLayers: Partial<Record<GuideLayerName, Layer | null>> = {};
  /** 图表最上层，绘制悬停提示、准线与刷选框。 */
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
  readonly #accessibility?: ChartAccessibility;
  /** 子层的声明，按声明顺序；顺序即 z 序 */
  #specs: MarkSpecEntry<T>[] = [];
  /** 运行态：每个声明 × 每个面板一份，按「声明主序、面板次序」排列 */
  #cells: MarkCell<T>[] = [];
  /** 子层 id 与面板 id 共同定位一份运行态。 */
  #cellIndex = new Map<string, MarkCell<T>>();
  /** 配置问题是否提示；见 `ChartPluginOptions.warnings` */
  #warnings = true;
  /** 已经报过的问题：同一个问题反复报会把别的日志淹掉 */
  #warned = new Set<string>();
  /** 上一帧各面板的 plot：格 rect 变没变靠它判断 */
  #lastPlots: Readonly<Record<string, PlotRect>> | null = null;
  #maxParked: number | undefined;
  #transition: ChartTransitionOptions | null = null;
  /** 装上来的 App：`#kick` 用它请帧；退出后置空 */
  #app: App | null = null;
  /** 帧回调的退订函数 */
  #offFrame: (() => void) | null = null;

  constructor(options: ChartPluginOptions<T> = {}) {
    const { id } = options;
    validateChartId(id);
    this.name = id === undefined ? 'chart' : `chart:${id}`;
    this.layerNames = id === undefined ? CHART_LAYERS : chartLayers(this.name);
    this.layers = Object.values(this.layerNames).map((name, zIndex) => ({ name, zIndex }));
    this.#background = options.background;
    this.#maxParked = options.performance?.maxParked;
    if (options.guides) this.#guides = options.guides;
    if (options.transition) this.#transition = options.transition;
    if (options.tooltip) this.#tooltip = options.tooltip;
    if (options.brush) this.#brushOptions = options.brush;
    if (options.warnings !== undefined) this.#warnings = options.warnings;
    // 单 mark 就是「只有一个子层」：两种写法走同一套代码，不存在第二份 render
    const specs: readonly MarkSpec<T>[] = options.children?.length ? options.children : [{ type: options.markType || 'bar' }];
    for (const spec of specs) this.#mount(spec);

    this.#rows = new ChartRows(options);
    this.#layout = new FacetLayout(this.#rows, options);
    this.#channels = new ChannelResolver(this.#rows, this.#layout, options);
    this.#engine = new TransitionEngine<T>({
      options: () => this.#transition,
      cells: () => this.#cells,
      coordFor: (plot) => this.#layout.coordFor(plot),
      detach: (nodes) => this.#marks.detach(nodes),
      forgetRank: (node) => this.#marks.forgetRank(node),
      onLayoutFrame: (plotsMoved, finished) => {
        // 格 rect 也在动：裁剪框跟着换（同一个 ClipPath 对象，改 path 即全层生效）
        if (plotsMoved) this.#updateClip();
        // 轴、网格、图例按混合标度重算：那几帧里刻度与柱高必须对得上
        this.#guideRenderer.render();
        if (finished) this.#interaction.refresh();
      },
    });

    this.#marks = new MarkRenderer(this.#engine, this.#rows, this.#channels, options);
    for (const def of builtinMarks) this.register(def as AnyMarkDefinition<T>);
    for (const def of options.marks ?? []) this.register(def);

    this.#guideRenderer = new GuideRenderer({
      coord: () => this.#layout.coord,
      panels: () => this.#layout.panels,
      plotOf: (panel) => this.#plotOf(panel),
      coordFor: (plot) => this.#layout.coordFor(plot),
      panelScales: (panel) => this.#guideScales(panel),
      childScales: (panel) => this.#guideScalesFor(panel),
      layer: (name) => this.#guideLayers[name] ?? null,
      guides: () => this.#guides,
      transition: () => this.#transition,
      edge: () => this.#layout.facet?.guides === 'edge',
      columns: () => this.#layout.facet?.columns ?? 1,
      titleStyle: () => this.#layout.facet?.titleStyle,
    });
    this.#interaction = new InteractionController<T>({
      name: this.name,
      app: () => this.#app,
      overlay: () => this.#overlayLayer,
      tooltip: () => this.#tooltip,
      tooltipLines: (hit) => this.#tooltipLines(hit),
      brush: () => this.#brushOptions,
      hitTest: (px, py, hitOptions) => this.hitTest(px, py, hitOptions),
      panelAt: (px, py) => this.#panelAt(px, py),
      plotAt: (panel) => this.#plotAt(panel),
      queryOf: (panel, hitOptions, target) => this.#queryOf(panel, hitOptions, target),
      panels: () => this.#layout.panels,
      kick: () => this.#kick(),
    });

    if (options.accessibility) {
      this.#accessibility = new ChartAccessibility(options.accessibility, {
        plot: () => this.#layout.coord?.plot,
        panels: () => this.#navigationPanels(),
        describe: ({ panel, query, row, x, y }) => {
          const hit = this.#makeHit({ panel, query }, { rows: [row], x: row.values.x, y: row.values.y }, x, y);
          return hit ? this.#tooltipLines(hit) : [];
        },
      });
    }
  }

  validateInstall(app: App) {
    if (this.#app && this.#app !== app) throw new Error(`Plugin "${this.name}" is already installed in another App.`);
    // 旧用法允许用户提前创建 chart:* 层。具名实例必须独占本次申请的五层。
    if (this.name === 'chart') return;
    if (app.getPlugin(this.name)) throw new Error(`Plugin "${this.name}" is already registered. Choose a unique chart id.`);
    for (const { name } of this.layers) {
      if (app.getLayer(name)) throw new Error(`Layer "${name}" already exists. Choose a unique chart id.`);
    }
  }

  install(app: App) {
    if (this.#app === app) return;
    const names = this.layerNames;
    this.#marks.layer = app.getLayer(names.marks) ?? null;
    this.#overlayLayer = app.getLayer(names.overlay) ?? null;
    this.#guideLayers = {
      grid: app.getLayer(names.grid) ?? null,
      labels: app.getLayer(names.labels) ?? null,
      guides: app.getLayer(names.guides) ?? null,
    };
    for (const name of Object.values(names)) {
      const layer = app.getLayer(name);
      if (!layer) continue;
      // 用户预建或与其他插件共享的层在本图卸载后仍然存在。
      const { independentTransform, ownPointerEvents, culling } = layer;
      this.#restoreLayers.push(() => {
        layer.independentTransform = independentTransform;
        layer.worldMatrixNeedUpdate = true;
        layer.setPointerEvents(ownPointerEvents);
        layer.culling = culling;
      });
      // 图表的坐标全部来自 scale / coord 映射，与 scene 矩阵无关：
      // 即便同一个 App 里装了 zoom-plugin，也不该把图缩放
      layer.independentTransform = true;
      layer.worldMatrixNeedUpdate = true;
      // 只有 marks 接受指针，标签层与坐标轴层不参与命中
      if (name !== names.marks) layer.setPointerEvents(false);
      // 标签数量受刻度上限控制，覆盖层节点较少，跳过逐节点的视口剔除。
      if (name === names.labels || name === names.overlay) layer.culling = false;
    }
    this.#app = app;
    // 刷选占用指针通道：同一 App 里装了 drag / selection 也要让路，优先级写在注册里
    if (this.#brushOptions) app.interaction.register(this.name, { channels: ['pointer-exclusive'], priority: 25 });
    this.#interaction.bind(app);
    // 逐帧推进过渡：引擎在 tick 之后、绘制之前调它，改完 opacity 当帧就画出来
    this.#offFrame = app.onFrame(this.#step);
    this.render();
    this.#accessibility?.bind(app);
  }

  /** 会话只更新绘图声明。实例名、行键、监听器和键盘控件在挂载期间不变。 */
  [APPLY_CHART](next: ChartPluginOptions<T>, reusable: ReadonlySet<string>, resetBrush: boolean, keepPlots: boolean) {
    const selection = this.brushSelection;
    const plot = selection && this.#layout.panels.find((p) => p.id === selection.panel)?.plot;
    if (this.#background !== next.background) {
      this.#clearBackground();
      this.#background = next.background;
    }
    this.#tooltip = next.tooltip ?? null;
    this.#brushOptions = next.brush ?? null;
    // 每次编译都会生成新坐标系。相同分面仍从上次绘制的位置开始重排。
    const lastPlots = keepPlots ? this.#lastPlots : null;
    this.setData(next.data!)
      .setCoord(next.coord!)
      .setFacet(next.facet ?? null)
      .setChannels(next.channels!)
      .setSeriesChannel(next.series ?? 'series')
      .setWindow(next.window ?? null)
      .setGuides(next.guides ?? []);
    this.#lastPlots = lastPlots;

    // 按新声明顺序重新对齐。相同图形仍用原来的节点，但 update 读本次编译的字段与分类色映射。
    this.#specs = [];
    for (const spec of next.children!) this.#mount(spec);
    const byId = new Map(this.#specs.map((decl) => [decl.id, decl]));
    for (const cell of this.#cells) {
      const decl = byId.get(cell.childId);
      if (!decl) continue;
      const def = decl.spec.definition;
      if (def && reusable.has(decl.id)) {
        if (def.series && cell.seriesDef === cell.decl.spec.definition) cell.seriesDef = def;
        if (!def.series && cell.nodeDef === cell.decl.spec.definition) cell.nodeDef = def;
      }
      cell.decl = decl;
    }
    this.setClip(next.clip ?? true);
    if (!this.#app) return;
    if (resetBrush) this.clearBrush();
    this.render();
    this.#interaction.reconcileBrush(plot);
  }

  /** 注册一种 mark 类型 */
  register(def: AnyMarkDefinition<T>) {
    this.#marks.registry.set(def.type, def);
    return this;
  }

  /** 传入新数组更新数据，节点按 key 复用。传回原数组不会使数据缓存失效。 */
  setData(data: readonly T[]) {
    this.#rows.setData(data);
    return this;
  }

  setKey(key: (datum: T, index: number) => Key) {
    this.#rows.setKey(key);
    return this;
  }

  setEncoding(encoding: Record<string, string>) {
    this.#channels.configure({ encoding });
    return this;
  }

  /** 换通道配置。工厂默认从数据聚合域，也可以直接传入标度实例。 */
  setChannels(channels: Record<string, ChannelSpec<T>>) {
    this.#channels.configure({ channels });
    return this;
  }

  /** 换标度。缩放只改变 domain，场景矩阵不动。 */
  setScales(scales: Record<string, Scale | ScaleFactory>) {
    this.#channels.configure({ scales });
    return this;
  }

  setCoord(coord: Coord) {
    this.#layout.coord = coord;
    this.#channels.invalidateLayout();
    this.#lastPlots = null;
    return this;
  }

  /**
   * 换 facet 配置；传 `null` 关掉就回到「一张图一块 plot」。
   *
   * 需要再调一次 `render()`。面板集合可能整个换掉，多出来的 cell 会整批卸掉重建。
   */
  setFacet(facet: FacetOptions<T> | null) {
    const regrouped = this.#layout.facet?.field !== facet?.field;
    this.#layout.facet = facet;
    this.#channels.invalidateLayout(regrouped);
    this.#lastPlots = null;
    return this;
  }

  setMarkType(type: string) {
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
      this.#marks.unmount(cell);
      this.#cellIndex.delete(key);
    }
    this.#cells = this.#cells.filter((cell) => cell.decl !== decl);
    this.#specs.splice(index, 1);
    return this;
  }

  /** 换系列通道名：折线/面积按这个通道分组，一个系列一个节点 */
  setSeriesChannel(name: string) {
    this.#channels.series = name;
    return this;
  }

  /** 开关窗口。传 `null` 关掉就是全量绘制。 */
  setWindow(window: ChartWindowOptions | null) {
    this.#rows.window = window;
    return this;
  }

  /**
   * 开关 plot 裁剪。需要再调一次 `render()` 才会生效。
   *
   * 关掉时必须把已有节点上的引用**移除**：裁剪是节点上的一个属性，不是渲染器开关，
   * 只改一个布尔值会让旧节点继续带着 `clip-path`。
   */
  setClip(enabled: boolean) {
    this.#marks.setClip(enabled, this.#cells);
    return this;
  }

  /** 当前的 plot 裁剪路径；自建 mark 若自己平移/旋转了节点，需要用反变换后的矩形 */
  get plotClip(): ClipPath | null {
    return this.#marks.clipPath;
  }

  #updateClip() {
    const { coord, panels } = this.#layout;
    if (!coord) return;
    this.#marks.updateClip(panels.length === 0 ? [coord.plot] : panels.map((panel) => this.#plotOf(panel)), this.#specs, panels);
  }

  #renderBackground({ x, y, width, height }: PlotRect) {
    const grid = this.#guideLayers.grid;
    if (!grid || this.#background === undefined) return;
    if (!this.#backgroundNode) {
      const node = Node.create('rect', { fill: this.#background });
      node.setPointerEvents(false);
      grid.add(node, 0);
      this.#backgroundNode = node;
    }
    const shape = this.#backgroundNode.shape;
    if (shape.x !== x || shape.y !== y || shape.width !== width || shape.height !== height) shape.from(x, y, width, height);
  }

  #clearBackground() {
    const node = this.#backgroundNode;
    if (!node) return;
    node.parent?.remove(node);
    node.dispose();
    this.#backgroundNode = null;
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
    return this.#layout.facet ? this.#layout.panels.map((panel) => panel.id).filter((id) => id !== null) : [];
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

  /** 图级窗口区间，不包含各系列额外补入的邻点。没开窗口时为 `null`。 */
  get windowRange(): WindowRange | null {
    return this.#rows.windowRange;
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
    this.#rows.sync();
    const cell = this.#cell(id, panel);
    return cell ? this.#channels.resolveOf(cell).scales : this.#channels.resolve().scales;
  }

  /** 某个子层的域；双轴图看这个判两条轴各自的上下界 */
  domainsOf(id?: string, panel?: string): Readonly<Record<string, ChannelDomain>> {
    this.#rows.sync();
    const cell = this.#cell(id, panel);
    return cell ? this.#channels.resolveOf(cell).domains : this.#channels.resolve().domains;
  }

  /** 面板 → cell 对齐：多了面板就补 cell，少了就整批卸掉 */
  #syncPanels() {
    if (!this.#layout.coord) return;
    const changed = this.#layout.sync();
    // removeMark 已同步卸载，只有新增声明或布局变化需要对齐。自定义坐标工厂仍逐帧调用。
    if (!changed && !this.#layout.facet?.coord && this.#cells.length === this.#specs.length * this.#layout.panels.length) return;

    const cells: MarkCell<T>[] = [];
    const used = new Set<MarkCell<T>>();
    for (const decl of this.#specs) {
      for (const panel of this.#layout.panels) {
        const key = JSON.stringify([decl.id, panel.id]);
        let cell = this.#cellIndex.get(key);
        if (!cell) {
          cell = this.#createCell(decl, panel);
          this.#cellIndex.set(key, cell);
        }
        cell.plot = panel.plot;
        cell.coord = this.#layout.coordFor(panel.plot);
        cells.push(cell);
        used.add(cell);
      }
    }
    for (const [key, cell] of [...this.#cellIndex]) {
      if (used.has(cell)) continue;
      this.#marks.unmount(cell);
      this.#cellIndex.delete(key);
    }
    this.#cells = cells;
  }

  /** 某一面板这一帧的 plot：重排中返回插值结果 */
  #plotOf(panel: FacetPanel): PlotRect {
    return panel.id === null ? panel.plot : this.#engine.plotOf(panel.id, panel.plot);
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

  /** 传给标度工厂的域，包括显式域与数据聚合结果。 */
  get domains(): Readonly<Record<string, ChannelDomain>> {
    this.#rows.sync();
    return this.#channels.resolve().domains;
  }

  /** 当前生效的标度 */
  get scales(): Readonly<Record<string, Scale>> {
    this.#rows.sync();
    return this.#channels.resolve().scales;
  }

  /**
   * 当前每个位置标度在真实像素上的可表达性。
   *
   * 只报告、不改写，也不拦绘制：`level` 为 `warn` 时调用方照样可以画，
   * 窗口化与聚合同样交给调用方决定。框架只回答“这个映射在这段像素里还能不能分辨”。
   * 判定口径（`step` 决定寻址、`bandwidth` 决定成像）见 `scaleResolution`。
   */
  resolution(options: ResolutionOptions = {}): Readonly<Record<string, ScaleResolution>> {
    this.#rows.sync();
    const dpr = options.dpr ?? defaultDpr();
    const out: Record<string, ScaleResolution> = {};
    for (const [name, scale] of Object.entries(this.#channels.resolve().scales)) out[name] = scaleResolution(scale, { ...options, dpr });
    return out;
  }

  /** 按 key 反查一行数据 */
  rowOf(key: Key) {
    this.#rows.sync();
    const index = this.#rows.indexOf(key);
    return index === undefined ? undefined : this.#rows.snapshot[index];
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
    const layer = this.#marks.layer;
    const coord = this.#layout.coord;
    // 装配问题不等于「没有数据」：不提示的话画面上只有一张白纸，控制台一句都没有
    if (!layer) this.#warn('install', '还没 install：render() 没有层可画。先 app.use(chartPlugin({...})) 再由引擎调 install。');
    else if (!coord) this.#warn('coord', '没有 coord：整张图什么都不画。传 cartesian(plot) 或 polar({...})。');
    if (!layer || !coord) return this;

    this.#rows.sync();
    // 面板与 cell 先对齐：多了面板就补 cell，少了就整批卸掉（各自带自己的 join 与节点表）
    this.#syncPanels();
    // 通道配了字段却没有标度：这些值永远到不了 mark，画面上是白纸
    this.#warnMissingScales();
    // 所有子层共用图级窗口，子层只覆盖自己声明的通道。
    const { scales } = this.#channels.resolve();
    const visible = this.#rows.visibleKeys(scales.x, this.#channels.merged.x);
    const plots = this.#layout.plotMap();
    this.#engine.setGraphLayout(this.#engine.layoutFor(this.#engine.lastGraphScales, scales, this.#lastPlots, plots));
    // 先确定本轮重排的起点，首帧裁剪框与图形使用相同的面板位置。
    this.#updateClip();
    this.#marks.render(this.#cells, this.#specs, visible, this.#layout.visibleByPanel(visible));
    this.#engine.commitGraphScales(scales);
    this.#lastPlots = plots;

    // guides 依赖标度与 plot：marks 算完再来一遍，刻度位置和柱子必然是同一套映射
    this.#renderBackground(coord.plot);
    this.#guideRenderer.render();

    // 数据或布局变了：提示按新标度重算一遍，不然它会停在旧值上（刷选进行中时不弹）
    this.#interaction.refresh();
    this.#accessibility?.refresh();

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
    return hit && this.#makeHit(context, hit, px, py);
  }

  #makeHit(context: { panel: FacetPanel; query: HitQuery }, hit: LogicalHit, px: number, py: number): ChartHit<T> | null {
    const primary = hit.rows[0];
    const index = this.#rows.indexOf(primary.key);
    if (index === undefined) return null;
    const datum = this.#rows.snapshot[index];
    if (datum === undefined) return null;

    // 每个子层里这一行的通道值：柱 + 线的组合图因此一次能拿到两列数
    const values: Record<string, Readonly<Record<string, unknown>>> = {};
    for (const cell of this.#cells) {
      if (cell.panel !== context.panel.id) continue;
      values[cell.childId] = channelValues(datum, index, this.#channels.mergedFor(cell.decl));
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
  #panelAt(px: number, py: number, id?: string): FacetPanel | undefined {
    this.#rows.sync();
    this.#syncPanels();
    if (id !== undefined) return this.#layout.panels.find((item) => item.id === id);
    return this.#layout.panels.find((item) => containsPoint(this.#plotOf(item), px, py));
  }

  #plotAt(panel: string | null): PlotRect | null {
    const found = this.#layout.panels.find((item) => item.id === panel);
    return found ? this.#plotOf(found) : null;
  }

  #hitContext(px: number, py: number, options: ChartHitOptions): { panel: FacetPanel; query: HitQuery } | null {
    const panel = this.#panelAt(px, py, options.panel);
    if (!panel) return null;
    const query = this.#queryOf(panel, options);
    return query ? { panel, query } : null;
  }

  #isGroupedBar(cell: MarkCell<T> | undefined) {
    if (cell?.decl.type !== 'bar') return false;
    const definition = cell.decl.spec.definition ?? this.#marks.registry.get(cell.decl.type);
    return definition && SNAP_SCALE in definition && definition[SNAP_SCALE] === 'color';
  }

  #tooltipLines(hit: ChartHit<T>) {
    const driver = this.#hitCell(hit.panel, this.#tooltip?.hit ?? {});
    const mode = driver?.decl.type === 'heatmap' ? 'heatmap' : this.#isGroupedBar(driver) ? 'grouped' : undefined;
    return axisTooltipLines(
      hit,
      this.#guides,
      driver?.childId,
      (child, axis) => {
        const cell = this.#cell(child, hit.panel);
        return cell && this.#channels.resolveOf(cell).scales[axis];
      },
      mode,
    );
  }

  *#navigationPanels() {
    const options = this.#tooltip?.hit ?? {};
    for (const panel of this.#layout.panels) {
      if (options.panel !== undefined && panel.id !== options.panel) continue;
      const query = this.#queryOf(panel, options, true);
      if (query) yield { panel, query };
    }
  }

  #hitCell(panel: string | null, options: ChartHitOptions) {
    const axis = options.axis ?? 'x';
    return this.#cells.find((item) => item.panel === panel && (options.by === undefined ? this.#channels.resolveOf(item).scales[axis] : item.childId === options.by));
  }

  /**
   * 一个面板的命中输入。
   *
   * 驱动子层默认取第一个带这个通道标度的子层；重排进行中交给它**混合标度**，
   * 这样命中的是画面上那一列，而不是 600ms 后才会到的那一列（与 guides 同一口径）。
   */
  #queryOf(panel: FacetPanel, options: ChartHitOptions, target = false): HitQuery | null {
    const axis = options.axis ?? 'x';
    const cell = this.#hitCell(panel.id, options);
    if (!cell) return null;

    const resolved = this.#channels.resolveOf(cell);
    // 键盘按目标数据行浏览，不在过渡的每一帧改变可读顺序。
    const layout = target ? null : cell.layout;
    const scales = layout ? lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout)) : resolved.scales;
    const plot = target ? panel.plot : this.#plotOf(panel);
    const cache = this.#hitRowsOf(cell);
    // 与 render 共用图级窗口，按子层自己的标度反解命中位置。
    const candidates = this.#rows.visibleKeys(this.#channels.resolve().scales.x, this.#channels.merged.x);
    const visible = cell.kind === 'series' ? this.#channels.seriesKeys(cell, candidates) : candidates;
    // 缓存只含本面板的行。全量时直接使用，开窗口时按图级可见顺序取交集。
    let rows: readonly HitRow[];
    if (visible === this.#rows.order) {
      rows = cache.all;
    } else {
      const picked: HitRow[] = [];
      for (const key of visible) {
        const row = cache.byKey.get(key);
        if (row !== undefined) picked.push(row);
      }
      rows = picked;
    }
    return { coord: this.#layout.coordFor(plot), scales, rows, axis, radius: options.radius, cell: cell.decl.type === 'heatmap' };
  }

  /**
   * 一个 cell 的命中行表，按「数据版本 + 通道版本」缓存。
   *
   * 分面时使用与绘制相同的 key 归属，指针移动不需要重复筛选全表。
   */
  #hitRowsOf(cell: MarkCell<T>): { dataVersion: number; configVersion: number; all: readonly HitRow[]; byKey: Map<Key, HitRow> } {
    const cached = cell.hitRows;
    if (cached && cached.dataVersion === this.#rows.version && cached.configVersion === this.#channels.version) return cached;

    const merged = this.#channels.mergedFor(cell.decl);
    // 分组柱从第一帧起使用目标色域。缓存时排除没有槽位的行，指针、刷选和键盘共用。
    const grouped = this.#isGroupedBar(cell);
    const color = grouped ? this.#channels.resolveOf(cell).scales.color : undefined;
    const all: HitRow[] = [];
    const byKey = new Map<Key, HitRow>();
    const rows = this.#rows;
    const layout = this.#layout;
    for (const key of rows.order) {
      if (cell.panel !== null && layout.panelOf(key) !== cell.panel) continue;
      const index = rows.indexOf(key)!;
      const datum = rows.snapshot[index];
      if (datum === undefined) continue;
      const row: HitRow = { key, index, values: channelValues(datum, index, merged) };
      if (grouped && groupOffset(color, row.values.color) === undefined) continue;
      all.push(row);
      byKey.set(key, row);
    }

    const next = { dataVersion: this.#rows.version, configVersion: this.#channels.version, all, byKey };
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
      return layout ? lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout)) : this.#channels.resolveOf(found).scales;
    };
  }

  /**
   * guide 读的标度：**这一格**的。
   *
   * 不写 `child` 的轴与网格读取当前面板第一个子层的有效标度，包含该层覆盖的通道。
   * 重排进行中返回「旧 → 新」的混合标度，
   * 与这一格的 mark 用同一份记录，所以那几帧里刻度位置与柱高始终对得上。
   */
  #guideScales(panel: FacetPanel): Readonly<Record<string, Scale>> {
    const cell = this.#cell(undefined, panel.id);
    if (cell) {
      const layout = cell.layout;
      return layout ? lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout)) : this.#channels.resolveOf(cell).scales;
    }
    // 一个 cell 都没有（空数据 / 没有子层）：退回图级，别让轴整条消失
    const layout = this.#engine.graphLayout;
    if (layout && this.#layout.facet?.scales !== 'free') return lerpScales(layout.from, layout.to, this.#engine.layoutProgress(layout));
    return this.#channels.resolvePanel(panel.id).scales;
  }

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
    const tables = this.#cells.length === 0 ? [this.#channels.merged] : this.#cells.map((cell) => this.#channels.mergedFor(cell.decl));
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

  /** 登记一个子层；重名自动加序号，id 同时是节点名前缀 */
  #mount(spec: MarkSpec<T>): MarkSpecEntry<T> {
    if (spec.definition && spec.definition.type !== spec.type) {
      throw new TypeError(`Mark definition type "${spec.definition.type}" does not match mark type "${spec.type}".`);
    }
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
      coord: this.#layout.coordFor(panel.plot),
      lastPlot: null,
      resolved: null,
      hitRows: null,
    };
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
    this.#clearBackground();
    this.#guideRenderer.clear();
    for (const cell of this.#cells) this.#marks.unmount(cell);
    this.#cells = [];
    this.#cellIndex.clear();
    this.#engine.clear();
    this.render();
  }

  dispose() {
    this.#offFrame?.();
    this.#offFrame = null;
    // 提示、刷选框与事件监听都是交互控制器的：它自己拔干净，插件不代管
    this.#accessibility?.dispose();
    this.#interaction.dispose();
    if (this.#brushOptions) this.#app?.interaction.unregister(this.name);
    this.#clearBackground();
    this.#overlayLayer = null;
    for (const cell of this.#cells) this.#marks.unmount(cell);
    this.#cells = [];
    this.#cellIndex.clear();
    this.#layout.clear();
    this.#lastPlots = null;
    this.#engine.clear();
    this.#guideRenderer.clear();
    this.#guideLayers = {};
    this.#rows.clear();
    this.#channels.clear();
    this.#marks.dispose();
    for (const restore of this.#restoreLayers) restore();
    this.#restoreLayers = [];
    this.#app = null;
  }
}

/** 创建图表插件 */
export function chartPlugin<T = Record<string, unknown>>(options?: ChartPluginOptions<T>): ChartPlugin<T> {
  return new ChartPlugin<T>(options);
}
