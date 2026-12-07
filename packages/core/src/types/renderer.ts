import type {AO} from './base';
import type {GradientOptions} from './gradient';

/** 裁剪路径 */
export interface ClipPath {
  id: string;
  path: string;
}

/**
 * 路径的来源：能给出一份缓存好的 `Path2D`。
 *
 * 路径以字符串为通用表示（SVG 直接写进 `d`），但 Canvas 要的是 `Path2D`——只传字符串的话，
 * 后端每帧都得把同一条路径重新解析一遍。来源对象让持有路径的一方（引擎里的 Shape）
 * 自己缓存、自己失效，后端只管取。
 */
export interface PathSource {
  path2d(): Path2D;
}

/**
 * 图形渲染器接口，Canvas2D 和 SVG 各自实现。
 * 统一的渲染 API：save/restore、变换、属性设置、形状绘制、渐变/裁剪。
 */
export interface IGraphicsRenderer {
  /** 渲染器根 DOM 元素 */
  get el(): HTMLCanvasElement | SVGSVGElement;
  getSize(): {width: number; height: number};
  resize(size: {width: number; height: number}): void;
  dispose(): void;
  clear(): void;
  save(createChild?: boolean): void;
  restore(): void;
  translate(tx: number, ty: number): void;
  rotate(radian: number): void;
  scale(sx: number, sy: number): void;
  /** 设置 2x3 仿射变换矩阵 [a, b, c, d, e, f] */
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  /** 批量设置视觉属性（fill/stroke/opacity/font 等） */
  setAttributes(attributes: AO): void;
  rect(x: number, y: number, width: number, height: number): void;
  line(x1: number, y1: number, x2: number, y2: number): void;
  circle(x: number, y: number, radius: number): void;
  text(text: string, x: number, y: number): void;
  /**
   * 绘制路径。
   * @param path - SVG 路径字符串
   * @param source - 可选的 `Path2D` 来源；给了就用它的缓存，不再解析 `path`（SVG 后端忽略）
   */
  path(path: string, source?: PathSource): void;
  /**
   * 一帧画完（可选）。保留模式的后端在这里回收上一帧多出来的元素；
   * 立即模式的后端不需要实现。
   */
  flush?(): void;
  image(source: CanvasImageSource | string, x: number, y: number, width: number, height: number): void;
  clipPath(clipPath: ClipPath): void;
  gradient(options: GradientOptions): void;
}
