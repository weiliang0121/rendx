import { easeMap } from '@weiliang0121/rendx-ease';

import { opacityOf, restoreOpacity, snapshotOpacity, writeOpacity } from '../internal/node';
import { lerpScales } from '../scale/lerp';
import { lerpPlot, plotsSignature, scaleSignature, SNAP_SCALE } from './layout';

import type { Node } from '@weiliang0121/rendx-engine';

import type { OpacityRestore } from '../internal/node';
import type { Fade, LayoutTransition, MarkCell, SeriesUpdateTween, UpdateTween } from '../internal/state';
import type { ChartTransitionOptions } from '../options';
import type { AnyMarkDefinition, Coord, Key, MarkContext, MarkDefinition, MarkRow, PlotRect, Scale, SeriesMarkDefinition } from '../types';

/**
 * 插件交给过渡引擎的那一面。
 *
 * 只有五件事：读配置、读这一帧的 cell 列表、算一块 plot 的坐标系、把节点从层上摘掉、
 * 以及重排那一帧通知插件「裁剪与 guide 该按混合标度重画了」。别的一律不碰——
 * 引擎不认识数据、通道、命中，也不需要认识。
 */
export interface TransitionHost<T> {
  options(): ChartTransitionOptions | null;
  /** 这一帧的 cell 列表：重排收尾要清掉它们的 `layout` */
  cells(): readonly MarkCell<T>[];
  /** 一块 plot 的坐标系：重排插值时按混合 plot 现算 */
  coordFor(plot: PlotRect): Coord;
  /** 把一批节点从 marks 层摘下来（整层批量摘比逐个 remove 便宜得多） */
  detach(nodes: readonly Node[]): void;
  /** 节点彻底离开：从「属于第几个子层」的表里删掉 */
  forgetRank(node: Node): void;
  /**
   * 重排进行中的每一帧：`plotsMoved` 为真表示格 rect 也在动（裁剪框要跟着换）。
   * 调用方在这里重画 guides——它们是「标度 + plot」的纯函数，不跟着重算就会
   * 出现“柱子在滑、刻度已经落在新位置”。
   */
  onLayoutFrame(plotsMoved: boolean): void;
}

/**
 * marks 的过渡状态机：进入 / 退出（只动 opacity）、数据过渡（插值，几何仍由 mark 重算）、
 * 以及标度重排（把映射从旧标度插到新标度）。
 *
 * 三件事放在一起的理由是它们**共用一个时间轴**：一次 `render()` 里同一个子层的进、
 * 退、值与映射必然是同一帧开始、同一帧结束，拆成三个对象就得再同步一遍进度。
 * 状态本身（每条记录）仍然只存一份，键是节点。
 *
 * 帧时间戳由引擎给（`App.onFrame`），所以测试里 `app.advance(t)` 能把动画推到任意
 * 确定的位置——不需要 mock rAF，也不依赖真实耗时。
 */
export class TransitionEngine<T = Record<string, unknown>> {
  readonly #host: TransitionHost<T>;
  /** 当前帧时间戳；`-1` 表示还没跑过帧 */
  #now = -1;
  /** 图级重排（标度与格 rect 共用一份记录与一个进度） */
  #graphLayout: LayoutTransition | null = null;
  #lastGraphScales: Record<string, Scale> | null = null;
  /** 正在跑的进出过渡：一个节点至多一条记录 */
  readonly #fades = new Map<Node, Fade<T>>();
  /** 数据过渡。按节点索引：同一个 key 在两张子层里可以重名，节点不会 */
  readonly #updateTweens = new Map<Node, UpdateTween<T>>();
  /** 系列 mark 的数据过渡：一个系列一条，按行插值 */
  readonly #seriesTweens = new Map<Node, SeriesUpdateTween<T>>();

  constructor(host: TransitionHost<T>) {
    this.#host = host;
  }

  /** 在跑的进出过渡条数（`transitioning` 用它报状态） */
  get fading(): number {
    return this.#fades.size;
  }

  /** 有没有重排在进行 */
  get reflowing(): boolean {
    return this.#graphLayout !== null;
  }

  /**
   * 逐帧推进过渡。
   *
   * 返回 `true` 表示还有过渡在跑，rAF 链继续——即使这一帧一个属性都没变。
   */
  step(time: number): boolean {
    this.#now = time;
    const fading = this.#stepFades(time);
    const updating = this.#stepUpdates(time);
    const series = this.#stepSeriesUpdates(time);
    const reflowing = this.#stepLayout(time);
    return fading || updating || series || reflowing;
  }

  /**
   * 重排进度（已经过缓动）。
   *
   * 还没跑过帧（`start < 0`）时一律返回 0：起步帧必须是上一帧的画面，
   * 否则第一帧先跳到新布局再插回旧位置，看起来像闪了一下。
   */
  layoutProgress(layout: LayoutTransition): number {
    if (layout.start < 0 || this.#now < 0) return 0;
    const raw = layout.duration > 0 ? (this.#now - layout.start) / layout.duration : 1;
    const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
    return layout.ease(t);
  }

  /** 某一面板这一帧的 plot：重排中返回插值结果，否则就是目标 plot */
  plotOf(id: string, plot: PlotRect): PlotRect {
    const layout = this.#graphLayout;
    const from = layout?.fromPlots?.[id];
    const to = layout?.toPlots?.[id];
    if (!layout || !from || !to) return plot;
    return lerpPlot(from, to, this.layoutProgress(layout));
  }

  /** 上一次 `render()` 的图级标度：重排的起点 */
  get lastGraphScales(): Record<string, Scale> | null {
    return this.#lastGraphScales;
  }

  /** 图级那一份重排记录；`null` 表示没在重排。guide 与命中靠它算混合标度 */
  get graphLayout(): LayoutTransition | null {
    return this.#graphLayout;
  }

  setGraphLayout(layout: LayoutTransition | null) {
    this.#graphLayout = layout;
  }

  /**
   * 这一轮要不要把映射插起来。
   *
   * 判据是标度指纹（域 / 区间 / 带宽），不是数据长度：值顶开域同样算重排，
   * 而只改颜色、只换标签不该触发任何东西。
   * `reflow` 缺省就是 `'follow'`——长度一变柱子跟着滑动是默认行为，想瞬移才写 `'freeze'`。
   *
   * 图级与 cell 级同一条断言：两段可以只动一个（域变了是标度动，面板数变了是格 rect 动），
   * 但共用一段时长与一个进度，所以柱子变宽与格子变形是同一个动作。
   */
  layoutFor(prev: Record<string, Scale> | null, next: Readonly<Record<string, Scale>>, prevPlots: Readonly<Record<string, PlotRect>> | null, nextPlots: Readonly<Record<string, PlotRect>> | null): LayoutTransition | null {
    const options = this.#host.options();
    const step = options?.update;
    const duration = step?.duration ?? 0;
    if (duration <= 0 || !prev) return null;
    if ((options?.reflow ?? 'follow') !== 'follow') return null;
    const plotsMoved = nextPlots !== null && plotsSignature(prevPlots) !== plotsSignature(nextPlots);
    // 标度与格 rect 都没变就不插：只改颜色、只换标签不该让任何东西动起来
    if (scaleSignature(prev) === scaleSignature(next) && !plotsMoved) return null;
    return {
      from: prev,
      to: next as Record<string, Scale>,
      fromPlots: plotsMoved ? prevPlots : null,
      toPlots: plotsMoved ? nextPlots : null,
      start: -1,
      duration,
      ease: easeMap[step?.easing ?? 'inOutCubic'] ?? easeMap.linear,
    };
  }

  /** 这一轮的标度到这里才算落账：下一轮拿它当重排的起点 */
  commitGraphScales(next: Record<string, Scale>) {
    this.#lastGraphScales = next;
  }

  /**
   * 一批节点离场。
   *
   * 没配 `transition.exit`（或时长为 0）就是旧行为：`remove` 立刻销毁、`park` 立刻摘下来进池。
   * 配了就先把它们留在层上淡出，淡完再按 `mode` 收场。
   */
  exit(child: MarkCell<T>, side: 'rows' | 'series', keys: readonly Key[], mode: 'park' | 'remove', def: AnyMarkDefinition<T> | null) {
    if (keys.length === 0) return;
    const table = side === 'rows' ? child.rows.nodes : child.series.nodes;
    const leaving: { key: Key; node: Node }[] = [];
    for (const key of keys) {
      const node = table.get(key);
      if (!node) continue;
      leaving.push({ key, node });
      // 系列整条走：逐点值与还在跑的过渡一起丢掉，回来时从目标值开始
      if (side === 'series') {
        child.seriesValues.delete(key);
        this.#seriesTweens.delete(node);
      }
      // remove 侧先离开节点表：这批数据已经没了。join 的 `has` 看的是数据，不受影响
      if (mode === 'remove') table.delete(key);
    }
    if (leaving.length === 0) return;

    const options = this.#host.options();
    // 重排那一帧可以不要淡出：留在旧位置的幽灵柱会横跨两根新柱
    const instant = child.layoutChanged && options?.exitOnReflow === 'remove';
    if (instant || (options?.exit?.duration ?? 0) <= 0) {
      const nodes: Node[] = [];
      for (const { node } of leaving) {
        if (mode === 'remove') {
          def?.destroy?.(node);
          this.#host.forgetRank(node);
        }
        // 淡入还没画完就要走：先把 opacity 还原，别把半透明留在池里
        this.cancelFade(node);
        nodes.push(node);
      }
      this.#host.detach(nodes);
      return;
    }

    const stagger = options?.stagger ?? 0;
    leaving.forEach(({ key, node }, i) => {
      this.startFade(child, key, node, side, 'exit', i * stagger, mode, def);
      child.exiting.set(key, { node, side, mode });
    });
  }

  /**
   * 淡出还没画完，同 key 又回来了：把节点从「淡出中」抢回来，从当前不透明度淡回 1。
   *
   * 节点身份不变是关键——换一个节点，命中、临时引用和池里的旧节点都会错位。
   */
  resurrect(child: MarkCell<T>, keys: readonly Key[]) {
    if (child.exiting.size === 0) return;
    for (const key of keys) {
      const entry = child.exiting.get(key);
      if (!entry) continue;
      child.exiting.delete(key);
      const fade = this.#fades.get(entry.node);
      // 淡完了、节点也已摘下来的话没什么可抢的：走正常 enter（池里有就复用）
      if (!fade || fade.phase !== 'exit') continue;
      if (entry.mode === 'remove') {
        (entry.side === 'rows' ? child.rows.nodes : child.series.nodes).set(key, entry.node);
      }
      // 从当前不透明度接着淡，而不是回到 `enter.from`：否则同一帧会先闪成全透明
      this.startFade(child, key, entry.node, entry.side, 'enter', 0, null, null, opacityOf(entry.node));
    }
  }

  /**
   * 起一条过渡。
   *
   * `from` 只在「复活」时显式给：那时要从当前不透明度接着淡。
   */
  startFade(child: MarkCell<T>, key: Key, node: Node, side: 'rows' | 'series', phase: 'enter' | 'exit', delay: number, end: 'park' | 'remove' | null = null, def: AnyMarkDefinition<T> | null = null, from?: number) {
    const options = this.#host.options();
    const step = phase === 'enter' ? options?.enter : options?.exit;
    const duration = step?.duration ?? 0;
    const prev = this.#fades.get(node);
    const restore: OpacityRestore = prev?.restore ?? snapshotOpacity(node);
    if (prev) this.#fades.delete(node);

    if (duration <= 0) {
      restoreOpacity(node, restore);
      return;
    }

    const start = phase === 'enter' ? (from ?? step?.from ?? 0) : opacityOf(node);
    this.#fades.set(node, {
      node,
      child,
      key,
      side,
      phase,
      start: -1,
      delay: Math.max(0, delay),
      duration,
      ease: easeMap[step?.easing ?? 'linear'] ?? easeMap.linear,
      from: start,
      to: phase === 'enter' ? 1 : (step?.to ?? 0),
      end: phase === 'exit' ? end : null,
      def,
      restore,
    });
    // 建节点那一帧就得是 `from`，否则会先以全不透明闪一下
    if (phase === 'enter') writeOpacity(node, start);
  }

  /** 取消一个节点上还挂着的过渡（不销毁节点） */
  cancelFade(node: Node) {
    const fade = this.#fades.get(node);
    if (!fade) return;
    this.#fades.delete(node);
    if (fade.child.exiting.get(fade.key)?.node === node) fade.child.exiting.delete(fade.key);
    restoreOpacity(node, fade.restore);
  }

  /** 一个子层某一侧正在淡出的记录：清理节点时必须一起清，否则它们会永远留在层上 */
  dropFadesOf(child: MarkCell<T>, side: 'rows' | 'series') {
    for (const fade of [...this.#fades.values()]) {
      if (fade.child !== child || fade.side !== side) continue;
      this.#fades.delete(fade.node);
      child.exiting.delete(fade.key);
      restoreOpacity(fade.node, fade.restore);
      // 还在节点表里的交给 clear 去销毁；remove 侧早已离表，这里不管就没人管了
      if (fade.end === 'remove') {
        fade.def?.destroy?.(fade.node);
        this.#host.forgetRank(fade.node);
        this.#host.detach([fade.node]);
      }
    }
  }

  /**
   * 数据变化：同一个 key 的通道值从「上次画的」走到「这次的」。
   *
   * 插的是值与映射，都不是几何，所以不需要任何 mark 声明「哪些属性可插值」。
   * 返回这一帧该画的值**和上下文**——起步帧等于上一帧的画面，否则会先闪一下新高度 / 新位置。
   */
  startUpdate(child: MarkCell<T>, key: Key, node: Node, target: Record<string, unknown>, ctx: MarkContext, def: MarkDefinition<T>, datum: T, index: number, fresh: boolean, plotMoved: boolean): { values: Record<string, unknown>; ctx: MarkContext } {
    // 新节点没有「上一次」：记住这次的值，下一次变化才有起点可插
    if (fresh) {
      child.values.set(key, target);
      return { values: target, ctx };
    }
    const prev = child.values.get(key);
    child.values.set(key, target);
    // 上一轮还没走完：从「现在画出来的」重新出发（`prev` 每帧都被写回，就是当前值）
    this.#updateTweens.delete(node);

    const step = this.#host.options()?.update;
    const duration = step?.duration ?? 0;
    if (duration <= 0) return { values: target, ctx };
    // 标度或格 rect 变了但值没变，几何照样会跳：`follow` 用同一段时长把映射插过去。
    // 标度那段在 `render()` 里按 cell 算过一次（guide 读的是同一份），格 rect 那段在图级，共用一个进度
    let layout = this.#layoutOf(child, plotMoved);
    const snap = SNAP_SCALE in def ? def[SNAP_SCALE] : undefined;
    if (layout && typeof snap === 'string' && layout.from[snap] !== layout.to[snap]) {
      layout = { ...layout, from: { ...layout.from, [snap]: layout.to[snap] } };
    }

    const fields: string[] = [];
    for (const name of Object.keys(target)) {
      // 带状和点标度上的数字是类别键，插值会途经无关类别，甚至落到域外。
      if (ctx.scales[name]?.bandwidth) continue;
      const a = prev?.[name];
      const b = target[name];
      // 只插值两边都是有限数值、且确实变了的通道。
      if (typeof a === 'number' && Number.isFinite(a) && typeof b === 'number' && Number.isFinite(b) && a !== b) fields.push(name);
    }
    if (fields.length === 0 && !layout) return { values: target, ctx };

    const from = { ...target };
    for (const name of fields) from[name] = prev?.[name];
    this.#updateTweens.set(node, {
      child,
      key,
      node,
      def,
      ctx,
      datum,
      index,
      from,
      to: target,
      fields,
      layout,
      start: -1,
      duration,
      // 缺省 inOutCubic：起步和收尾都慢，中间快，视觉上不会「一顿一冲」
      ease: easeMap[step?.easing ?? 'inOutCubic'] ?? easeMap.linear,
    });
    // 起步帧也走混合标度 / 混合 plot（t = 0 就是旧的那份）：否则第一帧先跳到新布局，再插回旧位置
    return { values: from, ctx: layout ? this.#lerpContext(ctx, layout, 0) : ctx };
  }

  /** 丢掉某些 key 上还挂着的值与过渡：出场后回来从目标值开始，不从上次的值补间 */
  dropUpdatesOf(child: MarkCell<T>, stale: (key: Key) => boolean) {
    for (const [node, tween] of [...this.#updateTweens]) {
      if (tween.child !== child || !stale(tween.key)) continue;
      this.#updateTweens.delete(node);
    }
    for (const key of [...child.values.keys()]) if (stale(key)) child.values.delete(key);
  }

  /**
   * 丢掉某些系列的逐点值与过渡：整条线走了、或换了一整套行，旧值没有意义。
   *
   * 只按系列 key 判断（外层）。行级别的增删不需要在这里处理：新来的行本来就没有
   * 「上一次值」，走了的行不在这一帧的行集合里。
   */
  dropSeriesUpdatesOf(child: MarkCell<T>, stale: (key: Key) => boolean = () => true) {
    for (const [node, tween] of [...this.#seriesTweens]) {
      if (tween.child !== child || !stale(tween.key)) continue;
      this.#seriesTweens.delete(node);
    }
    for (const key of [...child.seriesValues.keys()]) if (stale(key)) child.seriesValues.delete(key);
  }

  /**
   * 系列 mark 的一轮数据过渡：按**行 key** 逐点取起点，落一份记录。
   *
   * 三条口径：
   * - 同一个行 key 两边都有，就按通道插值——插的是值，mark 每帧照旧重算路径；
   * - 新出现的行没有上一次值，**直接画目标值**，不借邻居的值（那会是一个这行从来没有过的数）；
   * - 走了的行不在这一帧的行集合里，路径当场变短——和整条线走了是同一个道理。
   *
   * 行集合本身**不插**：这一帧画的就是新集合，长度不保留中间态（那是数据的形状，不是映射）。
   */
  startSeriesUpdate(child: MarkCell<T>, key: Key, node: Node, rows: readonly MarkRow<T>[], ctx: MarkContext, def: SeriesMarkDefinition<T>, fresh: boolean, plotMoved: boolean): { rows: readonly MarkRow<T>[]; ctx: MarkContext } {
    // 未配置过渡时无需为每个系列建立并保留逐行插值表。
    const options = this.#host.options();
    if (!options) return { rows, ctx };
    const to = new Map<Key, Record<string, unknown>>();
    for (const row of rows) to.set(row.key, row.values);
    const prev = child.seriesValues.get(key);
    child.seriesValues.set(key, to);
    // 上一轮还没走完：从「现在画出来的」重新出发
    this.#seriesTweens.delete(node);

    const step = options.update;
    const duration = step?.duration ?? 0;
    // 新节点没有「上一次」：记住这次的值，出现这件事交给 enter 淡入
    if (fresh || duration <= 0) return { rows, ctx };

    const layout = this.#layoutOf(child, plotMoved);
    const from = new Map<Key, Record<string, unknown>>();
    const fields = new Set<string>();
    for (const [rowKey, target] of to) {
      const before = prev?.get(rowKey);
      if (!before) continue;
      const pick: Record<string, unknown> = {};
      let touched = false;
      for (const name of Object.keys(target)) {
        const a = before[name];
        const b = target[name];
        // 只插两边都是有限数值、且确实变了的通道：类别没有中间态
        if (typeof a === 'number' && Number.isFinite(a) && typeof b === 'number' && Number.isFinite(b) && a !== b) {
          pick[name] = a;
          fields.add(name);
          touched = true;
        }
      }
      if (touched) from.set(rowKey, pick);
    }
    if (from.size === 0 && !layout) return { rows, ctx };

    // 只有真正插值时才需要另一份表记录当前值，避免下一帧写回时改动目标值。
    child.seriesValues.set(key, new Map(to));
    const frame = rows.map((row) => ({ key: row.key, datum: row.datum, index: row.index }));
    this.#seriesTweens.set(node, {
      child,
      key,
      node,
      def,
      ctx,
      rows: frame,
      from,
      to,
      fields: [...fields],
      layout,
      start: -1,
      duration,
      ease: easeMap[step?.easing ?? 'inOutCubic'] ?? easeMap.linear,
    });
    // 起步帧是上一帧的画面：有 from 的行用旧值，标度也退到旧的那份
    return {
      rows: this.#blendSeriesRows(frame, from, to, [...fields], 0),
      ctx: layout ? this.#lerpContext(ctx, layout, 0) : ctx,
    };
  }

  /** 拆插件时清账 */
  clear() {
    this.#fades.clear();
    this.#updateTweens.clear();
    this.#seriesTweens.clear();
    this.#graphLayout = null;
    this.#lastGraphScales = null;
    this.#now = -1;
  }

  /**
   * 推进重排：marks 已经在数据过渡里按混合标度重画过了，这里补上 guides。
   *
   * 每帧重算一次 guide 不是图省事：轴、网格、图例都是「标度 + plot」的纯函数，
   * 不跟着重算的话，柱子在滑、刻度已经落在新位置，中途那几帧的刻度与柱高就对不上。
   * 节点按 id 复用，所以重算的代价只是刻度那几个节点的一次属性写入。
   */
  #stepLayout(time: number): boolean {
    const graph = this.#graphLayout;
    let any = graph !== null;
    let active = false;
    if (graph) {
      if (graph.start < 0) graph.start = time;
      if (this.layoutProgress(graph) < 1) active = true;
    }
    for (const cell of this.#host.cells()) {
      const layout = cell.layout;
      if (!layout) continue;
      any = true;
      if (layout.start < 0) layout.start = time;
      if (this.layoutProgress(layout) < 1) active = true;
    }
    if (!any) return false;

    // 格 rect 也在动：裁剪框要跟着换（同一个 ClipPath 对象，改 path 即全层生效）
    this.#host.onLayoutFrame(Boolean(graph?.fromPlots));
    // 收尾那一帧也算一次：t = 1 的混合标度就是新标度，与「新数据直接渲染」逐值相等
    if (!active) {
      this.#graphLayout = null;
      for (const cell of this.#host.cells()) cell.layout = null;
    }
    return active;
  }

  /** 推进淡入淡出；返回是否还有在跑的 */
  #stepFades(time: number): boolean {
    if (this.#fades.size === 0) return false;

    const done: Fade<T>[] = [];
    for (const fade of this.#fades.values()) {
      if (fade.start < 0) fade.start = time;
      const raw = fade.duration > 0 ? (time - fade.start - fade.delay) / fade.duration : 1;
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      writeOpacity(fade.node, fade.from + (fade.to - fade.from) * fade.ease(t));
      if (t >= 1) done.push(fade);
    }

    if (done.length > 0) {
      const nodes: Node[] = [];
      for (const fade of done) {
        // 同一帧里被复活 / 重启过的旧记录不能再收一次
        if (this.#fades.get(fade.node) !== fade) continue;
        this.#fades.delete(fade.node);
        if (fade.child.exiting.get(fade.key)?.node === fade.node) fade.child.exiting.delete(fade.key);
        restoreOpacity(fade.node, fade.restore);
        if (fade.phase !== 'exit') continue;
        if (fade.end === 'remove') {
          fade.def?.destroy?.(fade.node);
          this.#host.forgetRank(fade.node);
        }
        nodes.push(fade.node);
      }
      // 一帧里淡完的节点一次性摘：逐个 `layer.remove` 是 O(n²)
      this.#host.detach(nodes);
    }

    return this.#fades.size > 0;
  }

  /**
   * 推进数据过渡。
   *
   * 每帧把通道值插到当前进度，再走一遍 mark 的 `update`——几何是重算的，
   * 所以「值变到一半」画出来的是真实的中间值，不是两段几何的加权平均。
   */
  #stepUpdates(time: number): boolean {
    if (this.#updateTweens.size === 0) return false;

    for (const [node, tween] of [...this.#updateTweens]) {
      // 这一帧里被重新渲染顶掉过的记录不再推进
      if (this.#updateTweens.get(node) !== tween) continue;
      if (tween.start < 0) tween.start = time;
      const raw = tween.duration > 0 ? (time - tween.start) / tween.duration : 1;
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      const eased = tween.ease(t);
      const values = { ...tween.to };
      for (const name of tween.fields) {
        const a = tween.from[name] as number;
        const b = tween.to[name] as number;
        values[name] = a + (b - a) * eased;
      }
      // 重排插值每帧换一份混合标度与混合 plot：几何仍由 mark 重算，柱宽 / 基线 / 缺值判定一起走
      const ctx = tween.layout ? this.#lerpContext(tween.ctx, tween.layout, eased) : tween.ctx;
      tween.def.update(node, { key: tween.key, datum: tween.datum, index: tween.index, values }, ctx);
      // 记住「现在画到哪」：过渡中途又被渲染时，新的一轮从这里接着走，不跳回去
      tween.child.values.set(tween.key, values);
      if (t >= 1) this.#updateTweens.delete(node);
    }

    return this.#updateTweens.size > 0;
  }

  /**
   * 这一帧要不要把映射插起来。
   *
   * 两段可以只动一个：域 / 带宽变了是标度动（cell 上那份记录），面板数变了是格 rect 动
   * （图级那份记录）。两段共用时长与进度，所以柱子变宽与格子变形是同一个动作。
   */
  #layoutOf(cell: MarkCell<T>, plotMoved: boolean): UpdateTween<T>['layout'] {
    const scales = cell.layout;
    const graph = this.#graphLayout;
    const fromPlot = plotMoved && graph?.fromPlots ? (graph.fromPlots[cell.panel ?? ''] ?? null) : null;
    const toPlot = plotMoved && graph?.toPlots ? (graph.toPlots[cell.panel ?? ''] ?? null) : null;
    if (!scales && !fromPlot) return null;
    return { from: scales?.from ?? cell.lastScales ?? {}, to: scales?.to ?? cell.lastScales ?? {}, fromPlot, toPlot };
  }

  /** 按进度合成这一帧的上下文：标度与坐标系都插到 `eased` 那个位置 */
  #lerpContext(ctx: MarkContext, layout: NonNullable<UpdateTween<T>['layout']>, eased: number): MarkContext {
    const scales = lerpScales(layout.from, layout.to, eased);
    const coord = layout.fromPlot && layout.toPlot ? this.#host.coordFor(lerpPlot(layout.fromPlot, layout.toPlot, eased)) : ctx.coord;
    return { ...ctx, coord, scales };
  }

  /**
   * 按进度把每一行的值算出来。
   *
   * 没在 `from` 里的行（新来的）直接用目标值：它没有过去，插不了。
   */
  #blendSeriesRows(rows: readonly { readonly key: Key; readonly datum: T; readonly index: number }[], from: ReadonlyMap<Key, Record<string, unknown>>, to: ReadonlyMap<Key, Record<string, unknown>>, fields: readonly string[], eased: number): MarkRow<T>[] {
    const out: MarkRow<T>[] = [];
    for (const row of rows) {
      const target = to.get(row.key) as Record<string, unknown>;
      const before = from.get(row.key);
      if (!before) {
        out.push({ key: row.key, datum: row.datum, index: row.index, values: target });
        continue;
      }
      const values: Record<string, unknown> = { ...target };
      for (const name of fields) {
        const a = before[name];
        if (typeof a !== 'number') continue;
        const b = target[name] as number;
        values[name] = a + (b - a) * eased;
      }
      out.push({ key: row.key, datum: row.datum, index: row.index, values });
    }
    return out;
  }

  /**
   * 推进系列 mark 的数据过渡。
   *
   * 每帧把每个点的值插到当前进度，再把整组行交给 mark——折线 / 面积自己按标度重算路径，
   * 所以中间帧画的是「真实中间值连成的线」，不是两条路径的加权平均。
   */
  #stepSeriesUpdates(time: number): boolean {
    if (this.#seriesTweens.size === 0) return false;

    for (const [node, tween] of [...this.#seriesTweens]) {
      // 这一帧里被重新渲染顶掉过的记录不再推进
      if (this.#seriesTweens.get(node) !== tween) continue;
      if (tween.start < 0) tween.start = time;
      const raw = tween.duration > 0 ? (time - tween.start) / tween.duration : 1;
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      const eased = tween.ease(t);
      const ctx = tween.layout ? this.#lerpContext(tween.ctx, tween.layout, eased) : tween.ctx;
      const rows = this.#blendSeriesRows(tween.rows, tween.from, tween.to, tween.fields, eased);
      tween.def.update(node, rows, ctx);
      // 记住「现在画到哪」：过渡中途又被渲染时，新的一轮从这里接着走，不跳回去
      const live = tween.child.seriesValues.get(tween.key);
      if (live) for (const row of rows) live.set(row.key, row.values);
      if (t >= 1) this.#seriesTweens.delete(node);
    }

    return this.#seriesTweens.size > 0;
  }
}
