import type { BrushOptions, TooltipOptions } from './interaction';
import type { GuideSpec } from './guide';
import type { AnyMarkDefinition, ChannelSpec, Coord, Key, PlotRect, Scale, ScaleFactory } from './types';

/**
 * 图表的公开选项面。
 *
 * 这里只有类型，没有一行运行代码：`plugin.ts` 负责「怎么画」，这里负责「能配什么」。
 * 拆出来的直接理由是子系统要读它们——guide 渲染要 `transition` 的时长，过渡引擎要
 * `stagger` / `reflow`，而子系统不该反过来 import 插件本体（那会绕成环）。
 *
 * 对外仍是同一份东西：`main.ts` 与 `plugin.ts` 都照旧导出这些名字。
 */

/** 可访问名称与摘要由宿主提供。键盘浏览只为当前图表创建一个焦点入口。 */
export interface ChartAccessibilityOptions {
  readonly label: string;
  readonly description?: string;
  readonly keyboard?: boolean;
}

export interface ChartWindowOptions {
  /** 两侧各多留几行；会画到 plot 之外，等裁剪就位才有意义，默认 0 */
  readonly overscan?: number;
  /** 连续窗口两侧额外保留的行数。折线和面积按面板内的每个系列分别补齐，默认 0。 */
  readonly pad?: number;
}

/**
 * 组合图中的一个 mark 子层。
 *
 * 所有子层共享图级坐标系、窗口和图层。每个子层选择自己的 mark 和通道。
 * 子层写的 `encoding` / `channels` / `scales` 覆盖图级同名项，这是做双轴的唯一入口：
 * 柱看左轴、线看右轴，就是让两个子层各自声明 `y` 的标度。
 */
export interface MarkSpec<T = Record<string, unknown>> {
  /** 子层标识，缺省用类型名；重名会自动加序号。节点名与公开 API 都用它定位 */
  readonly id?: string;
  /** 内置或已注册的 mark 类型。 */
  readonly type: string;
  /** 仅对这个子层生效，类型必须与 type 一致。省略时查找公共注册表。 */
  readonly definition?: AnyMarkDefinition<T>;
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
  readonly gap?: { readonly x: number; readonly y: number };
  /** 每格顶部留给标题的高度，默认 0（写 0 就不画标题） */
  readonly titleHeight?: number;
  /** 标题文本，缺省用面板值本身 */
  readonly title?: (value: unknown, index: number) => string;
  /** 分面标题颜色与字体。 */
  readonly titleStyle?: { readonly fill?: string; readonly fontFamily?: string };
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

export interface ChartPluginOptions<T = Record<string, unknown>> {
  /** 同一 App 内唯一的图表标识。非空，不含空白或冒号。省略时保留默认的 chart 插件与图层名。 */
  id?: string;
  /** 只填充当前图表的 plot 矩形，绘制在网格下方。 */
  background?: string;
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
  performance?: { maxParked?: number };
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
  /** 可选的图表摘要和按数据行浏览。省略时不创建额外 DOM。 */
  accessibility?: ChartAccessibilityOptions;
  /** 刷选。不传就没有刷选，也不占用 `pointer-exclusive` 通道 */
  brush?: BrushOptions;
  /**
   * 配置问题要不要在控制台说一句，默认 `true`。
   *
   * 只报「画出来一定是白纸」的三类：没 `coord`、没有 x/y 通道、通道没 `scale`。
   * 这些都是静默失败——不提示的话只能靠数 `chart.nodes.size` 才发现。每条只报一次；
   * 批量生成图表（仪表盘、截图流水线）想安静就写 `false`。
   */
  warnings?: boolean;
}
