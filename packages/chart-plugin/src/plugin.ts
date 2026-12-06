import {easeMap} from 'rendx-ease';
import {Node} from 'rendx-engine';

import type {ClipPath} from 'rendx-core';
import type {App, Layer, Plugin, SimulatedEvent} from 'rendx-engine';
import type {LineShape, PathShape, RectShape, TextShape} from 'rendx-engine';

import {channelDomain, channelValue, toKey, toNumber} from './channel/channel';
import {Join} from './channel/join';
import {indexByValue, windowIndices} from './channel/window';
import type {JoinResult, SortedIndex, WindowRange} from './channel';
import {cartesian} from './coord';
import {buildGuides} from './guide';
import {brushBox, brushSelection, containsPoint, defaultTooltipLines, logicalHit, tooltipLayout} from './interaction';
import {builtinMarks} from './mark';
import {project} from './mark';
import {lerpScales} from './scale/lerp';
import {scaleResolution} from './scale/resolution';
import type {ResolutionOptions, ScaleResolution} from './scale/resolution';
import type {BrushBox, BrushOptions, BrushSelection, ChartHit, HitOptions, HitQuery, HitRow, TooltipOptions} from './interaction';
import type {GuideGeometry, GuideLayerName, GuideNodeSpec, GuideSpec} from './guide';
import type {AnyMarkDefinition, ChannelDomain, ChannelSpec, Coord, Key, MarkContext, MarkDefinition, MarkRow, PlotRect, Scale, ScaleFactory, SeriesMarkDefinition} from './types';

/** 没有系列通道时，整张图算一个系列 */
const ALL_SERIES = '__all__';

/** 还没有坐标系时用的空 plot：只让标度工厂拿到一个形状，不会真画 */
const DRAWABLE: PlotRect = {x: 0, y: 0, width: 0, height: 0};

/** 超过这个数量就走 `removeChildren` 批量摘，否则逐个删（省一次全层扫描） */
const BATCH_REMOVE = 32;

/**
 * 裁剪 id 的序号。
 *
 * 必须**每个插件实例**一个，不能是写死的常量：SVG 的 `url(#id)` 在全文档范围解析，
 * 一个页面挂两张图时，第二张图的 marks 会引用到第一张图的裁剪框，按别人的 plot 矩形裁。
 */
let clipSeq = 0;

/** 浏览器里取设备像素比；Node / headless 退化为 1，判定不会因为环境不同而变 */
function defaultDpr(): number {
  const value = (globalThis as {devicePixelRatio?: number}).devicePixelRatio;
  return typeof value === 'number' && value > 0 ? value : 1;
}

/**
 * 标度指纹：域 / 区间 / 带宽任一变了，几何就会重排。
 *
 * 不拿「数据长度」当判据：值变大把域顶开同样会重排，而只改颜色、只换标签不该触发任何东西。
 * 也不逐字段比较：类别标度的 `domain` 是 key 列表，比长度会漏掉「换成另一组同长的 key」。
 */
function scaleSignature(scales: Readonly<Record<string, Scale>>): string {
  const parts: string[] = [];
  for (const name of Object.keys(scales).sort()) {
    const scale = scales[name];
    parts.push(`${name}=${scale.range[0]},${scale.range[1]}|${scale.bandwidth?.() ?? ''}|${JSON.stringify(scale.domain)}`);
  }
  return parts.join(';');
}

/**
 * 两个 plot 矩形是否相同（面板 grid 变了才需要重排）。
 *
 * 与标度指纹分开算：格 rect 由布局决定、与数据无关，两者要分别判断，
 * 否则「格数变了但标度没变」这种情况会被漏掉。
 */
function samePlot(a: PlotRect, b: PlotRect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** 面板 plot 逐帧插值：格 rect 与标度走同一个进度，柱子才不会先跳位置再改宽度 */
function lerpPlot(a: PlotRect, b: PlotRect, t: number): PlotRect {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t};
}

/** 一批 plot 的指纹；`null` 与空表都算「没有面板布局」 */
function plotsSignature(plots: Readonly<Record<string, PlotRect>> | null): string {
  if (!plots) return '';
  const parts: string[] = [];
  for (const id of Object.keys(plots).sort()) {
    const plot = plots[id];
    parts.push(`${id}=${plot.x},${plot.y},${plot.width},${plot.height}`);
  }
  return parts.join(';');
}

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

export interface ChartWindowOptions {
  /** 两侧各多留几行；会画到 plot 之外，等裁剪就位才有意义，默认 0 */
  readonly overscan?: number;
  /** 折线 / 面积在窗口边界多带的邻点，默认 0 */
  readonly pad?: number;
}

/**
 * 组合里的一个 mark 子层。
 *
 * 图级持有 `coord`、窗口、三个图层与 x 轴；子层只持有「用哪个 mark 类型、读哪些通道」。
 * 子层写的 `encoding` / `channels` / `scales` 覆盖图级同名项，这是做双轴的唯一入口：
 * 柱看左轴、线看右轴，就是让两个子层各自声明 `y` 的标度。
 */
export interface MarkSpec<T = Record<string, unknown>> {
  /** 子层标识，缺省用类型名；重名会自动加序号。节点名与公开 API 都用它定位 */
  readonly id?: string;
  /** mark 类型，需已注册（内置 bar / point / line / area） */
  readonly type: string;
  /** 只覆盖字段：通道名 → 字段名 */
  readonly encoding?: Record<string, string>;
  /** 覆盖通道：字段 / 类型 / 基线 / 标度 */
  readonly channels?: Record<string, ChannelSpec<T>>;
  /** 覆盖标度；传实例即「这个子层自己的轴」 */
  readonly scales?: Record<string, Scale | ScaleFactory>;
  /** 覆盖系列通道名 */
  readonly series?: string;
  /**
   * 这个子层要不要裁到 plot，缺省跟随图级 `clip`。
   *
   * 需要关掉的情形是“墨迹本来就比数据点大”：点标记有半径、压在图边时应该整个圆都看得见，
   * 裁一半就不像标记了。柱、线、面、箱的溢出则应该裁——那是真溢出。
   */
  readonly clip?: boolean;
}

/**
 * 一次重排过渡：把每个节点的映射从 `from` 标度插到 `to` 标度。
 *
 * marks 与 guides 共用同一份记录、同一个进度——否则柱子在滑、轴已经落到新位置，
 * 那几帧里刻度与柱高对不上，一张正在动的图会让人读错数。记录挂在子层上而不是每个节点上：
 * 同一子层的所有节点必然在同一帧开始、同一帧结束。
 */
interface LayoutTransition {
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
interface MarkSpecEntry<T> {
  readonly id: string;
  type: string;
  readonly spec: MarkSpec<T>;
  /** 通道覆盖后的表；`null` 表示没写覆盖，直接复用图级那份 */
  merged: {version: number; channels: Record<string, ChannelSpec<T>>} | null;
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
interface MarkCell<T> {
  /** 声明的子层 id（多面板时几份 cell 共用一个） */
  readonly childId: string;
  /** 面板 id；没开 facet 时为 `null` */
  readonly panel: string | null;
  /** 运行态 id：节点名前缀与报错用；没开 facet 时就等于 childId */
  readonly id: string;
  readonly decl: MarkSpecEntry<T>;
  kind: 'rows' | 'series' | null;
  readonly rows: {join: Join<Key>; nodes: Map<Key, Node>};
  readonly series: {join: Join<Key>; nodes: Map<Key, Node>};
  /**
   * 正在淡出的 key。
   *
   * 退出得等淡出画完才摘节点，这段时间它已经不在节点表里了（`remove` 侧），
   * 所以必须另存一份：同 key 在淡完之前又回来时，靠它把**同一个节点**抢回来。
   */
  readonly exiting: Map<Key, {node: Node; side: 'rows' | 'series'; mode: 'park' | 'remove'}>;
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
  resolved: {
    dataVersion: number;
    configVersion: number;
    scales: Record<string, Scale>;
    domains: Record<string, ChannelDomain>;
    baselines: Record<string, number>;
  } | null;
  /**
   * 命中用的行表（key / index / values），按版本号失效。
   *
   * 表只随**数据与通道**变，与指针位置、标度、布局都无关，所以不必每次指针事件重建：
   * 之前每次 pointermove 都要为每行新建一个 row 对象加一个 values 对象，10k 行时
   * 这份重建占了命中端到端 1.1ms 里的 0.9ms（`pnpm bench` 的「逻辑命中」一组）。
   */
  hitRows: {dataVersion: number; configVersion: number; all: readonly HitRow[]; byKey: Map<Key, HitRow>} | null;
}

/**
 * 一个面板：`facet` 字段的一个取值对应的那一格。
 *
 * `cell` 是整格（含标题带），`plot` 是真正画图的区域（扣掉标题带）。
 * 两者都由外层 plot 均分算出来 —— 不测量、也不去问字体，标题带高度是调用方给的常量。
 */
interface FacetPanel {
  /** 面板 id，同时是 guide 节点 id 的前缀 */
  readonly id: string;
  readonly value: unknown;
  readonly index: number;
  /** 整格矩形 */
  readonly cell: PlotRect;
  /** 画图区；重排时它逐帧插值 */
  readonly plot: PlotRect;
  /** 标题文本；没给标题带高度时为 `null` */
  readonly title: string | null;
}

const NO_JOIN: JoinResult<Key> = {keys: [], enter: [], reenter: [], update: [], park: [], remove: [], duplicate: []};
const NO_NODES: ReadonlyMap<Key, Node> = new Map<Key, Node>();

/** 一个方向的过渡：时长 + 缓动名（`rendx-ease` 的键） */
export interface ChartTransitionStep {
  /** 毫秒。`0` 等价于不动画（默认） */
  readonly duration: number;
  /** `rendx-ease` 里的名字，如 `outCubic`；不认识的名字退回 `linear` */
  readonly easing?: string;
  /** 起始不透明度，默认 0（只有 enter 用） */
  readonly from?: number;
  /** 结束不透明度，默认 0（只有 exit 用） */
  readonly to?: number;
}

/** 数据变化的过渡：只插值**通道值**，几何仍由 mark 按插值后的值重算 */
export interface ChartUpdateStep {
  /** 毫秒。`0` 等价于不动画（默认） */
  readonly duration: number;
  /** `rendx-ease` 里的名字，如 `inOutCubic`；不认识的名字退回 `linear` */
  readonly easing?: string;
}

/**
 * enter / exit 过渡。
 *
 * enter / exit 只动 `opacity`：内置 mark 都不写这个属性，所以过渡不和几何打架，
 * canvas 与 svg 也走同一条路径。`update` 不动属性，改的是喂给 mark 的通道值——
 * 几何仍是「数据 + 标度 + 坐标」的纯函数，所以柱子的新旧高度是算出来的，不是插出来的。
 */
export interface ChartTransitionOptions {
  readonly enter?: ChartTransitionStep;
  readonly exit?: ChartTransitionStep;
  /**
   * 数据变化。插的是**值**不是几何：每帧仍走 mark 的 `update`，
   * 所以柱子长多高依旧由「数据 + 标度 + 坐标」算出，过渡不需要知道任何 mark 的内部结构。
   *
   * 系列 mark（`line` / `area`）走同一条：一个节点装一整组行，所以按**行 key** 逐点插值。
   * 新来的点直接画目标值（它没有过去，借邻居的值等于画一个这行从没有过的数），
   * 走了的点当场离开路径——行集合本身不插，这一帧画的就是新集合。
   */
  readonly update?: ChartUpdateStep;
  /** 同一批里按顺序逐个延后多少毫秒，默认 0（一起动） */
  readonly stagger?: number;
  /**
   * 标度变了（域 / 带宽 / 区间）导致几何要重排时怎么办，默认 `'follow'`。
   *
   * `'follow'` 把每个节点的**映射**从旧标度插到新标度，时长取 `update.duration`：
   * 柱子在移动、变宽变窄的同时继续画着自己的值。插的仍是标度不是几何，mark 每帧重算，
   * 所以柱宽、基线、堆叠、缺值判定一起走。**轴、网格、图例一并跟**：它们是「标度 + plot」
   * 的纯函数，用同一份混合标度重算，所以中途那几帧里刻度与柱高是对得上的。
   *
   * `'freeze'` 是显式关掉这件事：直接跳到新布局。`update.duration` 为 0 时两者等价。
   */
  readonly reflow?: 'freeze' | 'follow';
  /**
   * 重排那一帧离场的节点怎么收场，默认 `'fade'`：留在**旧位置**淡出。
   *
   * 代价是那根柱会横跨在两根新柱之间。`'remove'` 直接摘掉：没有幽灵柱，但少了渐隐。
   * 它和 `reflow` 是两个方向，可以任意组合。
   */
  readonly exitOnReflow?: 'fade' | 'remove';
}

/** 一条过渡记录：一个节点在某段时间里把 `opacity` 从 `from` 走到 `to` */
interface Fade<T> {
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
  readonly restore: {had: boolean; value: unknown};
}

/** 一条数据过渡：同一个节点的通道值从 `from` 走到 `to`，几何每帧按插值结果重算 */
interface UpdateTween<T> {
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
  readonly layout: {readonly from: Readonly<Record<string, Scale>>; readonly to: Readonly<Record<string, Scale>>; readonly fromPlot: PlotRect | null; readonly toPlot: PlotRect | null} | null;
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
interface SeriesUpdateTween<T> {
  readonly child: MarkCell<T>;
  /** 系列 key（分组字段的取值） */
  readonly key: Key;
  readonly node: Node;
  readonly def: SeriesMarkDefinition<T>;
  readonly ctx: MarkContext;
  /** 这一帧要画的行，顺序与渲染时一致（x 升序 / 类别轴原序） */
  readonly rows: readonly {readonly key: Key; readonly datum: T; readonly index: number}[];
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
interface GuideFade {
  readonly node: Node;
  readonly restore: {had: boolean; value: unknown};
  /** 首帧用帧时间戳确定；-1 表示还没开始 */
  start: number;
  readonly duration: number;
  readonly from: number;
  readonly to: number;
  /** 当前写到节点上的值：`#applyGuide` 会整份换掉属性，之后要把它补回去 */
  value: number;
  readonly ease: (t: number) => number;
  /** 淡完就摘下来销毁（退场） */
  readonly dispose: boolean;
}

/**
 * 矩形网格（facet）：按某个字段的取值把一张图切成几格。
 *
 * 切成几列是调用方指定的下标，不是「看画布多宽能放几格」——那需要量文本，而这套东西
 * 一次也不量。列数定下来，行数就是 `ceil(面板数 / 列数)`，每格宽高由外层 plot 均分。
 */
export interface FacetOptions<T = Record<string, unknown>> {
  /** 分组字段；按它的取值切格，顺序是首次出现顺序（与类别域同一套口径） */
  readonly field: string | ((datum: T, index: number) => unknown);
  /** 列数，显式给定 */
  readonly columns: number;
  /** 格间距，默认 0 */
  readonly gap?: {readonly x: number; readonly y: number};
  /** 每格顶部留给标题的高度，默认 0（写 0 就不画标题） */
  readonly titleHeight?: number;
  /** 标题文本，缺省用面板值本身 */
  readonly title?: (value: unknown, index: number) => string;
  /** 每格的坐标系，缺省 `cartesian(plot)`；极坐标网格就写 `plot => polar({...})` */
  readonly coord?: (plot: PlotRect) => Coord;
  /**
   * 标度的归属，默认 `'shared'`：全部面板共用图级标度（量的尺子一样，格与格可比）。
   * `'free'` 每格按自己那段数据算域——形状看得清，但**格与格之间不能比大小**。
   */
  readonly scales?: 'shared' | 'free';
  /**
   * guide 怎么分，默认 `'each'`：每格都画完整的轴与网格。
   *
   * `'edge'` 只画外圈那几条：x 轴落在最后一行，y 轴落在第一列（`side: 'right'` 落在最后一列），
   * 网格仍然每格都画——省地方，但读数要跨过整个网格去看边上的刻度。
   */
  readonly guides?: 'each' | 'edge';
}

/** 逻辑命中的查询条件；字段说明在 `HitOptions` 上 */
export type ChartHitOptions = HitOptions;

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
  /** 用哪个 mark 类型画，默认 'bar'；有 `children` 时作为第一个子层的缺省类型 */
  markType?: string;
  /**
   * 把多个 mark 叠在同一张图上（柱 + 线、柱 + 点 …），按声明顺序绘制，后声明的压在上面。
   *
   * 不传时等价于 `[{type: markType}]` —— 单子层与多子层是同一套实现，没有两条代码路径。
   * 所有子层共用一份数据、一个 `key`、一个坐标系、一个窗口；分叉的只有通道与节点表。
   */
  children?: MarkSpec<T>[];
  /** 系列通道名，默认 `'series'`；数据里没有这个通道时整张图算一个系列 */
  series?: string;
  /** 窗口：按 x 通道的 domain 推出要建节点的数据区间；不传就是全量 */
  window?: ChartWindowOptions | null;
  /** 节点池容量等预算；数字留到按场景标定，这里只留机制 */
  performance?: {maxParked?: number};
  /**
   * 坐标轴 / 网格 / 图例。每次 `render()` 按当时的标度重算，节点按 id 复用。
   *
   * 全部显式尺寸，不做文本测量：轴带 `size`、刻度线 `tickLength`、标签 `label.offset`、
   * 图例 `itemWidth × itemHeight` 都由调用方给。同一份输入产出的坐标永远相同。
   */
  guides?: readonly GuideSpec[];
  /**
   * 是否把 marks 裁到 plot 矩形内，默认 `true`。
   *
   * 裁的是**溢出**：固定域之外的柱、`overscan` 多取的行、压在域边界上的异常点。
   * `false` 时它们会画到坐标轴和图例身上。guide / 标签层永远不裁——它们本来就在 plot 之外。
   */
  clip?: boolean;
  /**
   * 进场 / 退场的过渡。不传就是旧行为：节点一出现就是全不透明，数据没了就立刻摘掉。
   *
   * 只改 `opacity`，且逐帧由 `App.onFrame` 推进：未挂载的 App（测试、静态导出）
   * 不会自己动，靠调用方 `app.advance(t)` 驱动。
   */
  transition?: ChartTransitionOptions;
  /**
   * 矩形网格。不传就是一张图一块 plot，行为与以前完全一致。
   *
   * 这不是坐标系（`Coord` 只管一块 plot 怎么映射）：多格要各持标度、各持节点表，
   * 属于布局层，所以放在插件上而不是塞进 coord。
   */
  facet?: FacetOptions<T>;
  /**
   * 悬停提示。不传就没有 tooltip，也不装指针监听（行为与以前完全一致）。
   *
   * 内容与尺寸都由调用方给定：宽度、行高、内边距是像素常量，`format` 返回字符串数组——
   * 框架不测量文本，也不猜字段含义。
   */
  tooltip?: TooltipOptions<T>;
  /** 刷选。不传就没有刷选，也不占用 `pointer-exclusive` 通道 */
  brush?: BrushOptions;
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

  // 五层分开的目的不只是 z 序：每层的脏标记独立，改标签颜色时 marks 层不会重绘
  layers = [
    {name: CHART_LAYERS.grid, zIndex: 0},
    {name: CHART_LAYERS.marks, zIndex: 1},
    {name: CHART_LAYERS.labels, zIndex: 2},
    {name: CHART_LAYERS.guides, zIndex: 3},
    {name: CHART_LAYERS.overlay, zIndex: 4},
  ];

  #marksLayer: Layer | null = null;
  #guideLayers: Partial<Record<GuideLayerName, Layer | null>> = {};
  /** 最上层：tooltip 与刷选框。除了 marks，只有这层会写东西进来 */
  #overlayLayer: Layer | null = null;
  #tooltip: TooltipOptions<T> | null = null;
  #brushOptions: BrushOptions | null = null;
  /** 指针最近一次落在 plot 里的位置：tooltip 重算与「数据变了之后重绘提示」都靠它 */
  #pointer: [number, number] | null = null;
  #hover: ChartHit<T> | null = null;
  /** tooltip 节点：一个盒子 + 若干行文本 + 可选的十字准线，按需建、之后复用 */
  #tip: {box: Node; crosshair: Node | null; lines: Node[]} | null = null;
  #brushRect: Node | null = null;
  /** 进行中的拖拽；`null` 就是没在拖 */
  #brush: {panel: string | null; from: [number, number]; last: [number, number]; moved: boolean} | null = null;
  #brushSelection: BrushSelection | null = null;
  /** 事件退订：install 时装上，dispose 时一并拆 */
  #eventCleanup: (() => void)[] = [];
  /** 每帧清一次：`(面板, 子层)` → 这一帧该用的标度，双轴图的左右两条轴各取各的 */
  #guideScaleCache = new Map<string, Readonly<Record<string, Scale>>>();
  /** guide 节点按 id 复用：中途插一条 guide 不会让后面全部重建 */
  #guideNodes = new Map<string, {node: Node; layer: Layer; kind: GuideGeometry['kind']; leaving: boolean}>();
  /** guide 节点的进出过渡：与 marks 分开记，`#fades` 那套需要子层与 key 参与 */
  #guideFades = new Map<Node, GuideFade>();
  /** 上一次 render 里 guide 写明了、图上却不存在的子层 id；只报告，不改画法 */
  #guideChildMisses = new Set<string>();
  #guides: readonly GuideSpec[] = [];
  /** 最近一帧的时钟；`-1` 表示这一轮还没跑过帧（起步帧按旧布局画） */
  #now = -1;
  /** 图级标度的重排：guide 里不写 `child` 的轴与网格跟着它走 */
  #graphLayout: LayoutTransition | null = null;
  /** 上一次 render 的图级标度，用来判断这一轮要不要重排 */
  #lastGraphScales: Record<string, Scale> | null = null;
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
  /** 这一帧的面板（目标布局） */
  #panels: FacetPanel[] = [];
  /** 面板计算结果：与数据 / 配置版本绑定，`render()` 每帧都问它 */
  #panelCache: {dataVersion: number; configVersion: number; panels: FacetPanel[]; ofKey: Map<Key, string>; rows: Map<string, T[]>} | null = null;
  /** 面板自己的标度（`scales: 'free'` 时与图级那份不同） */
  #panelResolved = new Map<string, {dataVersion: number; configVersion: number; scales: Record<string, Scale>; domains: Record<string, ChannelDomain>; baselines: Record<string, number>}>();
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
  /** 正在跑的过渡：一个节点至多一条记录 */
  #fades = new Map<Node, Fade<T>>();
  /** 数据过渡。按节点索引：同一个 key 在两张子层里可以重名，节点不会 */
  #updateTweens = new Map<Node, UpdateTween<T>>();
  /** 系列 mark 的数据过渡：一个系列一条，按行插值 */
  #seriesTweens = new Map<Node, SeriesUpdateTween<T>>();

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
    this.#maxParked = options.performance?.maxParked;
    if (options.guides) this.#guides = options.guides;
    if (options.clip !== undefined) this.#clip = options.clip;
    if (options.transition) this.#transition = options.transition;
    if (options.facet) this.#facet = options.facet;
    if (options.tooltip) this.#tooltip = options.tooltip;
    if (options.brush) this.#brushOptions = options.brush;
    this.#mergeChannels();
    // 单 mark 就是「只有一个子层」：两种写法走同一套代码，不存在第二份 render
    const specs: readonly MarkSpec<T>[] = options.children?.length ? options.children : [{type: this.#markType}];
    for (const spec of specs) this.#mount(spec);
    // facet 的面板与 cell 要等数据来才定得下来，这里只把面板算出来，render() 里再对齐 cell
    this.#panelCache = this.#computePanelCache();
    // 内置四种 mark 都注册上：`markType: 'line'` 不该要求调用方再传一次定义
    for (const def of builtinMarks) this.register(def as AnyMarkDefinition<T>);
    for (const def of options.marks ?? []) this.register(def);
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
    if (this.#brushOptions) app.interaction.register('chart', {channels: ['pointer-exclusive'], priority: 25});
    this.#bindPointer(app);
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
  #bindPointer(app: App) {
    if (!this.#tooltip && !this.#brushOptions) return;
    const scene = app.scene;
    const onMove = (event: SimulatedEvent) => this.#handleMove(event.offsetX, event.offsetY);
    const onDown = (event: SimulatedEvent) => this.#handleDown(event);
    const onUp = () => this.#handleUp();
    scene.on('pointermove', onMove);
    scene.on('pointerdown', onDown);
    this.#eventCleanup.push(() => scene.off('pointermove', onMove));
    this.#eventCleanup.push(() => scene.off('pointerdown', onDown));
    // 松手绑在 window：顺着拖到画布外面再松手也要收尾，与 drag-plugin 同一口径
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerup', onUp);
      this.#eventCleanup.push(() => window.removeEventListener('pointerup', onUp));
    }
    const host = app.container;
    if (host) {
      const onLeave = () => {
        this.#pointer = null;
        this.#setHover(null);
      };
      host.addEventListener('pointerleave', onLeave);
      this.#eventCleanup.push(() => host.removeEventListener('pointerleave', onLeave));
    }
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
    const index = this.#specs.findIndex(decl => decl.id === id);
    if (index < 0) return this;
    const decl = this.#specs[index];
    // 一个声明在 facet 下有几份运行态，必须整批卸：只卸第一格会让其余格的节点变成孤儿
    for (const [key, cell] of [...this.#cellIndex]) {
      if (cell.decl !== decl) continue;
      this.#unmount(cell);
      this.#cellIndex.delete(key);
    }
    this.#cells = this.#cells.filter(cell => cell.decl !== decl);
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
    const plots = this.#panels.length === 0 ? [coord.plot] : this.#panels.map(panel => this.#plotOf(panel));
    const path = plots.map(({x, y, width, height}) => `M${x} ${y} L${x + width} ${y} L${x + width} ${y + height} L${x} ${y + height} Z`).join(' ');
    if (!this.#clipPath) this.#clipPath = {id: `rendx-chart-clip-${(clipSeq += 1)}`, path};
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
    return this.#specs.map(decl => decl.id);
  }

  /**
   * 面板 id，按首次出现顺序；没开 facet 时是空表。
   *
   * 空串在这里不会出现：没开 facet 就没有「面板」这个概念，而不是有一个名字为空的面板。
   */
  get panels(): readonly string[] {
    return this.#facet ? this.#panels.map(panel => panel.id) : [];
  }

  /** 还在跑过渡的节点数：全淡完就回到 0，可用来判断「动画是否结束」 */
  get transitioning(): number {
    return this.#fades.size;
  }

  /** 重排过渡是否还在跑：与淡入淡出分开计，`follow` 期间为 true */
  get reflowing(): boolean {
    return this.#graphLayout !== null || this.#cells.some(cell => cell.layout !== null);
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
  #computePanelCache(): {dataVersion: number; configVersion: number; panels: FacetPanel[]; ofKey: Map<Key, string>; rows: Map<string, T[]>} {
    const coord = this.#coord;
    const facet = this.#facet;
    const ofKey = new Map<Key, string>();
    const rows = new Map<string, T[]>();
    const panels: FacetPanel[] = [];

    if (coord && !facet) {
      // 没开 facet：外层 plot 就是它自己的 plot，与以前逐值一致
      panels.push({id: '', value: null, index: 0, cell: coord.plot, plot: coord.plot, title: null});
    } else if (coord && facet) {
      const outer = coord.plot;
      const data = this.#data;
      const order: string[] = [];
      const valueOf = new Map<string, unknown>();
      const idOf = new Map<Key, string>();
      const taken = new Set<string>();
      for (let i = 0; i < data.length; i += 1) {
        const raw = channelValue({field: facet.field}, data[i], i);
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
          rows.set(id, []);
        }
        ofKey.set(this.#keyFn(data[i], i), id);
        (rows.get(id) as T[]).push(data[i]);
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
        const cell = {x: outer.x + col * (width + gapX), y: outer.y + row * (height + gapY), width, height};
        const plot = {x: cell.x, y: cell.y + titleHeight, width, height: Math.max(0, height - titleHeight)};
        const value = valueOf.get(id);
        const title = titleHeight > 0 ? (facet.title ? facet.title(value, index) : String(id)) : null;
        panels.push({id, value, index, cell, plot, title});
      });
    }

    return {dataVersion: this.#dataVersion, configVersion: this.#configVersion, panels, ofKey, rows};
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
        const key = `${decl.id}\u0000${panel.id}`;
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
    const layout = this.#graphLayout;
    const from = layout?.fromPlots?.[panel.id];
    const to = layout?.toPlots?.[panel.id];
    if (!layout || !from || !to) return panel.plot;
    return lerpPlot(from, to, this.#layoutProgress(layout));
  }

  /** 各面板的目标 plot；没开 facet 时是 `null`（不参与重排） */
  #plotMap(): Readonly<Record<string, PlotRect>> | null {
    if (!this.#facet || this.#panels.length === 0) return null;
    const out: Record<string, PlotRect> = {};
    for (const panel of this.#panels) out[panel.id] = panel.plot;
    return out;
  }

  /** 某一面板的数据子集；没开 facet 时就是全量 */
  #dataOf(panel: string | null): readonly T[] {
    if (panel === null) return this.#data;
    return this.#panelCache?.rows.get(panel) ?? [];
  }

  /** 这一格该画哪些 key：窗口之内，且属于这一格 */
  #visibleOf(cell: MarkCell<T>, visible: readonly Key[]): readonly Key[] {
    const panel = cell.panel;
    if (panel === null) return visible;
    const ofKey = this.#panelCache?.ofKey;
    if (!ofKey) return visible;
    return visible.filter(key => ofKey.get(key) === panel);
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
    const data = free ? (this.#panelCache?.rows.get(panel) ?? []) : this.#data;
    const found = this.#panels.find(item => item.id === panel);
    const next = this.#resolveWith(this.#merged, free ? `panel\u0000${panel}` : '', data, found?.plot ?? this.#coord?.plot ?? DRAWABLE);
    this.#panelResolved.set(panel, next);
    return next;
  }

  /**
   * 取一份运行态；两个参数都不传时取第一格。
   *
   * 只给子层 id 时取**第一个面板**的那一份——facet 下同一个子层有几份，这个默认值
   * 与「不传 id 就取第一个子层」是同一套口径。要多面板的其它格就把面板 id 一起写上。
   */
  #cell(childId?: string, panel?: string): MarkCell<T> | undefined {
    for (const cell of this.#cells) {
      if (childId !== undefined && cell.childId !== childId) continue;
      if (panel !== undefined && (cell.panel ?? '') !== panel) continue;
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
   *
   * 配了 `transition` 时多一步：新节点从 `enter.from` 淡入，要走的节点先留在层上淡出，
   * 淡完再按 `park` / `remove` 收场。几何本身仍只由这份函数决定。
   */
  render() {
    const layer = this.#marksLayer;
    const coord = this.#coord;
    if (!layer || !coord) return this;

    this.#syncRows();
    // 面板与 cell 先对齐：多了面板就补 cell，少了就整批卸掉（各自带自己的 join 与节点表）
    this.#syncPanels();
    // 裁剪每帧只算一次：节点只拿这一个引用，不是一人一份路径
    this.#activeClip = this.#ensureClip();
    // 窗口与行顺序属于整张图，不属于子层：所有 mark 看同一段数据
    const visible = this.#visibleKeys(this.#resolve().scales);

    // 图级重排：标度指纹或面板 grid 任一变了都要插，两者共用一段时长与一个进度
    this.#graphLayout = this.#layoutFor(this.#lastGraphScales, this.#resolve().scales, this.#lastPlots, this.#plotMap());

    // 顺序即 z 序：按声明顺序画，晚进的节点也插回自己那一段（见 #insertPoint）
    for (const cell of this.#cells) {
      const def = this.#registry.get(cell.decl.type);
      if (!def) continue;
      const resolved = this.#resolveOf(cell);
      // 重排记录按 cell 算一次：marks 与读这一格的 guides 共用它，进度自然一致
      cell.layout = this.#layoutFor(cell.lastScales, resolved.scales, null, null);
      const ctx: MarkContext = {coord: cell.coord as Coord, scales: resolved.scales, encoding: this.#encodingOf(cell.decl), baselines: resolved.baselines};
      const keys = this.#visibleOf(cell, visible);
      const order = this.#specs.indexOf(cell.decl);
      if (def.series) this.#renderSeries(layer, cell, order, def as SeriesMarkDefinition<T>, ctx, keys);
      else this.#renderRows(layer, cell, order, def as MarkDefinition<T>, ctx, keys);
    }

    // 这一轮的标度与格 rect 到这里才算落账：下一轮拿它当重排的起点
    this.#lastGraphScales = this.#resolve().scales;
    this.#lastPlots = this.#plotMap();

    // guides 依赖标度与 plot：marks 算完再来一遍，刻度位置和柱子必然是同一套映射
    this.#renderGuides();

    // 数据或布局变了：提示按新标度重算一遍，不然它会停在旧值上（刷选进行中时不弹）
    if (this.#pointer && this.#tooltip && !this.#brush) this.hoverAt(this.#pointer[0], this.#pointer[1]);

    // 有过渡就要有帧：挂载时靠 rAF 链推进；未挂载（测试 / 静态导出）交给调用方 advance
    this.#kick();

    return this;
  }

  // ────────────────────────────────────────────
  //  交互：逻辑命中 / tooltip / 刷选
  // ────────────────────────────────────────────

  /** 当前悬停命中的那一行；没有就是 `null` */
  get hover(): ChartHit<T> | null {
    return this.#hover;
  }

  /** tooltip 的节点（盒子 / 行文本 / 十字准线）；没弹提示时是空数组 */
  get tooltipNodes(): readonly Node[] {
    const tip = this.#tip;
    if (!tip) return [];
    return [tip.box, ...(tip.crosshair ? [tip.crosshair] : []), ...tip.lines];
  }

  /** 刷选框的节点；没刷过就是 `null` */
  get brushNode(): Node | null {
    return this.#brushRect;
  }

  /** 最近一次刷选的结果；没选过就是 `null` */
  get brushSelection(): BrushSelection | null {
    return this.#brushSelection;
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
      if ((cell.panel ?? '') !== context.panel.id) continue;
      values[cell.childId] = this.#valuesOf(datum, index, this.#mergeFor(cell.decl));
    }

    // 吸附点：驱动轴上落到那一行，另一轴取指针。十字准线画在它上面，
    // 所以“命中的到底是哪一列”是看得见的，而不是靠猜
    const axis = context.query.axis ?? 'x';
    const [lx, ly] = context.query.coord.invert(px, py);
    const at = project(context.query.scales[axis], primary.values[axis]);
    const snap: [number, number] = at === undefined ? [px, py] : axis === 'x' ? context.query.coord.map(at, ly) : context.query.coord.map(lx, at);

    return {
      panel: context.panel.id === '' ? null : context.panel.id,
      axis,
      key: primary.key,
      keys: hit.rows.map(row => row.key),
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
    if (!this.#tooltip || px === null) {
      this.#pointer = null;
      this.#setHover(null);
      return null;
    }
    this.#pointer = [px, py];
    const hit = this.hitTest(px, py, this.#tooltip.hit ?? {});
    this.#setHover(hit);
    return hit;
  }

  /** 开始在某个像素刷选；`false` 表示这个位置不在 plot 里（或没配 brush / 通道被占） */
  startBrush(px: number, py: number): boolean {
    const options = this.#brushOptions;
    const app = this.#app;
    if (!options || !app || this.#brush) return false;
    if (app.interaction.isLockedByOther('pointer-exclusive', 'chart')) return false;
    const panel = this.#panelAt(px, py);
    if (!panel) return false;
    // 拿不到锁就不画：另一只手（拖拽 / 框选）已经在用这条通道了
    if (!app.interaction.acquire('pointer-exclusive', 'chart')) return false;
    this.#brush = {panel: panel.id === '' ? null : panel.id, from: [px, py], last: [px, py], moved: false};
    // 拖的时候先收起提示：盒子会挡住框
    this.#pointer = null;
    this.#setHover(null);
    return true;
  }

  brushTo(px: number, py: number) {
    const brush = this.#brush;
    const options = this.#brushOptions;
    if (!brush || !options) return;
    brush.last = [px, py];
    const plot = this.#plotAt(brush.panel);
    if (!plot) return;
    const axes = options.axes ?? 'x';
    const dx = Math.abs(brush.last[0] - brush.from[0]);
    const dy = Math.abs(brush.last[1] - brush.from[1]);
    const distance = axes === 'x' ? dx : axes === 'y' ? dy : Math.hypot(dx, dy);
    brush.moved = brush.moved || distance > (options.threshold ?? 3);
    this.#drawBrush(brush.moved ? brushBox(plot, brush.from, brush.last, axes) : null);
  }

  /** 松手收尾：算选中了哪些行并回调。框留在画布上，直到 `clearBrush()` */
  endBrush(): BrushSelection | null {
    const brush = this.#brush;
    const app = this.#app;
    if (!brush) return null;
    this.#brush = null;
    app?.interaction.release('pointer-exclusive', 'chart');
    const options = this.#brushOptions;
    const plot = this.#plotAt(brush.panel);
    // 没拖开（当作点击）就不算刷选，上一次的选择保持不动
    if (!brush.moved || !options || !plot) return null;

    const axes = options.axes ?? 'x';
    const panel = this.#panels.find(item => (item.id === '' ? null : item.id) === brush.panel);
    if (!panel) return null;
    const query = this.#queryOf(panel, {axis: axes === 'y' ? 'y' : 'x'});
    if (!query) return null;

    const selection = brushSelection(query, brushBox(plot, brush.from, brush.last, axes), axes, brush.panel);
    this.#brushSelection = selection;
    options.onSelect?.(selection);
    this.#kick();
    return selection;
  }

  /** 收起刷选框与选择结果 */
  clearBrush() {
    this.#brushSelection = null;
    this.#drawBrush(null);
  }

  /** 像素 → 面板：按格 rect 包含判定，不在任何格里就是不命中 */
  #panelAt(px: number, py: number): FacetPanel | undefined {
    this.#syncRows();
    this.#syncPanels();
    return this.#panels.find(item => containsPoint(this.#plotOf(item), px, py));
  }

  #plotAt(panel: string | null): PlotRect | null {
    const found = this.#panels.find(item => (item.id === '' ? null : item.id) === panel);
    return found ? this.#plotOf(found) : null;
  }

  #hitContext(px: number, py: number, options: ChartHitOptions): {panel: FacetPanel; query: HitQuery} | null {
    this.#syncRows();
    this.#syncPanels();
    const panel = options.panel === undefined ? this.#panelAt(px, py) : this.#panels.find(item => item.id === options.panel);
    if (!panel) return null;
    const query = this.#queryOf(panel, options);
    return query ? {panel, query} : null;
  }

  /**
   * 一个面板的命中输入。
   *
   * 驱动子层默认取第一个带这个通道标度的子层；重排进行中交给它**混合标度**，
   * 这样命中的是画面上那一列，而不是 600ms 后才会到的那一列（与 guides 同一口径）。
   */
  #queryOf(panel: FacetPanel, options: ChartHitOptions): HitQuery | null {
    const axis = options.axis ?? 'x';
    const inPanel = this.#cells.filter(cell => (cell.panel ?? '') === panel.id);
    const cell = options.by === undefined ? inPanel.find(item => this.#resolveOf(item).scales[axis]) : inPanel.find(item => item.childId === options.by);
    if (!cell) return null;

    const resolved = this.#resolveOf(cell);
    const layout = cell.layout;
    const scales = layout ? lerpScales(layout.from, layout.to, this.#layoutProgress(layout)) : resolved.scales;
    const plot = this.#plotOf(panel);
    const cache = this.#hitRowsOf(cell);
    const visible = this.#visibleOf(cell, this.#visibleKeys(scales));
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
    return {coord: this.#coordFor(plot), scales, rows, axis, radius: options.radius};
  }

  /**
   * 一个 cell 的命中行表，按「数据版本 + 通道版本」缓存。
   *
   * facet 下每格只收属于自己那一段：判定用的是面板缓存里那份 `ofKey`，
   * 与绘制时的 `#visibleOf` 同一套口径，所以「点得到的那批行」与「画出来的那批行」始终一致。
   */
  #hitRowsOf(cell: MarkCell<T>): {dataVersion: number; configVersion: number; all: readonly HitRow[]; byKey: Map<Key, HitRow>} {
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
      const row: HitRow = {key, index, values: this.#valuesOf(datum, index, merged)};
      all.push(row);
      byKey.set(key, row);
    }

    const next = {dataVersion: this.#dataVersion, configVersion: this.#configVersion, all, byKey};
    cell.hitRows = next;
    return next;
  }

  #setHover(hit: ChartHit<T> | null) {
    this.#hover = hit;
    if (!this.#tooltip) return;
    if (!hit) this.#hideTip();
    else this.#drawTip(hit);
  }

  #hideTip() {
    const tip = this.#tip;
    if (!tip) return;
    if (!tip.box.display) return;
    tip.box.display = false;
    if (tip.crosshair) tip.crosshair.display = false;
    for (const line of tip.lines) line.display = false;
    this.#kick();
  }

  #drawTip(hit: ChartHit<T>) {
    const options = this.#tooltip;
    const layer = this.#overlayLayer;
    if (!options || !layer) return;
    const plot = this.#plotAt(hit.panel);
    if (!plot) return;

    const lines = (options.format ?? defaultTooltipLines)(hit);
    const layout = tooltipLayout(options, plot, [hit.px, hit.py], lines);
    const tip = this.#ensureTip(lines.length, Boolean(options.crosshair));

    tip.box.display = true;
    tip.box.attrs.from({fill: options.fill ?? '#ffffff', stroke: options.stroke ?? '#d0d7de', strokeWidth: 1});
    (tip.box.shape as RectShape).from(layout.box.x, layout.box.y, layout.box.width, layout.box.height);
    tip.box.setDirty(true);

    for (let i = 0; i < tip.lines.length; i += 1) {
      const node = tip.lines[i];
      const line = layout.lines[i];
      if (!line) {
        node.display = false;
        continue;
      }
      node.display = true;
      node.attrs.from({fill: i === 0 ? (options.color ?? '#1f2933') : (options.color ?? '#475467'), fontSize: options.fontSize ?? 11, fontFamily: 'inherit', textAnchor: 'start', dominantBaseline: 'auto'});
      (node.shape as TextShape).from(line.text, line.x, line.y);
      node.setDirty(true);
    }

    const crosshair = tip.crosshair;
    if (crosshair) {
      crosshair.display = true;
      crosshair.attrs.from({stroke: options.crosshair?.stroke ?? '#98a2b3', strokeWidth: 1});
      const shape = crosshair.shape as LineShape;
      if (hit.axis === 'x') shape.from(hit.snap[0], plot.y, hit.snap[0], plot.y + plot.height);
      else shape.from(plot.x, hit.snap[1], plot.x + plot.width, hit.snap[1]);
      crosshair.setDirty(true);
    }

    this.#kick();
  }

  #ensureTip(count: number, withCrosshair: boolean) {
    const layer = this.#overlayLayer as Layer;
    let tip = this.#tip;
    if (!tip) {
      const box = Node.create('rect', {});
      box.setName('chart:tooltip');
      box.setPointerEvents(false);
      // 同层里的顺序靠 z：刷选框在下、准线在中、文本在上
      box.z = 2;
      layer.add(box);
      tip = {box, crosshair: null, lines: []};
      this.#tip = tip;
    }
    if (withCrosshair && !tip.crosshair) {
      const crosshair = Node.create('line', {});
      crosshair.setName('chart:crosshair');
      crosshair.setPointerEvents(false);
      crosshair.z = 1;
      layer.add(crosshair);
      tip.crosshair = crosshair;
    }
    while (tip.lines.length < count) {
      const line = Node.create('text', {});
      line.setName(`chart:tooltip:${tip.lines.length}`);
      line.setPointerEvents(false);
      line.z = 3;
      layer.add(line);
      tip.lines.push(line);
    }
    return tip;
  }

  #drawBrush(box: BrushBox | null) {
    const layer = this.#overlayLayer;
    if (!layer) return;
    if (!box) {
      if (this.#brushRect && this.#brushRect.parent === layer) layer.remove(this.#brushRect);
      this.#kick();
      return;
    }
    let node = this.#brushRect;
    if (!node) {
      node = Node.create('rect', {fill: this.#brushOptions?.fill ?? 'rgba(91, 143, 249, 0.14)', stroke: this.#brushOptions?.stroke ?? '#5b8ff9', strokeWidth: 1});
      node.setName('chart:brush');
      node.setPointerEvents(false);
      node.z = 0;
      this.#brushRect = node;
    }
    if (node.parent !== layer) layer.add(node);
    (node.shape as RectShape).from(box.x, box.y, box.width, box.height);
    node.setDirty(true);
    this.#kick();
  }

  #handleMove(px: number, py: number) {
    if (this.#brush) {
      this.brushTo(px, py);
      return;
    }
    if (this.#tooltip) this.hoverAt(px, py);
  }

  #handleDown(event: SimulatedEvent) {
    const button = (event.nativeEvent as PointerEvent | undefined)?.button;
    if (button !== undefined && button !== 0) return;
    this.startBrush(event.offsetX, event.offsetY);
  }

  #handleUp() {
    if (!this.#brush) return;
    this.endBrush();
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
    const out = new Map<string, Node>();
    for (const [id, entry] of this.#guideNodes) out.set(id, entry.node);
    return out;
  }

  /**
   * 上一次 `render()` 里，guide 的 `child` 写了但图上没有这个子层。
   *
   * 这种 guide 一个节点也不产出（不拿别的子层顶替），所以这里把它报出来——
   * 否则“轴突然不见了”只能靠肉眼查。
   */
  get guideChildMisses(): readonly string[] {
    return [...this.#guideChildMisses];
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
      if (!found) {
        this.#guideChildMisses.add(child);
        return undefined;
      }
      const key = `${panel.id}\u0000${child}`;
      const hit = this.#guideScaleCache.get(key);
      if (hit) return hit;
      const layout = found.layout;
      const scales = layout ? lerpScales(layout.from, layout.to, this.#layoutProgress(layout)) : this.#resolveOf(found).scales;
      this.#guideScaleCache.set(key, scales);
      return scales;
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
      return layout ? lerpScales(layout.from, layout.to, this.#layoutProgress(layout)) : this.#resolveOf(cell).scales;
    }
    // 一个 cell 都没有（空数据 / 没有子层）：退回图级，别让轴整条消失
    const layout = this.#graphLayout;
    if (layout && this.#facet?.scales !== 'free') return lerpScales(layout.from, layout.to, this.#layoutProgress(layout));
    return this.#resolvePanel(panel.id === '' ? null : panel.id).scales;
  }

  /** 按当前标度重算 guides；节点按 id 复用，消失的才销毁 */
  #renderGuides() {
    const coord = this.#coord;
    if (!coord) return;

    this.#guideChildMisses.clear();
    this.#guideScaleCache.clear();
    const wanted: GuideNodeSpec[] = [];
    // 空数据时没有面板，但仍要把轴画出来：退回外层 plot，刻度由标度自己给
    const panels = this.#panels.length === 0 ? [{id: '', value: null, index: 0, cell: coord.plot, plot: coord.plot, title: null}] : this.#panels;
    const edge = this.#facet?.guides === 'edge';
    for (const panel of panels) {
      const plot = this.#plotOf(panel);
      const panelCoord = this.#coordFor(plot);
      const scales = this.#guideScales(panel);
      const scalesFor = this.#guideScalesFor(panel);
      for (const spec of this.#guides) {
        // 图例是整张图一份：每格都画一遍会叠在同一个位置，看起来像加粗了
        if (spec.type === 'legend' && panel.index > 0) continue;
        if (edge && !this.#guideOnEdge(spec, panel, panels.length)) continue;
        for (const node of buildGuides([spec], {coord: panelCoord, plot, scales, scalesFor, dpr: defaultDpr()})) {
          // 图例是整张图的一份，不挂面板前缀：否则某格消失时它会被当成新节点重建
          const global = panel.id === '' || spec.type === 'legend';
          wanted.push(global ? node : {...node, id: `${panel.id}/${node.id}`});
        }
      }
      if (panel.title !== null) wanted.push(this.#guideTitle(panel, plot));
    }
    const seen = new Set<string>();

    for (const spec of wanted) {
      const layer = this.#guideLayers[spec.layer];
      if (!layer) continue;
      seen.add(spec.id);

      const existing = this.#guideNodes.get(spec.id);
      if (existing && existing.layer === layer && existing.kind === spec.geometry.kind) {
        // 淡出还没画完、同一个 id 又要回来了：复用原节点，从当前不透明度接着淡入
        const reviving = existing.leaving;
        const opacity = reviving ? this.#opacityOf(existing.node) : 1;
        existing.leaving = false;
        if (reviving) {
          // 取消退场：没配 enter 时节点直接回到全不透明，不会卡在半透明上
          this.#cancelGuideFade(existing.node);
          existing.node.setPointerEvents(true);
        }
        this.#applyGuide(existing.node, spec);
        if (reviving && (this.#transition?.enter?.duration ?? 0) > 0) this.#startGuideFade(existing.node, 'enter', opacity);
        continue;
      }
      if (existing) this.#dropGuide(spec.id);

      const node = Node.create(spec.geometry.kind, spec.attrs);
      node.setName(spec.id);
      layer.add(node);
      this.#guideNodes.set(spec.id, {node, layer, kind: spec.geometry.kind, leaving: false});
      this.#applyGuide(node, spec);
      this.#startGuideFade(node, 'enter');
    }

    // 不再需要的节点：配了 exit 就先淡出，淡完再摘；没配就是当场摘
    const exitDuration = this.#transition?.exit?.duration ?? 0;
    for (const [id, entry] of [...this.#guideNodes]) {
      if (seen.has(id) || entry.leaving) continue;
      if (exitDuration <= 0) {
        this.#dropGuide(id);
        continue;
      }
      entry.leaving = true;
      this.#startGuideFade(entry.node, 'exit');
    }
  }

  /**
   * `guides: 'edge'` 时这条 guide 画在哪几格。
   *
   * 网格每格都要（否则读数没有参照），图例只一份；轴按位置分：x 轴落在最后一行，
   * y 轴落在第一列，`side: 'right'` 的落在最后一列——右轴跟着右边缘走，不是跟着第一列。
   */
  #guideOnEdge(spec: GuideSpec, panel: FacetPanel, count: number): boolean {
    if (spec.type !== 'axis') return true;
    const columns = Math.max(1, Math.floor(this.#facet?.columns ?? 1));
    const rows = Math.max(1, Math.ceil(count / columns));
    if ((spec.axis ?? 'x') === 'x') return panel.index >= (rows - 1) * columns;
    const col = panel.index % columns;
    return (spec.side ?? 'left') === 'right' ? col === columns - 1 : col === 0;
  }

  /** 面板标题：贴在画图区正上方，水平居中；标题带高度是调用方给的，所以位置不用量 */
  #guideTitle(panel: FacetPanel, plot: PlotRect): GuideNodeSpec {
    return {
      id: panel.id === '' ? 'facet:title' : `${panel.id}/facet:title`,
      layer: 'labels',
      attrs: {fill: '#475467', fontSize: 11, fontFamily: 'inherit', textAnchor: 'middle', dominantBaseline: 'auto'},
      geometry: {kind: 'text', text: panel.title as string, x: plot.x + plot.width / 2, y: plot.y - 6},
    };
  }

  /** 写一个 guide 节点的属性与几何；旋转以锚点为中心，交给节点矩阵 */
  #applyGuide(node: Node, spec: GuideNodeSpec) {
    node.attrs.from(spec.attrs);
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
    // `attrs.from` 是整份替换，淡入淡出中的 guide 要把当前不透明度补回去
    const fade = this.#guideFades.get(node);
    if (fade) node.attrs.set('opacity', fade.value);
    // `RectShape.from` 不标脏，几何变了必须自己刷一次
    node.setDirty(true);
  }

  #dropGuide(id: string) {
    const entry = this.#guideNodes.get(id);
    if (!entry) return;
    this.#guideFades.delete(entry.node);
    if (entry.node.parent === entry.layer) entry.layer.remove(entry.node);
    entry.node.dispose();
    this.#guideNodes.delete(id);
  }

  /**
   * 起一条 guide 节点的进入 / 退出过渡。
   *
   * 辅助元素不是数据，但它出现的时机和柱子进场就是同一件事：新区间多出来的刻度线、
   * 图例里多出来的条目，要跟对应的柱子一起淡进来，而不是硬闪一下。
   * 只动 opacity，时长与缓动直接复用 `transition.enter` / `transition.exit`。
   */
  #startGuideFade(node: Node, phase: 'enter' | 'exit', fromOverride?: number) {
    const step = phase === 'enter' ? this.#transition?.enter : this.#transition?.exit;
    const duration = step?.duration ?? 0;
    const prev = this.#guideFades.get(node);
    const restore = prev?.restore ?? this.#snapshotOpacity(node);
    if (prev) this.#guideFades.delete(node);

    if (duration <= 0) {
      this.#restoreOpacity(node, restore);
      return;
    }

    const from = fromOverride ?? (phase === 'enter' ? (step?.from ?? 0) : this.#opacityOf(node));
    const to = phase === 'enter' ? 1 : (step?.to ?? 0);
    this.#guideFades.set(node, {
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
    this.#writeOpacity(node, from);
    // 淡出中的辅助元素不该再被点中
    if (phase === 'exit') node.setPointerEvents(false);
  }

  /** 取消节点上挂着的 guide 过渡（不销毁节点） */
  #cancelGuideFade(node: Node) {
    const fade = this.#guideFades.get(node);
    if (!fade) return;
    this.#guideFades.delete(node);
    if (fade.dispose) this.#restoreOpacity(node, fade.restore);
  }

  /** 逐帧推进 guide 的进入 / 退出；返回是否还有在跑的 */
  #stepGuideFades(time: number): boolean {
    if (this.#guideFades.size === 0) return false;

    const done: GuideFade[] = [];
    for (const fade of this.#guideFades.values()) {
      if (fade.start < 0) fade.start = time;
      const raw = fade.duration > 0 ? (time - fade.start) / fade.duration : 1;
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      fade.value = fade.from + (fade.to - fade.from) * fade.ease(t);
      this.#writeOpacity(fade.node, fade.value);
      if (t >= 1) done.push(fade);
    }

    for (const fade of done) {
      if (this.#guideFades.get(fade.node) !== fade) continue;
      this.#guideFades.delete(fade.node);
      this.#restoreOpacity(fade.node, fade.restore);
      if (!fade.dispose) continue;
      // 淡完才摘：这几帧里它仍然挂在层上，只是透明
      for (const [id, entry] of [...this.#guideNodes]) if (entry.node === fade.node) this.#dropGuide(id);
    }

    return this.#guideFades.size > 0;
  }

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
    this.#resurrect(child, visible);
    const join = child.rows.join.compare(visible, key => this.#rows.has(key));

    this.#exit(child, 'rows', join.remove, 'remove', def);
    this.#exit(child, 'rows', join.park, 'park', def);
    // 这一帧还在的 key 才有「上一次的值」；出场的一律丢掉，回来时从目标值开始
    const live = new Set(join.keys);
    this.#dropUpdatesOf(child, key => !live.has(key));

    // 游标一次性算好：池里回来的节点也按这个位置往后排，不会被追加到上层子层之上
    let at = this.#insertPoint(layer, order);
    const stagger = this.#stagger();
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
        this.#startFade(child, key, node, 'rows', 'enter', entered * stagger);
        entered += 1;
        created = true;
      }
      // 池里回来的节点没有父节点，重新挂上去；已经在层上的不要再 add（会重复入 children）
      if (!node.parent) layer.add(node, at++);
      const target = this.#valuesOf(datum, index, merged);
      // 新节点没有「上一次的值」：直接画目标值，出现这件事交给 enter 淡入
      const next = this.#startUpdate(child, key, node, target, ctx, def, datum, index, created, plotMoved);
      def.update(node, {key, datum, index, values: next.values}, next.ctx);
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

    const groups = this.#groupRows(child, visible);
    this.#resurrect(child, [...groups.keys()]);
    const join = child.series.join.compare([...groups.keys()], key => groups.has(key));

    this.#exit(child, 'series', join.remove, 'remove', def);
    this.#exit(child, 'series', join.park, 'park', def);
    // 这一帧还在的系列才有「上一次的值」：整条走了的丢掉，回来时从目标值开始
    const live = new Set(join.keys);
    this.#dropSeriesUpdatesOf(child, key => !live.has(key));

    let at = this.#insertPoint(layer, order);
    const stagger = this.#stagger();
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
        this.#startFade(child, key, node, 'series', 'enter', entered * stagger);
        entered += 1;
        created = true;
      }
      if (!node.parent) layer.add(node, at++);
      const next = this.#startSeriesUpdate(child, key, node, groups.get(key) as MarkRow<T>[], ctx, def, created, plotMoved);
      def.update(node, next.rows, next.ctx);
      this.#attachClip(node, child.decl.spec.clip);
    }
    child.lastScales = ctx.scales;
    child.lastSignature = signature;
    child.lastPlot = child.plot;
  }

  /**
   * 把窗口内的行按系列分组，组内保证 x 升序。
   *
   * 顺序不能交给调用方：折线按数据顺序画会来回折，而“数据恰好已经排好”不能当作假设。
   * 类别轴不排序——类别的顺序就是轴上的顺序，它来自 domain，不是数值大小。
   */
  #groupRows(child: MarkCell<T>, visible: readonly Key[]): Map<Key, MarkRow<T>[]> {
    const groups = new Map<Key, MarkRow<T>[]>();
    const merged = this.#mergeFor(child.decl);
    const spec = merged[child.decl.spec.series ?? this.#seriesChannel];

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
      bucket.push({key, datum, index, values: this.#valuesOf(datum, index, merged)});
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
  #exit(child: MarkCell<T>, side: 'rows' | 'series', keys: readonly Key[], mode: 'park' | 'remove', def: AnyMarkDefinition<T> | null) {
    if (keys.length === 0) return;
    const table = side === 'rows' ? child.rows.nodes : child.series.nodes;
    const leaving: {key: Key; node: Node}[] = [];
    for (const key of keys) {
      const node = table.get(key);
      if (!node) continue;
      leaving.push({key, node});
      // 系列整条走：逐点值与还在跑的过渡一起丢掉，回来时从目标值开始
      if (side === 'series') {
        child.seriesValues.delete(key);
        this.#seriesTweens.delete(node);
      }
      // remove 侧先离开节点表：这批数据已经没了。join 的 `has` 看的是数据，不受影响
      if (mode === 'remove') table.delete(key);
    }
    if (leaving.length === 0) return;

    // 重排那一帧可以不要淡出：留在旧位置的幽灵柱会横跨两根新柱
    const instant = child.layoutChanged && this.#transition?.exitOnReflow === 'remove';
    if (instant || (this.#transition?.exit?.duration ?? 0) <= 0) {
      const nodes: Node[] = [];
      for (const {node} of leaving) {
        if (mode === 'remove') {
          def?.destroy?.(node);
          this.#rank.delete(node);
        }
        // 淡入还没画完就要走：先把 opacity 还原，别把半透明留在池里
        this.#cancelFade(node);
        nodes.push(node);
      }
      this.#detach(nodes);
      return;
    }

    const stagger = this.#stagger();
    leaving.forEach(({key, node}, i) => {
      this.#startFade(child, key, node, side, 'exit', i * stagger, mode, def);
      child.exiting.set(key, {node, side, mode});
    });
  }

  /**
   * 淡出还没画完，同 key 又回来了：把节点从「淡出中」抢回来，从当前不透明度淡回 1。
   *
   * 节点身份不变是关键——换一个节点，命中、临时引用和池里的旧节点都会错位。
   */
  #resurrect(child: MarkCell<T>, keys: readonly Key[]) {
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
      this.#startFade(child, key, entry.node, entry.side, 'enter', 0, null, null, this.#opacityOf(entry.node));
    }
  }

  /**
   * 起一条过渡。
   *
   * `from` 只在「复活」时显式给：那时要从当前不透明度接着淡。
   */
  #startFade(child: MarkCell<T>, key: Key, node: Node, side: 'rows' | 'series', phase: 'enter' | 'exit', delay: number, end: 'park' | 'remove' | null = null, def: AnyMarkDefinition<T> | null = null, from?: number) {
    const step = phase === 'enter' ? this.#transition?.enter : this.#transition?.exit;
    const duration = step?.duration ?? 0;
    const prev = this.#fades.get(node);
    const restore = prev?.restore ?? this.#snapshotOpacity(node);
    if (prev) this.#fades.delete(node);

    if (duration <= 0) {
      this.#restoreOpacity(node, restore);
      return;
    }

    const start = phase === 'enter' ? (from ?? step?.from ?? 0) : this.#opacityOf(node);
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
    if (phase === 'enter') this.#writeOpacity(node, start);
  }

  /** 取消一个节点上还挂着的过渡（不销毁节点） */
  #cancelFade(node: Node) {
    const fade = this.#fades.get(node);
    if (!fade) return;
    this.#fades.delete(node);
    if (fade.child.exiting.get(fade.key)?.node === node) fade.child.exiting.delete(fade.key);
    this.#restoreOpacity(node, fade.restore);
  }

  /** 一个子层某一侧正在淡出的记录：清理节点时必须一起清，否则它们会永远留在层上 */
  #dropFadesOf(child: MarkCell<T>, side: 'rows' | 'series') {
    for (const fade of [...this.#fades.values()]) {
      if (fade.child !== child || fade.side !== side) continue;
      this.#fades.delete(fade.node);
      child.exiting.delete(fade.key);
      this.#restoreOpacity(fade.node, fade.restore);
      // 还在节点表里的交给 clear 去销毁；remove 侧早已离表，这里不管就没人管了
      if (fade.end === 'remove') {
        fade.def?.destroy?.(fade.node);
        this.#rank.delete(fade.node);
        this.#detach([fade.node]);
      }
    }
  }

  /**
   * 逐帧推进过渡。
   *
   * 由 `App.onFrame` 调，帧时间戳由引擎给：测试用 `app.advance(t)` 就能把动画推到
   * 任意确定的位置，不需要 mock rAF、也不依赖真实耗时。
   * 返回 `true` 表示还有过渡在跑，rAF 链继续——即使这一帧一个属性都没变。
   */
  #step = (time: number): boolean => {
    this.#now = time;
    const fading = this.#stepFades(time);
    const updating = this.#stepUpdates(time);
    const series = this.#stepSeriesUpdates(time);
    const reflowing = this.#stepLayout(time);
    const guideFading = this.#stepGuideFades(time);
    return fading || updating || series || reflowing || guideFading;
  };

  /**
   * 推进重排：marks 已经在 `#stepUpdates` 里按混合标度重画过了，这里补上 guides。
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
      if (this.#layoutProgress(graph) < 1) active = true;
    }
    for (const cell of this.#cells) {
      const layout = cell.layout;
      if (!layout) continue;
      any = true;
      if (layout.start < 0) layout.start = time;
      if (this.#layoutProgress(layout) < 1) active = true;
    }
    if (!any) return false;

    // 格 rect 也在动：裁剪框要跟着换（同一个 ClipPath 对象，改 path 即全层生效）
    if (graph?.fromPlots) this.#activeClip = this.#ensureClip();
    // 收尾那一帧也算一次：t = 1 的混合标度就是新标度，与「新数据直接渲染」逐值相等
    this.#renderGuides();
    if (!active) {
      this.#graphLayout = null;
      for (const cell of this.#cells) cell.layout = null;
    }
    return active;
  }

  /**
   * 重排进度（已经过缓动）。
   *
   * 还没跑过帧（`start < 0`）时一律返回 0：起步帧必须是上一帧的画面，
   * 否则第一帧先跳到新布局再插回旧位置，看起来像闪了一下。
   */
  #layoutProgress(layout: LayoutTransition): number {
    if (layout.start < 0 || this.#now < 0) return 0;
    const raw = layout.duration > 0 ? (this.#now - layout.start) / layout.duration : 1;
    const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
    return layout.ease(t);
  }

  /** 推进淡入淡出；返回是否还有在跑的 */
  #stepFades(time: number): boolean {
    if (this.#fades.size === 0) return false;

    const done: Fade<T>[] = [];
    for (const fade of this.#fades.values()) {
      if (fade.start < 0) fade.start = time;
      const raw = fade.duration > 0 ? (time - fade.start - fade.delay) / fade.duration : 1;
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      this.#writeOpacity(fade.node, fade.from + (fade.to - fade.from) * fade.ease(t));
      if (t >= 1) done.push(fade);
    }

    if (done.length > 0) {
      const nodes: Node[] = [];
      for (const fade of done) {
        // 同一帧里被复活 / 重启过的旧记录不能再收一次
        if (this.#fades.get(fade.node) !== fade) continue;
        this.#fades.delete(fade.node);
        if (fade.child.exiting.get(fade.key)?.node === fade.node) fade.child.exiting.delete(fade.key);
        this.#restoreOpacity(fade.node, fade.restore);
        if (fade.phase !== 'exit') continue;
        if (fade.end === 'remove') {
          fade.def?.destroy?.(fade.node);
          this.#rank.delete(fade.node);
        }
        nodes.push(fade.node);
      }
      // 一帧里淡完的节点一次性摘：逐个 `layer.remove` 是 O(n²)
      this.#detach(nodes);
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
      const values = {...tween.to};
      for (const name of tween.fields) {
        const a = tween.from[name] as number;
        const b = tween.to[name] as number;
        values[name] = a + (b - a) * eased;
      }
      // 重排插值每帧换一份混合标度与混合 plot：几何仍由 mark 重算，柱宽 / 基线 / 缺值判定一起走
      const ctx = tween.layout ? this.#lerpContext(tween.ctx, tween.layout, eased) : tween.ctx;
      tween.def.update(node, {key: tween.key, datum: tween.datum, index: tween.index, values}, ctx);
      // 记住「现在画到哪」：过渡中途又被渲染时，新的一轮从这里接着走，不跳回去
      tween.child.values.set(tween.key, values);
      if (t >= 1) this.#updateTweens.delete(node);
    }

    return this.#updateTweens.size > 0;
  }

  /**
   * 这一轮要不要把映射插起来。
   *
   * 判据是标度指纹（域 / 区间 / 带宽），不是数据长度：值顶开域同样算重排，
   * 而只改颜色、只换标签不该触发任何东西。
   * `reflow` 缺省就是 `'follow'`——长度一变柱子跟着滑动是默认行为，想瞬移才写 `'freeze'`。
   */
  #layoutFor(prev: Record<string, Scale> | null, next: Record<string, Scale>, prevPlots: Readonly<Record<string, PlotRect>> | null, nextPlots: Readonly<Record<string, PlotRect>> | null): LayoutTransition | null {
    const step = this.#transition?.update;
    const duration = step?.duration ?? 0;
    if (duration <= 0 || !prev) return null;
    if ((this.#transition?.reflow ?? 'follow') !== 'follow') return null;
    const plotsMoved = nextPlots !== null && plotsSignature(prevPlots) !== plotsSignature(nextPlots);
    // 标度与格 rect 都没变就不插：只改颜色、只换标签不该让任何东西动起来
    if (scaleSignature(prev) === scaleSignature(next) && !plotsMoved) return null;
    return {
      from: prev,
      to: next,
      fromPlots: plotsMoved ? prevPlots : null,
      toPlots: plotsMoved ? nextPlots : null,
      start: -1,
      duration,
      ease: easeMap[step?.easing ?? 'inOutCubic'] ?? easeMap.linear,
    };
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
    return {from: scales?.from ?? cell.lastScales ?? {}, to: scales?.to ?? cell.lastScales ?? {}, fromPlot, toPlot};
  }

  /** 按进度合成这一帧的上下文：标度与坐标系都插到 `eased` 那个位置 */
  #lerpContext(ctx: MarkContext, layout: NonNullable<UpdateTween<T>['layout']>, eased: number): MarkContext {
    const scales = lerpScales(layout.from, layout.to, eased);
    const coord = layout.fromPlot && layout.toPlot ? this.#coordFor(lerpPlot(layout.fromPlot, layout.toPlot, eased)) : ctx.coord;
    return {...ctx, coord, scales};
  }

  /**
   * 数据变化：同一个 key 的通道值从「上次画的」走到「这次的」。
   *
   * 插的是值与映射，都不是几何，所以不需要任何 mark 声明「哪些属性可插值」。
   * 返回这一帧该画的值**和上下文**——起步帧等于上一帧的画面，否则会先闪一下新高度 / 新位置。
   */
  #startUpdate(
    child: MarkCell<T>,
    key: Key,
    node: Node,
    target: Record<string, unknown>,
    ctx: MarkContext,
    def: MarkDefinition<T>,
    datum: T,
    index: number,
    fresh: boolean,
    plotMoved: boolean,
  ): {values: Record<string, unknown>; ctx: MarkContext} {
    // 新节点没有「上一次」：记住这次的值，下一次变化才有起点可插
    if (fresh) {
      child.values.set(key, target);
      return {values: target, ctx};
    }
    const prev = child.values.get(key);
    child.values.set(key, target);
    // 上一轮还没走完：从「现在画出来的」重新出发（`prev` 每帧都被写回，就是当前值）
    this.#updateTweens.delete(node);

    const step = this.#transition?.update;
    const duration = step?.duration ?? 0;
    if (duration <= 0) return {values: target, ctx};
    // 标度或格 rect 变了但值没变，几何照样会跳：`follow` 用同一段时长把映射插过去。
    // 标度那段在 `render()` 里按 cell 算过一次（guide 读的是同一份），格 rect 那段在图级，共用一个进度
    const layout = this.#layoutOf(child, plotMoved);

    const fields: string[] = [];
    for (const name of Object.keys(target)) {
      const a = prev?.[name];
      const b = target[name];
      // 只插值两边都是有限数值、且确实变了的通道：月份这类字符串没有中间态
      if (typeof a === 'number' && Number.isFinite(a) && typeof b === 'number' && Number.isFinite(b) && a !== b) fields.push(name);
    }
    if (fields.length === 0 && !layout) return {values: target, ctx};

    const from = {...target};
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
    return {values: from, ctx: layout ? this.#lerpContext(ctx, layout, 0) : ctx};
  }

  /** 丢掉某些 key 上还挂着的值与过渡：出场后回来从目标值开始，不从上次的值补间 */
  #dropUpdatesOf(child: MarkCell<T>, stale: (key: Key) => boolean) {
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
  #dropSeriesUpdatesOf(child: MarkCell<T>, stale: (key: Key) => boolean = () => true) {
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
  #startSeriesUpdate(child: MarkCell<T>, key: Key, node: Node, rows: readonly MarkRow<T>[], ctx: MarkContext, def: SeriesMarkDefinition<T>, fresh: boolean, plotMoved: boolean): {rows: readonly MarkRow<T>[]; ctx: MarkContext} {
    const to = new Map<Key, Record<string, unknown>>();
    for (const row of rows) to.set(row.key, row.values);
    const prev = child.seriesValues.get(key);
    // 每帧往这份里写「现在画到哪」，`to` 保持不动：它是目标，不能被插值改写
    const current = new Map(to);
    child.seriesValues.set(key, current);
    // 上一轮还没走完：从「现在画出来的」重新出发
    this.#seriesTweens.delete(node);

    const step = this.#transition?.update;
    const duration = step?.duration ?? 0;
    // 新节点没有「上一次」：记住这次的值，出现这件事交给 enter 淡入
    if (fresh || duration <= 0) return {rows, ctx};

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
    if (from.size === 0 && !layout) return {rows, ctx};

    const frame = rows.map(row => ({key: row.key, datum: row.datum, index: row.index}));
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

  /**
   * 按进度把每一行的值算出来。
   *
   * 没在 `from` 里的行（新来的）直接用目标值：它没有过去，插不了。
   */
  #blendSeriesRows(
    rows: readonly {readonly key: Key; readonly datum: T; readonly index: number}[],
    from: ReadonlyMap<Key, Record<string, unknown>>,
    to: ReadonlyMap<Key, Record<string, unknown>>,
    fields: readonly string[],
    eased: number,
  ): MarkRow<T>[] {
    const out: MarkRow<T>[] = [];
    for (const row of rows) {
      const target = to.get(row.key) as Record<string, unknown>;
      const before = from.get(row.key);
      if (!before) {
        out.push({key: row.key, datum: row.datum, index: row.index, values: target});
        continue;
      }
      const values: Record<string, unknown> = {...target};
      for (const name of fields) {
        const a = before[name];
        if (typeof a !== 'number') continue;
        const b = target[name] as number;
        values[name] = a + (b - a) * eased;
      }
      out.push({key: row.key, datum: row.datum, index: row.index, values});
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

  /**
   * 请引擎画一帧。未挂载的 App 没有帧循环，交给调用方 `advance`。
   *
   * 不只是有过渡时才请：几何改完画布得跟着变。否则调用方只写了
   * `chart.setData(x).render()` 时，画面上还留着上一帧的像素。
   */
  #kick() {
    if (this.#app?.mounted) this.#app.requestRender();
  }

  #stagger(): number {
    return this.#transition?.stagger ?? 0;
  }

  #opacityOf(node: Node): number {
    const value = node.attrs.get('opacity');
    return typeof value === 'number' && Number.isFinite(value) ? value : 1;
  }

  #snapshotOpacity(node: Node): {had: boolean; value: unknown} {
    return {had: 'opacity' in node.attrs.values, value: node.attrs.values.opacity};
  }

  /** 过渡开始前的 opacity 原样还回去：内置 mark 都没有这个属性 */
  #restoreOpacity(node: Node, restore: {had: boolean; value: unknown}) {
    if (restore.had) {
      node.attrs.set('opacity', restore.value);
      return;
    }
    if (!('opacity' in node.attrs.values)) return;
    delete node.attrs.values.opacity;
    node.attrs.needUpdate = true;
  }

  #writeOpacity(node: Node, value: number) {
    node.attrs.set('opacity', value);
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

  /** 清掉某个子层逐行 mark 的节点（含池），下次全部走 enter */
  #clearRowsOf(child: MarkCell<T>) {
    // 正在淡出的节点可能已经不在节点表里了，先按过渡表清一遍
    this.#dropFadesOf(child, 'rows');
    this.#dropUpdatesOf(child, () => true);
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
    this.#dropFadesOf(child, 'series');
    this.#dropSeriesUpdatesOf(child);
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
    for (let n = 2; this.#specs.some(decl => decl.id === id); n += 1) id = `${base}#${n}`;
    const decl: MarkSpecEntry<T> = {id, type: spec.type, spec, merged: null};
    this.#specs.push(decl);
    return decl;
  }

  /** 建一份运行态：每声明 × 每面板一份 */
  #createCell(decl: MarkSpecEntry<T>, panel: FacetPanel): MarkCell<T> {
    return {
      childId: decl.id,
      panel: panel.id === '' ? null : panel.id,
      id: panel.id === '' ? decl.id : `${decl.id}@${panel.id}`,
      decl,
      kind: null,
      rows: {join: new Join<Key>({maxParked: this.#maxParked}), nodes: new Map<Key, Node>()},
      series: {join: new Join<Key>({maxParked: this.#maxParked}), nodes: new Map<Key, Node>()},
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

  dispose() {
    this.#offFrame?.();
    this.#offFrame = null;
    for (const off of this.#eventCleanup) off();
    this.#eventCleanup = [];
    this.#app?.interaction.release('pointer-exclusive', 'chart');
    // 提示与刷选框是本插件建的节点：拔的时候一并摘掉，不留给层
    const overlay = this.#overlayLayer;
    for (const node of this.tooltipNodes) {
      if (overlay && node.parent === overlay) overlay.remove(node);
      node.dispose();
    }
    this.#tip = null;
    if (this.#brushRect) {
      if (overlay && this.#brushRect.parent === overlay) overlay.remove(this.#brushRect);
      this.#brushRect.dispose();
      this.#brushRect = null;
    }
    this.#hover = null;
    this.#pointer = null;
    this.#brush = null;
    this.#brushSelection = null;
    this.#overlayLayer = null;
    for (const cell of this.#cells) this.#unmount(cell);
    this.#cells = [];
    this.#cellIndex.clear();
    this.#specs = [];
    this.#panels = [];
    this.#panelCache = null;
    this.#panelResolved.clear();
    this.#lastPlots = null;
    this.#fades.clear();
    this.#updateTweens.clear();
    this.#seriesTweens.clear();
    this.#guideFades.clear();
    this.#graphLayout = null;
    this.#lastGraphScales = null;
    this.#now = -1;
    this.#rows.clear();
    this.#order.length = 0;
    this.#indexOf.clear();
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
    for (const [name, field] of Object.entries(this.#encoding)) merged[name] = {field};
    for (const [name, spec] of Object.entries(this.#channels)) {
      merged[name] = {...merged[name], ...spec};
    }
    for (const [name, scale] of Object.entries(this.#scalesIn)) {
      merged[name] = {...(merged[name] ?? {field: name}), scale};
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

    const merged: Record<string, ChannelSpec<T>> = {...this.#merged};
    for (const [name, field] of Object.entries(spec.encoding ?? {})) merged[name] = {...(merged[name] ?? {}), field};
    for (const [name, channel] of Object.entries(spec.channels ?? {})) merged[name] = {...(merged[name] ?? {field: name}), ...channel};
    for (const [name, scale] of Object.entries(spec.scales ?? {})) merged[name] = {...(merged[name] ?? {field: name}), scale};
    decl.merged = {version: this.#configVersion, channels: merged};
    return merged;
  }

  /** 子层的 encoding 表：mark 读 `ctx.encoding` 时看到的是自己那一份 */
  #encodingOf(decl: MarkSpecEntry<T>): Readonly<Record<string, string>> {
    const spec = decl.spec;
    return spec.encoding ? {...this.#encoding, ...spec.encoding} : this.#encoding;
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
    const next = this.#resolveWith(this.#merged, '', this.#data, this.#coord?.plot ?? DRAWABLE);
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

    const scales: Record<string, Scale> = {...base.scales};
    const domains: Record<string, ChannelDomain> = {...base.domains};
    const baselines: Record<string, number> = {...base.baselines};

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
        const domain = this.#domainOf(cell.id, name, channel, this.#dataOf(cell.panel));
        if (!domain) continue;
        domains[name] = domain;
        // 位置标度的 range 常写成 `[0, plot.width]`：这一格多宽就交给它多宽
        scales[name] = def(domain, plot);
      } else {
        scales[name] = def;
      }
    }

    const next = {dataVersion: this.#dataVersion, configVersion: this.#configVersion, scales, domains, baselines};
    cell.resolved = next;
    return next;
  }

  /** 一组通道 → 标度。`scope` 只用来把域缓存分开：两个子层 / 两个面板可以给同名通道绑不同字段 */
  #resolveWith(merged: Record<string, ChannelSpec<T>>, scope: string, data: readonly T[] = this.#data, plot: PlotRect = this.#coord?.plot ?? DRAWABLE) {
    const scales: Record<string, Scale> = {};
    const domains: Record<string, ChannelDomain> = {};
    const baselines: Record<string, number> = {};
    for (const [name, spec] of Object.entries(merged)) {
      if (spec.baseline !== undefined) baselines[name] = spec.baseline;
      const def = spec.scale;
      if (!def) continue;
      if (typeof def === 'function') {
        const domain = this.#domainOf(scope, name, spec, data);
        if (!domain) continue;
        domains[name] = domain;
        scales[name] = def(domain, plot);
      } else {
        scales[name] = def;
      }
    }

    return {dataVersion: this.#dataVersion, configVersion: this.#configVersion, scales, domains, baselines};
  }

  /** 按通道缓存域：域只跟数据与字段有关，与标度怎么建无关 */
  #domainOf(scope: string, name: string, spec: ChannelSpec<T>, data: readonly T[] = this.#data): ChannelDomain | undefined {
    const key = `${scope}\u0000${name}`;
    const cached = this.#domains.get(key);
    if (cached && cached.dataVersion === this.#dataVersion && cached.field === spec.field) return cached.domain;
    const domain = channelDomain(spec, data);
    if (!domain) {
      this.#domains.delete(key);
      return undefined;
    }
    this.#domains.set(key, {dataVersion: this.#dataVersion, field: spec.field, domain});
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
