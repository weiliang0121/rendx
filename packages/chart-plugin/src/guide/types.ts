import type { NumberFormatOptions } from '../format';
import type { Coord, PlotRect, Scale } from '../types';
import type { TimeTickFormat } from './time';

/**
 * guide 节点落在哪一层。
 *
 * 三层的分法不是随手定的：网格必须在 marks **之下**（否则横线压在柱子上），
 * 文字必须能画在 plot 之外（刻度标签、轴标题、图例都在 plot 外面），
 * 所以它们不可能和 marks 共用一层被同一个裁剪框裁掉。
 */
export type GuideLayerName = 'grid' | 'labels' | 'guides';

export interface GuideRectGeometry {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GuideLineGeometry {
  readonly kind: 'line';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface GuideTextGeometry {
  readonly kind: 'text';
  readonly text: string;
  /** 锚点位置（屏幕坐标）。`rotate` 不为 0 时以它为中心旋转 */
  readonly x: number;
  readonly y: number;
  /** 旋转角，单位是度；正数顺时针 */
  readonly rotate?: number;
}

export interface GuidePathGeometry {
  readonly kind: 'path';
  /** SVG path 的 `d`；两个后端都按路径画 */
  readonly path: string;
}

export type GuideGeometry = GuideRectGeometry | GuideLineGeometry | GuideTextGeometry | GuidePathGeometry;

/**
 * guide 的产出：一个节点该怎么画。
 *
 * guide 只描述节点，不持有节点、也不碰场景——建节点、复用、销毁由 chart 插件统一做。
 * 这样 guide 全部是纯函数：同一份标度、同一个 plot、同一组选项，产出的坐标永远相同，
 * 可以在 CI 里逐值断言，不需要跑浏览器、也不依赖字体。
 */
export interface GuideNodeSpec {
  /** 图内唯一；重复 render 时靠它复用节点，不靠数组下标 */
  readonly id: string;
  readonly layer: GuideLayerName;
  readonly attrs: Record<string, unknown>;
  readonly geometry: GuideGeometry;
}

/** guide 求值拿到的上下文：标度、坐标系、plot 矩形 */
export interface GuideContext {
  readonly coord: Coord;
  readonly plot: PlotRect;
  /** 未指定 child 时使用的标度。插件传入当前面板第一个子层的有效标度，空分面回退到图级标度。 */
  readonly scales: Readonly<Record<string, Scale>>;
  /**
   * 按子层 id 取那个子层的标度（双轴图的另一半）。
   *
   * 返回 `undefined` 表示图里没有这个子层——那条 guide 应当**什么都不产出**，
   * 而不是退回图级标度：画在右边却显示左边量纲，比不画更容易被当成对的。
   */
  readonly scalesFor?: (child: string) => Readonly<Record<string, Scale>> | undefined;
  /** 设备像素比，只参与「标签上限」的推算，不影响任何坐标 */
  readonly dpr?: number;
}

/**
 * 刻度。
 *
 * `position` 是 **plot 内**的偏移（x 轴是横向、y 轴是纵向），不是屏幕坐标：
 * 加 plot 原点、换算成屏幕这件事归 coord 管，guide 不重复一遍。
 */
export interface GuideTick {
  /**
   * 这条刻度在抽样之后、过滤越界位置之前的下标。
   *
   * 节点 id 用它，不用过滤后数组的下标：否则一条刻度越出轴长被丢掉时，
   * 后面所有 id 会整体前移，按 id 复用节点就会张冠李戴。
   */
  readonly index: number;
  readonly value: unknown;
  readonly position: number;
  readonly label: string;
}

/** 可序列化的数值刻度格式。 */
export interface NumberTickFormat extends Readonly<NumberFormatOptions> {
  readonly type: 'number';
  /** 按可见刻度最大绝对值统一缩写单位。提示框按单值选择。不能与 si: true 同用。 */
  readonly compact?: 'zh' | 'si';
}

/** 声明式格式由数值选项或 UTC 时间模板指定。 */
export type TickFormat = NumberTickFormat | TimeTickFormat;

/**
 * 连续轴默认按轴长推算刻度数，类别轴使用类别域。两者都受 maxLabels 限制。
 * 自动布局在未指定刻度数量、间隔、取值或密度时，根据标签宽度和旋转角度调整上限。
 */
export interface TickOptions {
  /** 目标刻度数（连续 / 时间标度）；类别标度不看它 */
  readonly count?: number;
  /** 显式步长：数值轴是数值、时间轴是毫秒；给了就不问标度要 ticks */
  readonly interval?: number;
  /** 标签上限；缺省取 min(像素槽位, ⌊轴长 / minGap⌋) */
  readonly maxLabels?: number;
  /** 相邻标签的最小间距（CSS px），只用于推 `maxLabels`，默认 24 */
  readonly minGap?: number;
  /** 数值标度可选小数、单位等，时间标度可选 UTC 格式。回调接收原始刻度值与下标。 */
  readonly format?: TickFormat | ((value: unknown, index: number) => string);
  /** 直接给定刻度值，绕过标度自己生成的列表 */
  readonly values?: readonly unknown[];
}
