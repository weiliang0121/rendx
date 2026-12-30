import { samePlot, scaleSignature } from '../transition/layout';
import { channelValues } from './rows';

import type { ClipPath } from '@weiliang0121/rendx-core';
import type { Layer, Node } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions, ChartTransitionOptions } from '../options';
import type { TransitionEngine } from '../transition/engine';
import type { AnyMarkDefinition, Coord, Key, MarkContext, MarkDefinition, MarkRow, PlotRect, Scale, SeriesMarkDefinition } from '../types';
import type { ChannelResolver } from './channels';
import type { ChartRows } from './rows';
import type { FacetPanel, MarkCell, MarkSpecEntry } from './state';

/** 超过这个数量就走 `removeChildren` 批量摘，否则逐个删（省一次全层扫描） */
const BATCH_REMOVE = 32;

/**
 * 裁剪 id 的序号。
 *
 * 必须**每个插件实例**一个，不能是写死的常量：SVG 的 `url(#id)` 在全文档范围解析，
 * 一个页面挂两张图时，第二张图的 marks 会引用到第一张图的裁剪框，按别人的 plot 矩形裁。
 */
let clipSeq = 0;

function updateClipPath(clip: ClipPath | undefined | null, path: string): ClipPath {
  if (!clip) return { id: `rendx-chart-clip-${(clipSeq += 1)}`, path };
  if (clip.path !== path) clip.path = path;
  return clip;
}

/** 维护 marks 层上的节点。每个子层与面板各自 join，最终按声明和数据顺序绘制。 */
export class MarkRenderer<T> {
  readonly #engine: TransitionEngine<T>;
  readonly #rows: ChartRows<T>;
  readonly #channels: ChannelResolver<T>;
  readonly #transition: ChartTransitionOptions | null;
  readonly registry = new Map<string, AnyMarkDefinition<T>>();
  layer: Layer | null = null;
  // 退场期间保留顺序，过渡引擎在节点真正销毁时调用 forgetRank。
  readonly #rank = new Map<Node, number>();
  #clip: boolean;
  #clipPath: ClipPath | null = null;
  #panelClips: Map<string | null, ClipPath> | null = null;

  constructor(engine: TransitionEngine<T>, rows: ChartRows<T>, channels: ChannelResolver<T>, options: Pick<ChartPluginOptions<T>, 'clip' | 'transition'>) {
    this.#engine = engine;
    this.#rows = rows;
    this.#channels = channels;
    this.#transition = options.transition ?? null;
    this.#clip = options.clip ?? true;
  }

  get clipPath() {
    return this.#clipPath;
  }

  #definition(decl: MarkSpecEntry<T>) {
    const local = decl.spec.definition;
    return local?.type === decl.type ? local : this.registry.get(decl.type);
  }

  setClip(enabled: boolean, cells: readonly MarkCell<T>[]) {
    if (this.#clip === enabled) return;
    this.#clip = enabled;
    if (enabled) return;
    // 池里的节点还会复用，关掉裁剪时一并移除它们的引用。
    if (!cells.some((cell) => cell.decl.spec.clip)) this.#clipPath = null;
    for (const cell of cells) {
      if (cell.decl.spec.clip) continue;
      for (const node of cell.rows.nodes.values()) node.attrs.unclip();
      for (const node of cell.series.nodes.values()) node.attrs.unclip();
    }
  }

  /**
   * plot 矩形的裁剪路径，每帧一次。
   *
   * 矩形只在 plot 变化时改 `path`，对象本身和 id 不变：节点比的是引用，路径变了也不需要重新挂。
   * 两个后端对坐标系的解释一致——`clip` 路径按**节点本地坐标**解释（canvas 在
   * `setTransform` 之后才 `ctx.clip`，SVG 是 `userSpaceOnUse`），而内置 mark 全是单位矩阵，
   * 所以 plot 矩形可以直接当本地矩形用。
   */
  updateClip(plots: readonly PlotRect[], declarations: readonly MarkSpecEntry<T>[], panels: readonly FacetPanel[]) {
    if (!this.#clip && !declarations.some((decl) => decl.spec.clip)) {
      this.#clipPath = null;
      this.#panelClips = null;
      return;
    }
    const paths = plots.map(({ x, y, width, height }) => `M${x} ${y} L${x + width} ${y} L${x + width} ${y + height} L${x} ${y + height} Z`);
    this.#clipPath = updateClipPath(this.#clipPath, paths.join(' '));
    // 全量系列、补边和预取都可能带入域外数据。使用所有面板的并集会让线段穿入相邻格。
    const window = this.#rows.window;
    if (panels.length > 1 && (window?.pad || window?.overscan || declarations.some((decl) => this.#definition(decl)?.series))) {
      this.#panelClips = new Map(panels.map(({ id }, i) => [id, updateClipPath(this.#panelClips?.get(id), paths[i])]));
    } else this.#panelClips = null;
  }

  /** 把本帧的裁剪挂到节点上；已经挂过同一个对象就什么也不做 */
  #attachClip(node: Node, child: MarkCell<T>) {
    const clip = (child.decl.spec.clip ?? this.#clip) ? (this.#panelClips?.get(child.panel) ?? this.#clipPath) : null;
    if (!clip) {
      // 子层自己关掉时要把旧引用清掉：裁剪是节点上的属性，不是渲染器开关
      if (node.attrs.clipPath) node.attrs.unclip();
      return;
    }
    if (node.attrs.clipPath === clip) return;
    node.attrs.clip(clip);
  }

  render(cells: readonly MarkCell<T>[], declarations: readonly MarkSpecEntry<T>[], visible: readonly Key[], byPanel: ReadonlyMap<string, readonly Key[]> | null) {
    const layer = this.layer;
    if (!layer) return;
    const channels = this.#channels;
    // 声明、面板和 join 共同决定绘制顺序，复用节点也要跟着重排。
    // 顺序没变时只推进游标。出现第一个错位后才记录待重排的后缀。
    let aligned = 0;
    const suffix: Node[] = [];
    const recordOrder = (node: Node) => {
      if (node.parent !== layer) return;
      if (suffix.length === 0 && layer.children[aligned] === node) aligned++;
      else suffix.push(node);
    };
    for (const cell of cells) {
      const def = this.#definition(cell.decl);
      if (!def) continue;
      const resolved = channels.resolveOf(cell);
      // 重排记录按 cell 算一次：marks 与读这一格的 guides 共用它，进度自然一致
      cell.layout = this.#engine.layoutFor(cell.lastScales, resolved.scales, null, null);
      const ctx: MarkContext = { coord: cell.coord as Coord, scales: resolved.scales, encoding: channels.encodingOf(cell.decl), baselines: resolved.baselines };
      const keys = cell.panel === null ? visible : (byPanel?.get(cell.panel) ?? []);
      const order = cells.length === 1 ? null : declarations.indexOf(cell.decl);
      if (def.series) this.#renderSeries(layer, cell, order, def, ctx, keys, recordOrder);
      else this.#renderRows(layer, cell, order, def, ctx, keys, recordOrder);
    }
    if (suffix.length) this.#syncDrawOrder(layer, aligned, suffix);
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
   *
   * 层的绘制顺序就是 `children` 的顺序，所以第 i 个子层的节点必须落在
   * 「i 之前的子层节点之后、i 之后的子层节点之前」。从末尾往前走，跳过上层子层的节点即可——
   * 典型的柱 + 线只有一个节点要跳过，代价与「上层子层已有多少节点」成正比，与节点总数无关。
   */
  #insertPoint(layer: Layer, order: number | null): number {
    if (order === null) return layer.children.length;
    let at = layer.children.length;
    while (at > 0) {
      const rank = this.#rank.get(layer.children[at - 1] as Node);
      if (rank === undefined || rank <= order) break;
      at -= 1;
    }
    return at;
  }

  /** 只交换同一父层内的活动节点，保留淡出节点和非图表节点的位置。 */
  #syncDrawOrder(layer: Layer, start: number, nodes: readonly Node[]) {
    const children = layer.children;
    const active = children.length === start + nodes.length ? null : new Set(nodes);
    let next = 0;
    let changed = false;
    for (let i = start; i < children.length; i++) {
      if (active && !active.has(children[i] as Node)) continue;
      const node = nodes[next++];
      if (children[i] === node) continue;
      // 父级和名称索引都不变。逐个 remove/add 会让逆序更新退化成 O(n²)。
      children[i] = node;
      changed = true;
    }
    if (changed) layer.setDirty(true);
  }

  /** 行键 1 与 "1" 不同，但节点名都是字符串。只在挂回时处理同名节点，保留既有名称。 */
  #attach(layer: Layer, node: Node, index: number) {
    const base = node.name;
    if (layer.has(base)) {
      let i = 2;
      while (layer.has(`${base}#${i}`)) i++;
      node.setName(`${base}#${i}`);
    }
    layer.add(node, index);
  }

  /** 逐行 mark：一行一个节点 */
  #renderRows(layer: Layer, child: MarkCell<T>, order: number | null, def: MarkDefinition<T>, ctx: MarkContext, visible: readonly Key[], recordOrder: (node: Node) => void) {
    // 同一个子层从系列切回逐行：先按它自己的旧定义把系列节点清掉
    if (child.kind === 'series') this.#clearSeriesOf(child);
    // 换了 mark 定义，旧节点属于别的定义，必须用它自己的 destroy 清掉
    if (child.nodeDef !== def) this.#clearRowsOf(child);
    child.nodeDef = def;
    child.kind = 'rows';

    const merged = this.#channels.mergedFor(child.decl);
    // 标度一变就是重排：先记下这一帧与上一帧的差别，下面按 reflow / exitOnReflow 处置
    const signature = this.#noteScales(child, ctx.scales);
    // 格 rect 变了同样要插：面板数 / 列数一变，格子重排而标度可能一模一样
    const plotMoved = child.lastPlot !== null && child.plot !== null && !samePlot(child.lastPlot, child.plot);
    // 淡出还没画完就同 key 回来：先把节点抢回来，身份不变
    this.#engine.resurrect(child, visible);
    const rows = this.#rows;
    const join = child.rows.join.compare(visible, (key) => rows.indexOf(key) !== undefined);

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
      const index = rows.indexOf(key)!;
      const datum = rows.snapshot[index];
      let node = child.rows.nodes.get(key);
      let created = false;
      if (!node) {
        node = def.create();
        // 名字带上子层 id：同层里两个 mark 的 key 会重复，不带前缀就相互覆盖
        node.setName(`mark-${child.id}-${String(key)}`);
        if (def.traits?.pickable === false) node.setPointerEvents(false);
        child.rows.nodes.set(key, node);
        this.#rank.set(node, order ?? 0);
        this.#engine.startFade(child, key, node, 'rows', 'enter', entered * stagger);
        entered += 1;
        created = true;
      }
      // 池里回来的节点没有父节点，重新挂上去；已经在层上的不要再 add（会重复入 children）
      if (!node.parent) this.#attach(layer, node, at++);
      const target = channelValues(datum, index, merged);
      // 新节点没有「上一次的值」：直接画目标值，出现这件事交给 enter 淡入
      const next = this.#engine.startUpdate(child, key, node, target, ctx, def, datum, index, created, plotMoved);
      def.update(node, { key, datum, index, values: next.values }, next.ctx);
      this.#attachClip(node, child);
      recordOrder(node);
    }
    // 指纹在整轮画完之后才落账：重排插值要拿「上一次」当起点
    child.lastScales = ctx.scales;
    child.lastSignature = signature;
    child.lastPlot = child.plot;
  }

  /** 系列 mark：一个系列一个节点，一次拿到整组行 */
  #renderSeries(layer: Layer, child: MarkCell<T>, order: number | null, def: SeriesMarkDefinition<T>, ctx: MarkContext, visible: readonly Key[], recordOrder: (node: Node) => void) {
    this.#clearRowsOf(child);
    if (child.seriesDef !== def) this.#clearSeriesOf(child);
    child.seriesDef = def;
    child.kind = 'series';
    // 系列也吃重排：路径本来就是标度现算的，喂混合标度就是逐帧重算，不需要另一套动画
    const signature = this.#noteScales(child, ctx.scales);
    const plotMoved = child.lastPlot !== null && child.plot !== null && !samePlot(child.lastPlot, child.plot);

    const channels = this.#channels;
    const groups = this.#rows.groupRows(channels.seriesKeys(child, visible), {
      merged: channels.mergedFor(child.decl),
      series: child.decl.spec.series ?? channels.series,
      x: ctx.scales.x,
      graphX: channels.resolve().scales.x,
      graphField: channels.merged.x?.field,
    });
    const keys = [...groups.keys()];
    this.#engine.resurrect(child, keys);
    const join = child.series.join.compare(keys, (key) => groups.has(key));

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
        this.#rank.set(node, order ?? 0);
        this.#engine.startFade(child, key, node, 'series', 'enter', entered * stagger);
        entered += 1;
        created = true;
      }
      if (!node.parent) this.#attach(layer, node, at++);
      const next = this.#engine.startSeriesUpdate(child, key, node, groups.get(key) as MarkRow<T>[], ctx, def, created, plotMoved);
      def.update(node, next.rows, next.ctx);
      this.#attachClip(node, child);
      recordOrder(node);
    }
    child.lastScales = ctx.scales;
    child.lastSignature = signature;
    child.lastPlot = child.plot;
  }

  forgetRank(node: Node) {
    this.#rank.delete(node);
  }

  /**
   * 把一批节点从 marks 层上摘下来。
   *
   * 逐个 `remove()` 是 O(n²)（`Graphics.remove` 用 `indexOf` 找位置）：数据从一万行
   * 掉到几十行时，这一项会盖过全部几何计算。节点多时改用一次 `removeChildren()`，
   * 把留下的重新挂回去——同样是 O(n)，常数小两个数量级。
   */
  detach(nodes: readonly Node[]) {
    const layer = this.layer;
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
    this.detach(nodes);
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
    this.detach(nodes);
    child.series.join.reset();
    child.seriesDef = null;
    if (child.kind === 'series') child.kind = null;
  }

  /** 摧掉一份运行态的全部节点；不动其它格 */
  unmount(cell: MarkCell<T>) {
    this.#clearRowsOf(cell);
    this.#clearSeriesOf(cell);
  }

  dispose() {
    this.#rank.clear();
    this.#panelClips = null;
    this.layer = null;
  }
}
