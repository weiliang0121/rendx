import type { Node } from '@weiliang0121/rendx-engine';

/**
 * 数据行的身份。
 *
 * join 的三态（enter / update / exit）都以它为键：既不是对象引用（内容相同的新对象应当判为同一行），
 * 也不是节点名字（名字是展示用的，改标题不该换节点）。
 */
export type Key = string | number;

/** 屏幕矩形，单位是 renderer 本地像素——不含 scene 矩阵。 */
export interface PlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 标度在像素上的行为类别。
 *
 * `band` 与 `point` 只差带宽（point 的带宽恒为 0），`continuous` 覆盖 linear / log / pow，
 * `time` 的域是毫秒，`identity` 的值本身就是像素。`scaleResolution` 靠它决定按哪种口径判定
 * 可表达性；自建的标度可以不填，会按结构推断（有 `step` → 类别，有 `ticks` → 连续，否则恒等）。
 */
export type ScaleKind = 'band' | 'point' | 'continuous' | 'time' | 'identity';

/**
 * 数据域 → 值域。
 *
 * 图表里唯一的“放缩”入口：缩放只换 `domain`，`map` / `invert` 本身不变，
 * 场景矩阵始终是单位阵。`band` / `point` 这类类别标度的 domain 是有序 key 列表，
 * 与 `linear` / `time` 的区间 domain 是两种语义，不要用一个标量 zoom level 同时驱动它们。
 */
export interface Scale {
  /** 行为类别，只影响像素可表达性的判定，不参与映射 */
  readonly kind?: ScaleKind;
  readonly domain: readonly unknown[];
  readonly range: readonly [number, number];
  map(value: unknown): number;
  invert(pixel: number): unknown;
  /** 仅类别标度有：一个类别可用的宽度 */
  bandwidth?(): number;
  /** 仅类别标度有：相邻类别之间的间距 */
  step?(): number;
  /** 连续与时间标度有：按目标数量给出刻度值 */
  ticks?(count?: number): unknown[];
  /** 取整到“好”的端点，返回**新**标度（不就地修改） */
  nice?(count?: number): Scale;
}

/**
 * 类别 → 任意值（颜色、形状名、符号）。
 *
 * 位置通道用 `Scale`，非位置通道用这个：返回值不是数字，像素那套语义在这里不成立。
 */
export interface OrdinalScale<R = unknown> {
  readonly domain: readonly Key[];
  readonly range: readonly R[];
  /** 未知 key 返回 `undefined`，不隐式扩域 */
  apply(value: unknown): R | undefined;
  invert(value: R): Key | undefined;
}

/** 连续 → 任意值：先把值归一化成 t ∈ [0,1]，再交给调用方的插值函数。 */
export interface SequentialScale<R = unknown> {
  readonly domain: readonly [number, number];
  normalize(value: unknown): number;
  apply(value: unknown): R | undefined;
}

/**
 * 字段 → 取值。
 *
 * channel 只描述“这一维取哪个字段”，不持有标度也不建节点——标度由 chart 统一持有，
 * 因为同一张图里多个 mark 必须共用一份 domain（否则会出现两条轴两个量程）。
 */
export interface Channel<T = Record<string, unknown>> {
  readonly field: string | ((datum: T, index: number) => unknown);
  readonly scale?: Scale;
}

/**
 * 一个通道对数据域的贡献。
 *
 * 两遍求值的第一遍：先按通道扫一遍数据得到它，再拿它造标度。之所以不能边算边建节点，
 * 是因为同一张图里多个 mark 必须共用一份 domain——否则两条轴会出现两个量程。
 *
 * 连续域只留 `min` / `max` / 有效值个数；类别域留下**首次出现顺序**的 key 列表，
 * 顺序就是绘制顺序，所以不能换成 Set。
 */
export type ChannelDomain = { readonly type: 'continuous'; readonly min: number; readonly max: number; readonly count: number } | { readonly type: 'ordinal'; readonly keys: readonly Key[] };

/**
 * 标度工厂：拿到聚合后的 domain 再造标度。传实例就是固定域，传工厂就是域随数据走。
 *
 * 第二个参数是**这一块 plot 的尺寸**：位置标度的 `range` 通常要写成 `[0, plot.width]`，
 * 而 facet 下每格不一样宽。老写法只收 `domain` 也照样能用——少写一个参数是允许的，
 * 只是那样把 range 写死了，换格宽时柱子会溢出到格间距里。
 */
export type ScaleFactory = (domain: ChannelDomain, plot: PlotRect) => Scale;

/**
 * 通道配置。
 *
 * `scale` 的两种形态决定了域的归属：传**实例**表示域由调用方定死（例如窗口化后的 x），
 * 传**工厂**表示域从数据聚合（例如 y 的上下界）。这两种不能靠猜，所以用类型区分。
 */
export interface ChannelSpec<T = Record<string, unknown>> {
  readonly field: string | ((datum: T, index: number) => unknown);
  /** 域类型；不给时先看已有标度，再看数据里是否全是有限数字 */
  readonly type?: 'continuous' | 'ordinal';
  /** 为标度工厂显式指定域。省略时聚合数据，传入时即使数据为空也会按当前绘图区创建标度。 */
  readonly domain?: ChannelDomain;
  readonly scale?: Scale | ScaleFactory;
  /**
   * 连续通道的基线。
   *
   * 两件事都靠它：域必须包含它（柱状图从 0 起，否则 0 落在域外），以及柱底/面积底画在哪。
   * 写死 0 是错的——堆叠图中段柱子的底是前一段的顶，不是零。
   */
  readonly baseline?: number;
}

/** 值域 → 屏幕：把 scale 的输出平移到 plot 矩形里。 */
export interface Coord {
  readonly plot: PlotRect;
  /**
   * 语义类别，缺省按 `'cartesian'` 处理。
   *
   * `map` / `invert` 的入参单位由坐标系自己定：直角坐标系是 plot 内的像素 (x, y)，
   * 极坐标是 (角度, 半径)。两者都是「两个数进、两个数出」，光看签名分不出来，
   * 所以由坐标系自己说明——命中要判断非驱动轴的那个数是不是像素（饼图的环孔与
   * 圆形以外的四角在图上没有墨，落在那里不该命中任何扇形），猜不得。
   */
  readonly kind?: 'cartesian' | 'polar';
  map(x: number, y: number): [number, number];
  invert(px: number, py: number): [number, number];
}

/**
 * 交给 mark 的一行数据。
 *
 * `values` 是各通道解析出来的**原始值**（还没过标度）：mark 不再自己去读字段，
 * 这样“这一维取哪个字段”只有一个地方决定，换字段名不需要改 mark。
 */
export interface MarkRow<T = Record<string, unknown>> {
  readonly key: Key;
  readonly datum: T;
  readonly index: number;
  readonly values: Readonly<Record<string, unknown>>;
}

/** mark 拿到的上下文：坐标系、标度、编码。mark 不自己去取数据，也不自己缩放。 */
export interface MarkContext {
  readonly coord: Coord;
  readonly scales: Readonly<Record<string, Scale>>;
  readonly encoding: Readonly<Record<string, string>>;
  /** 通道 → 基线值（来自 `ChannelSpec.baseline`）；mark 用它算柱底、面积底 */
  readonly baselines: Readonly<Record<string, number>>;
}

/**
 * mark 的交互能力。
 *
 * 只需要声明一件事：画出来的东西是否与包围盒相符。矩形、圆点相符（包围盒就是图形本身）；
 * 折线与面积不符——一条细线有一个铺满 plot 的包围盒，若参与命中，鼠标落在空白处也会选中它。
 */
export interface MarkTraits {
  /** 是否参与指针命中，默认 `true` */
  readonly pickable?: boolean;
}

/**
 * 逐行 mark：一行数据一个节点。
 *
 * 只有三个动作：建节点、写属性、销毁。数据从哪来、什么时候该重算，由 chart 决定；
 * `update` 每次都会带完整上下文，因此 mark 不持有状态，也不需要知道自己是 enter 还是 update。
 */
export interface MarkDefinition<T = Record<string, unknown>> {
  readonly type: string;
  /** 缺省即逐行 mark；`series: true` 的走系列语义 */
  readonly series?: false;
  readonly traits?: MarkTraits;
  create(): Node;
  update(node: Node, row: MarkRow<T>, ctx: MarkContext): void;
  destroy?(node: Node): void;
}

/**
 * 系列 mark：一个系列一个节点，一次拿到整组行。
 *
 * 折线和面积不可能逐行建节点——一条线的身份是“这条线”，不是“线上的点”。
 * 所以它们拿到的是一整组已按 x 排好序的行，由它自己拼成路径；空数组表示这组没有可画的点。
 */
export interface SeriesMarkDefinition<T = Record<string, unknown>> {
  readonly type: string;
  readonly series: true;
  readonly traits?: MarkTraits;
  create(): Node;
  update(node: Node, rows: readonly MarkRow<T>[], ctx: MarkContext): void;
  destroy?(node: Node): void;
}

export type AnyMarkDefinition<T = Record<string, unknown>> = MarkDefinition<T> | SeriesMarkDefinition<T>;
