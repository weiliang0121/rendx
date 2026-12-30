import type { Layer, Node } from '@weiliang0121/rendx-engine';

import type { Join } from '../channel';
import type { GuideGeometry } from '../guide';
import type { HitRow } from '../interaction';
import type { MarkSpec } from '../options';
import type { AnyMarkDefinition, ChannelDomain, ChannelSpec, Coord, Key, MarkContext, MarkDefinition, PlotRect, Scale, SeriesMarkDefinition } from '../types';

/**
 * 图表内部的运行态形状。
 *
 * 只放**类型**：这些结构在插件与三个子系统（guide / interaction / transition）之间流动，
 * 定义在这里，谁都能用，而没有一个模块需要反过来 import 插件本体。
 *
 * 一条约定：`MarkCell` 是「一个子层 × 一个面板」的运行态，持有 join、节点表、池、
 * 逐 key 的上一次值与上一次标度。**状态只有一份**——子系统读写的是同一个对象，
 * 不存在「引擎存一份、插件存另一份」需要同步的情况。
 */

/**
 * 一次重排过渡：把每个节点的映射从 `from` 标度插到 `to` 标度。
 *
 * marks 与 guides 共用同一份记录、同一个进度——否则柱子在滑、轴已经落到新位置，
 * 那几帧里刻度与柱高对不上，一张正在动的图会让人读错数。记录挂在子层上而不是每个节点上：
 * 同一子层的所有节点必然在同一帧开始、同一帧结束。
 */
export interface LayoutTransition {
  readonly from: Record<string, Scale>;
  readonly to: Record<string, Scale>;
  /**
   * 面板 plot 的插值两端（按面板 id）；`null` 表示这一轮格 rect 没变。
   *
   * plot 与标度分开记：格 rect 是**布局**（面板数或列数变了），标度是**映射**（域或带宽变了），
   * 两者可以只变一个。但共用一个进度与一段时长——否则柱子在滑、格子已经在跳。
   */
  readonly fromPlots: Readonly<Record<string, PlotRect>> | null;
  readonly toPlots: Readonly<Record<string, PlotRect>> | null;
  /** 起始帧时间戳；`-1` 表示这一轮还没跑过帧，此时进度按 0 算（画旧布局） */
  start: number;
  readonly duration: number;
  /** 已经套过缓动，与 mark 用的是同一个 */
  readonly ease: (t: number) => number;
}

/**
 * 一个子层的声明：id、类型、样式与通道覆盖。与运行态分开——facet 下同一份声明会用 N 次。
 */
export interface MarkSpecEntry<T> {
  readonly id: string;
  type: string;
  readonly spec: MarkSpec<T>;
  /** 通道覆盖后的表；`null` 表示没写覆盖，直接复用图级那份 */
  merged: { version: number; channels: Record<string, ChannelSpec<T>> } | null;
}

/** 图级、面板和子层共用一套解析结果。 */
export interface ResolvedChannels {
  readonly dataVersion: number;
  readonly configVersion: number;
  readonly scales: Record<string, Scale>;
  readonly domains: Record<string, ChannelDomain>;
  readonly baselines: Record<string, number>;
}

/**
 * 一个（子层 × 面板）的运行态。
 *
 * 没有 facet 时每个子层只有一个 cell，行为与以前完全一致；有 facet 时每个子层每格一份，
 * 各自持有 join、节点表与池——两格共用一份节点表的话，后画的那格会拿前一格的节点去改形状。
 *
 * `rows` 与 `series` 两侧互斥，由 `kind` 记录当前用的是哪一侧；切类型时先按旧侧自己的
 * 定义销毁，否则新定义会拿旧节点去做 `destroy`。
 */
export interface MarkCell<T> {
  /** 声明的子层 id（多面板时几份 cell 共用一个） */
  readonly childId: string;
  /** 面板 id；没开 facet 时为 `null` */
  readonly panel: string | null;
  /** 运行态 id：节点名前缀与报错用；没开 facet 时就等于 childId */
  readonly id: string;
  readonly decl: MarkSpecEntry<T>;
  kind: 'rows' | 'series' | null;
  readonly rows: { join: Join<Key>; nodes: Map<Key, Node> };
  readonly series: { join: Join<Key>; nodes: Map<Key, Node> };
  /**
   * 正在淡出的 key。
   *
   * 退出得等淡出画完才摘节点，这段时间它已经不在节点表里了（`remove` 侧），
   * 所以必须另存一份：同 key 在淡完之前又回来时，靠它把**同一个节点**抢回来。
   */
  readonly exiting: Map<Key, { node: Node; side: 'rows' | 'series'; mode: 'park' | 'remove' }>;
  /** 每个 key 上一次真正画出去的值：数据变了，过渡从这里出发 */
  readonly values: Map<Key, Record<string, unknown>>;
  /**
   * 每个**系列**里逐行上一次真正画出去的值（行 key → 值）。
   *
   * 系列 mark 一个系列一个节点，`values` 那套「节点 ↔ key」的记录对不上：
   * 一条线上有几十个点，起点得按点记。所以多一层 map，外层是系列 key。
   */
  readonly seriesValues: Map<Key, Map<Key, Record<string, unknown>>>;
  /** 上一次 render 用的标度：重排插值从这里出发 */
  lastScales: Record<string, Scale> | null;
  /** 这一轮的重排过渡；`null` 表示几何不用插（标度没变，或没开时长，或写了 `freeze`） */
  layout: LayoutTransition | null;
  /** 上一次 render 的标度指纹；空串表示还没画过 */
  lastSignature: string;
  /** 这一帧的标度与上一次不同（域 / 带宽 / 区间变了） */
  layoutChanged: boolean;
  /** 建这批节点时用的是哪个定义；销毁必须用同一个 */
  nodeDef: MarkDefinition<T> | null;
  seriesDef: SeriesMarkDefinition<T> | null;
  /** 这一帧该画在哪块 plot 里；facet 下每格不同 */
  plot: PlotRect | null;
  /** 这一帧的坐标系（由 plot 现算，facet 允许调用方换极坐标） */
  coord: Coord | null;
  /** 上一帧的 plot：格 rect 变没变靠它判断 */
  lastPlot: PlotRect | null;
  resolved: ResolvedChannels | null;
  /**
   * 命中用的行表（key / index / values），按版本号失效。
   *
   * 表只随**数据与通道**变，与指针位置、标度、布局都无关，所以不必每次指针事件重建：
   * 之前每次 pointermove 都要为每行新建一个 row 对象加一个 values 对象，10k 行时
   * 这份重建占了命中端到端 1.1ms 里的 0.9ms（`pnpm bench` 的「逻辑命中」一组）。
   */
  hitRows: { dataVersion: number; configVersion: number; all: readonly HitRow[]; byKey: Map<Key, HitRow> } | null;
}

/**
 * 一个面板：`facet` 字段的一个取值对应的那一格。
 *
 * `cell` 是整格（含标题带），`plot` 是真正画图的区域（扣掉标题带）。
 * 两者都由外层 plot 均分算出来 —— 不测量、也不去问字体，标题带高度是调用方给的常量。
 */
export interface FacetPanel {
  /** 未分面时为 null。分面 id 也用作 guide 节点 id 的前缀。 */
  readonly id: string | null;
  readonly value: unknown;
  readonly index: number;
  /** 整格矩形 */
  readonly cell: PlotRect;
  /** 画图区；重排时它逐帧插值 */
  readonly plot: PlotRect;
  /** 标题文本；没给标题带高度时为 `null` */
  readonly title: string | null;
}

/** 一条过渡记录：一个节点在某段时间里把 `opacity` 从 `from` 走到 `to` */
export interface Fade<T> {
  readonly node: Node;
  readonly child: MarkCell<T>;
  readonly key: Key;
  readonly side: 'rows' | 'series';
  readonly phase: 'enter' | 'exit';
  /** 首个 step 时用帧时间戳确定；-1 表示还没开始 */
  start: number;
  readonly delay: number;
  readonly duration: number;
  readonly ease: (t: number) => number;
  readonly from: number;
  readonly to: number;
  /** exit 结束后怎么收场：回池 / 销毁 */
  readonly end: 'park' | 'remove' | null;
  /** 销毁时要用的定义：子层的 `nodeDef` 之后可能被换掉 */
  readonly def: AnyMarkDefinition<T> | null;
  /** 过渡开始前这个节点原本的 opacity（内置 mark 都没有，收尾时还原） */
  readonly restore: { had: boolean; value: unknown };
}

/** 一条数据过渡：同一个节点的通道值从 `from` 走到 `to`，几何每帧按插值结果重算 */
export interface UpdateTween<T> {
  readonly child: MarkCell<T>;
  readonly key: Key;
  readonly node: Node;
  readonly def: MarkDefinition<T>;
  readonly ctx: MarkContext;
  readonly datum: T;
  readonly index: number;
  readonly from: Record<string, unknown>;
  readonly to: Record<string, unknown>;
  /** 真正要插值的通道名：两边都是有限数值、且确实变了 */
  readonly fields: readonly string[];
  /**
   * 重排插值：这一帧用「旧 → 新」的混合标度与混合 plot 喂给 mark。
   *
   * 和 `fields` 无关——`fields` 管值、这里管映射，两者可以一空一非空。
   * 标度与 plot 分开记：域变了是标度动，面板数变了是格 rect 动，可以只动一个。
   */
  readonly layout: { readonly from: Readonly<Record<string, Scale>>; readonly to: Readonly<Record<string, Scale>>; readonly fromPlot: PlotRect | null; readonly toPlot: PlotRect | null } | null;
  /** 首帧用帧时间戳确定；-1 表示还没开始 */
  start: number;
  readonly duration: number;
  readonly ease: (t: number) => number;
}

/**
 * 系列 mark 的数据过渡：一个系列一条记录，里面按**行**插。
 *
 * 行 mark 的过渡一条记录对应一个节点、一个 key；系列只有一个节点却有一整组行，
 * 所以起点、终点都是「行 key → 值」的表。每帧重算出来的 rows 仍按原顺序交给 mark，
 * 几何照样是 mark 自己算的——插的还是值，不是那条 `d` 字符串。
 */
export interface SeriesUpdateTween<T> {
  readonly child: MarkCell<T>;
  /** 系列 key（分组字段的取值） */
  readonly key: Key;
  readonly node: Node;
  readonly def: SeriesMarkDefinition<T>;
  readonly ctx: MarkContext;
  /** 这一帧要画的行，顺序与渲染时一致（x 升序 / 类别轴原序） */
  readonly rows: readonly { readonly key: Key; readonly datum: T; readonly index: number }[];
  /** 有「上一次值」的行：只装**变了的**数值通道，其余取目标值 */
  readonly from: ReadonlyMap<Key, Record<string, unknown>>;
  /** 目标值：每行一份，过渡期间不动 */
  readonly to: ReadonlyMap<Key, Record<string, unknown>>;
  /** 某个行变过的通道名并集：逐帧只比这几个 */
  readonly fields: readonly string[];
  /** 重排插值，与行 mark 同一个含义：标度 / 格 rect 变了就一起插 */
  readonly layout: UpdateTween<T>['layout'];
  /** 首帧用帧时间戳确定；-1 表示还没开始 */
  start: number;
  readonly duration: number;
  readonly ease: (t: number) => number;
}

/** 一个 guide 节点的进出过渡：只动 opacity，节点仍留在原来的层上 */
export interface GuideFade {
  readonly node: Node;
  restore: { had: boolean; value: unknown };
  /** 首帧用帧时间戳确定；-1 表示还没开始 */
  start: number;
  readonly duration: number;
  readonly from: number;
  to: number;
  /** 当前不透明度，重算 guide 样式后重新写入节点。 */
  value: number;
  readonly ease: (t: number) => number;
  /** 淡完就摘下来销毁（退场） */
  readonly dispose: boolean;
}

/** 一个 guide 节点的登记项：层与图形类型都记着——换层或换形状就必须重建节点 */
export interface GuideEntry {
  readonly node: Node;
  readonly layer: Layer;
  readonly kind: GuideGeometry['kind'];
  /** 正在淡出：同一个 id 又要回来时，从当前不透明度接着淡入 */
  leaving: boolean;
}
