import { easeMap } from '@weiliang0121/rendx-ease';
import { Node } from '@weiliang0121/rendx-engine';

import { buildGuide, identifyGuides } from './index';
import { defaultDpr } from '../internal/dpr';
import { opacityOf, restoreOpacity, snapshotOpacity, writeOpacity } from '../internal/node';

import type { Layer } from '@weiliang0121/rendx-engine';

import type { GuideLayerName, GuideNodeSpec, GuideSpec } from './index';
import type { OpacityRestore } from '../internal/node';
import type { FacetPanel, GuideEntry, GuideFade } from '../internal/state';
import type { ChartTransitionOptions, FacetOptions } from '../options';
import type { Coord, PlotRect, Scale } from '../types';
import type { LineShape, PathShape, RectShape, TextShape } from '@weiliang0121/rendx-engine';

/**
 * 插件交给 guide 渲染器的那一面。
 *
 * 全是函数而不是字段：面板、标度、plot 每帧都在变，传值就得复制一份，
 * 而“两份状态要同步”正是这类重构最容易埋下的 bug。渲染器自己只持有**节点**——
 * 它建的那些节点归它管，别的一概不存。
 */
export interface GuideRenderHost {
  /** 图级坐标系；`null` 表示还没装配好（不画） */
  coord(): Coord | null;
  /** 目标面板；未分面时调用方给一个退化面板（id 为 `null`，plot 就是外层 plot） */
  panels(): readonly FacetPanel[];
  /** 某一面板这一帧的 plot：重排中返回插值结果 */
  plotOf(panel: FacetPanel): PlotRect;
  /** 某一面板这一帧的坐标系 */
  coordFor(plot: PlotRect): Coord;
  /** 这一格的标度：重排中返回「旧 → 新」的混合标度 */
  panelScales(panel: FacetPanel): Readonly<Record<string, Scale>>;
  /**
   * 按子层取标度。子层不存在时返回 `undefined`——记 miss 是渲染器的事，
   * 因为“哪些 guide 没画出来”只有它知道。
   */
  childScales(panel: FacetPanel): (child: string) => Readonly<Record<string, Scale>> | undefined;
  /** 某个 guide 层；没装这个层就是 `null` */
  layer(name: GuideLayerName): Layer | null;
  guides(): readonly GuideSpec[];
  transition(): ChartTransitionOptions | null;
  /** `facet.guides === 'edge'` */
  edge(): boolean;
  /** `facet.columns`；没开 facet 时按 1 */
  columns(): number;
  titleStyle?(): FacetOptions['titleStyle'];
}

/**
 * guide 的节点生命周期。
 *
 * 三件事，都在这里：**求值**（把声明变成节点清单）、**复用**（按 id + 图形类型对齐，
 * 只改属性不重建）、**进出**（只动 opacity，时长复用 `transition.enter` / `exit`）。
 *
 * 为什么值得单独一层：轴、网格、图例、自定义 guide 走的是同一条路——都是「标度 + plot」
 * 的纯函数产出节点清单。求值本身在 `guide/` 里（`buildGuides`，纯函数，可逐值断言），
 * 这里只负责“清单 ↔ 层上的节点”的对应关系。
 */
export class GuideRenderer {
  readonly #host: GuideRenderHost;
  /** id → 节点；facet 下前面带面板前缀 */
  readonly #nodes = new Map<string, GuideEntry>();
  /** 进出过渡：与 marks 的 `Fade` 分开记，那一套需要子层与 key 参与 */
  readonly #fades = new Map<Node, GuideFade>();
  /** 同一个子层一轮只解析一次：双轴图的左轴与网格往往指向同一个子层 */
  readonly #scalesCache = new Map<string, Readonly<Record<string, Scale>>>();
  /** 上一次渲染里「`child` 写了但层上没有」的那些 */
  readonly #misses = new Set<string>();

  constructor(host: GuideRenderHost) {
    this.#host = host;
  }

  /** id → 节点：用于观察与命中反查 */
  get nodes(): ReadonlyMap<string, Node> {
    const out = new Map<string, Node>();
    for (const [id, entry] of this.#nodes) out.set(id, entry.node);
    return out;
  }

  /**
   * 上一次 `render()` 里，guide 的 `child` 写了但图上没有这个子层。
   *
   * 这种 guide 一个节点也不产出（不拿别的子层顶替），所以这里把它报出来——
   * 否则“轴突然不见了”只能靠肉眼查。
   */
  get misses(): readonly string[] {
    return [...this.#misses];
  }

  /** 按当前标度重算 guides；节点按 id 复用，消失的才销毁 */
  render() {
    const host = this.#host;
    const coord = host.coord();
    if (!coord) return;

    this.#misses.clear();
    this.#scalesCache.clear();
    const wanted: GuideNodeSpec[] = [];
    // 空数据时没有面板，但仍要把轴画出来：退回外层 plot，刻度由标度自己给
    const panels = host.panels().length === 0 ? [{ id: null, value: null, index: 0, cell: coord.plot, plot: coord.plot, title: null }] : host.panels();
    const edge = host.edge();
    const guides = identifyGuides(host.guides());
    for (const panel of panels) {
      const plot = host.plotOf(panel);
      const panelCoord = host.coordFor(plot);
      const scales = host.panelScales(panel);
      const scalesFor = this.#scalesFor(panel);
      for (const { spec, prefix } of guides) {
        // 图例是整张图一份：每格都画一遍会叠在同一个位置，看起来像加粗了
        if (spec.type === 'legend' && panel.index > 0) continue;
        if (edge && !this.#onEdge(spec, panel, panels.length)) continue;
        for (const node of buildGuide(spec, { coord: panelCoord, plot, scales, scalesFor, dpr: defaultDpr() }, prefix)) {
          // 图例是整张图的一份，不挂面板前缀：否则某格消失时它会被当成新节点重建
          const global = panel.id === null || spec.type === 'legend';
          wanted.push(global ? node : { ...node, id: `${panel.id}/${node.id}` });
        }
      }
      if (panel.title !== null) wanted.push(this.#title(panel, plot));
    }
    const seen = new Set<string>();

    for (const spec of wanted) {
      const layer = host.layer(spec.layer);
      if (!layer) continue;
      seen.add(spec.id);

      const existing = this.#nodes.get(spec.id);
      if (existing && existing.layer === layer && existing.kind === spec.geometry.kind) {
        // 淡出还没画完、同一个 id 又要回来了：复用原节点，从当前不透明度接着淡入
        const reviving = existing.leaving;
        const opacity = reviving ? opacityOf(existing.node) : 1;
        existing.leaving = false;
        if (reviving) {
          // 取消退场：没配 enter 时节点直接回到全不透明，不会卡在半透明上
          this.#cancelFade(existing.node);
          existing.node.setPointerEvents(true);
        }
        this.#apply(existing.node, spec);
        if (reviving && (host.transition()?.enter?.duration ?? 0) > 0) this.#startFade(existing.node, 'enter', opacity);
        continue;
      }
      if (existing) this.#drop(spec.id);

      const node = Node.create(spec.geometry.kind);
      node.setName(spec.id);
      layer.add(node);
      this.#nodes.set(spec.id, { node, layer, kind: spec.geometry.kind, leaving: false });
      this.#apply(node, spec);
      this.#startFade(node, 'enter');
    }

    // 不再需要的节点：配了 exit 就先淡出，淡完再摘；没配就是当场摘
    const exitDuration = host.transition()?.exit?.duration ?? 0;
    for (const [id, entry] of [...this.#nodes]) {
      if (seen.has(id) || entry.leaving) continue;
      if (exitDuration <= 0) {
        this.#drop(id);
        continue;
      }
      entry.leaving = true;
      this.#startFade(entry.node, 'exit');
    }
  }

  /** 逐帧推进 guide 的进入 / 退出；返回是否还有在跑的 */
  step(time: number): boolean {
    if (this.#fades.size === 0) return false;

    const done: GuideFade[] = [];
    for (const fade of this.#fades.values()) {
      if (fade.start < 0) fade.start = time;
      const raw = fade.duration > 0 ? (time - fade.start) / fade.duration : 1;
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      fade.value = fade.from + (fade.to - fade.from) * fade.ease(t);
      writeOpacity(fade.node, fade.value);
      if (t >= 1) done.push(fade);
    }

    for (const fade of done) {
      if (this.#fades.get(fade.node) !== fade) continue;
      this.#fades.delete(fade.node);
      restoreOpacity(fade.node, fade.restore);
      if (!fade.dispose) continue;
      // 淡完才摘：这几帧里它仍然挂在层上，只是透明
      for (const [id, entry] of [...this.#nodes]) if (entry.node === fade.node) this.#drop(id);
    }

    return this.#fades.size > 0;
  }

  /**
   * 拆插件、或覆盖层被清空时清账。
   *
   * 除了过渡记录，节点表本身也要丢：`render()` 是按 id 复用的，表里留着那些
   * **已经离层**的节点时，它会以为「这个 id 已经有了」，于是只改样式、不重新挂层——
   * 画面上什么都没有，也不报错。`app.clear()` 之后正是这种状态。
   */
  clear() {
    // 单独卸载图表时层仍在场景中，只移除本实例持有的节点。
    for (const id of this.#nodes.keys()) this.#drop(id);
    this.#fades.clear();
    this.#misses.clear();
    this.#scalesCache.clear();
  }

  /**
   * guide 按 `child` 取标度的入口。
   *
   * 同一个子层只解析一次：双轴图的左轴与网格往往指向同一个子层，没必要各算一份。
   * 子层不存在时返回 `undefined`（而不是图级标度）——`panelScales` 拿到后会产出空表，
   * 那条轴就不画，同时被记进 `misses`。子层正在重排时给出它的混合标度：
   * 右轴与它那条线用的是同一个映射。
   */
  #scalesFor(panel: FacetPanel) {
    const shared = this.#host.childScales(panel);
    return (child: string): Readonly<Record<string, Scale>> | undefined => {
      const key = `${panel.id}\u0000${child}`;
      const hit = this.#scalesCache.get(key);
      if (hit) return hit;
      const scales = shared(child);
      if (!scales) {
        this.#misses.add(child);
        return undefined;
      }
      this.#scalesCache.set(key, scales);
      return scales;
    };
  }

  /**
   * `guides: 'edge'` 时这条 guide 画在哪几格。
   *
   * 网格每格都要（否则读数没有参照），图例只一份；轴按位置分：x 轴落在最后一行，
   * y 轴落在第一列，`side: 'right'` 的落在最后一列——右轴跟着右边缘走，不是跟着第一列。
   */
  #onEdge(spec: GuideSpec, panel: FacetPanel, count: number): boolean {
    if (spec.type !== 'axis') return true;
    const columns = Math.max(1, Math.floor(this.#host.columns()));
    const rows = Math.max(1, Math.ceil(count / columns));
    if ((spec.axis ?? 'x') === 'x') return panel.index >= (rows - 1) * columns;
    const col = panel.index % columns;
    return (spec.side ?? 'left') === 'right' ? col === columns - 1 : col === 0;
  }

  /** 面板标题：贴在画图区正上方，水平居中；标题带高度是调用方给的，所以位置不用量 */
  #title(panel: FacetPanel, plot: PlotRect): GuideNodeSpec {
    const style = this.#host.titleStyle?.();
    return {
      id: panel.id === null ? 'facet:title' : `${panel.id}/facet:title`,
      layer: 'labels',
      attrs: { fill: style?.fill ?? '#475467', fontSize: 11, fontFamily: style?.fontFamily ?? 'inherit', textAnchor: 'middle', dominantBaseline: 'auto' },
      geometry: { kind: 'text', text: panel.title as string, x: plot.x + plot.width / 2, y: plot.y - 6 },
    };
  }

  /** 写一个 guide 节点的属性与几何；旋转以锚点为中心，交给节点矩阵 */
  #apply(node: Node, spec: GuideNodeSpec) {
    // 多条网格线可以共用样式。每个节点独立持有属性，避免淡入写入同一个对象。
    node.attrs.from({ ...spec.attrs });
    const g = spec.geometry;

    if (g.kind === 'rect') {
      (node.shape as RectShape).from(g.x, g.y, g.width, g.height);
    } else if (g.kind === 'line') {
      (node.shape as LineShape).from(g.x1, g.y1, g.x2, g.y2);
    } else if (g.kind === 'path') {
      (node.shape as PathShape).from(g.path);
    } else {
      const rotate = g.rotate ?? 0;
      // 要旋转就把文字放到局部原点、用节点矩阵平移+旋转；否则直接用形状坐标
      if (rotate === 0) {
        (node.shape as TextShape).from(g.text, g.x, g.y);
        node.translate(0, 0);
        node.rotate(0);
      } else {
        (node.shape as TextShape).from(g.text, 0, 0);
        node.translate(g.x, g.y);
        node.rotate((rotate * Math.PI) / 180);
      }
    }
    // 正在淡入的节点沿用这一帧的值，后续淡向刚应用的样式。
    const fade = this.#fades.get(node);
    if (fade) {
      fade.restore = snapshotOpacity(node);
      fade.to = opacityOf(node);
      writeOpacity(node, fade.value);
    }
  }

  #drop(id: string) {
    const entry = this.#nodes.get(id);
    if (!entry) return;
    this.#fades.delete(entry.node);
    if (entry.node.parent === entry.layer) entry.layer.remove(entry.node);
    entry.node.dispose();
    this.#nodes.delete(id);
  }

  /**
   * 起一条 guide 节点的进入 / 退出过渡。
   *
   * 辅助元素不是数据，但它出现的时机和柱子进场就是同一件事：新区间多出来的刻度线、
   * 图例里多出来的条目，要跟对应的柱子一起淡进来，而不是硬闪一下。
   * 只动 opacity，时长与缓动直接复用 `transition.enter` / `transition.exit`。
   */
  #startFade(node: Node, phase: 'enter' | 'exit', fromOverride?: number) {
    const transition = this.#host.transition();
    const step = phase === 'enter' ? transition?.enter : transition?.exit;
    const duration = step?.duration ?? 0;
    const prev = this.#fades.get(node);
    const restore: OpacityRestore = prev?.restore ?? snapshotOpacity(node);
    if (prev) this.#fades.delete(node);

    if (duration <= 0) {
      restoreOpacity(node, restore);
      return;
    }

    const from = fromOverride ?? (phase === 'enter' ? (step?.from ?? 0) : opacityOf(node));
    const to = phase === 'enter' ? opacityOf(node) : (step?.to ?? 0);
    this.#fades.set(node, {
      node,
      restore,
      start: -1,
      duration,
      from,
      to,
      value: from,
      ease: easeMap[step?.easing ?? 'linear'] ?? easeMap.linear,
      dispose: phase === 'exit',
    });
    writeOpacity(node, from);
    // 淡出中的辅助元素不该再被点中
    if (phase === 'exit') node.setPointerEvents(false);
  }

  /** 取消节点上挂着的 guide 过渡（不销毁节点） */
  #cancelFade(node: Node) {
    const fade = this.#fades.get(node);
    if (!fade) return;
    this.#fades.delete(node);
    if (fade.dispose) restoreOpacity(node, fade.restore);
  }
}
