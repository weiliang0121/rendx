import { BoundingBox } from '@weiliang0121/rendx-bounding';

import { Shape } from '../core';
import { layoutText, lineBox } from './text-layout';

import type { AO, Point } from '@weiliang0121/rendx-core';

/**
 * 文本测量函数签名。
 * 接收文本内容和节点样式属性（含 fontSize、fontFamily 等），返回本地空间 BoundingBox。
 * 返回 null 表示无法测量。
 */
export type TextMeasureFn = (text: string, attrs: AO) => BoundingBox | null;

/** 传入选项即按换行符分行。所有尺寸均为本地坐标系中的长度。 */
export interface TextLayoutOptions {
  /** 可用行宽。省略时只处理显式换行。 */
  maxWidth?: number;
  /** 相邻两行的基线间距，默认字号的 1.2 倍。 */
  lineHeight?: number;
}

export interface TextLine {
  readonly text: string;
  /** 当前行在本地坐标系中的基线位置。 */
  readonly y: number;
  /** 空行或未能测量的行为 null。 */
  readonly box: BoundingBox | null;
}

export interface TextLayout {
  readonly lines: readonly TextLine[];
  readonly boundingBox: BoundingBox;
  /** 两个后端共用的文字属性，含缺省字体与基线。 */
  readonly attrs: Readonly<AO>;
}

/** 文本形状，支持自定义测量函数计算包围盒 */
export class TextShape extends Shape {
  command = 'text' as const;

  x: number = 0;
  y: number = 0;
  text: string = '';

  /**
   * 全局默认文本测量函数。
   * 使用者通过 `TextShape.defaultMeasure = fn` 注入，
   * 所有 TextShape 实例默认使用此函数（除非实例级覆盖）。
   *
   * @example
   * ```ts
   * import {getTextBoundingBox} from '@weiliang0121/rendx-dom';
   * TextShape.defaultMeasure = (text, attrs) =>
   *   getTextBoundingBox({fontSize: attrs.fontSize, fontFamily: attrs.fontFamily}, text);
   * ```
   */
  static defaultMeasure: TextMeasureFn | null = null;

  #measure: TextMeasureFn | null = null;
  #options?: TextLayoutOptions;
  #layout?: TextLayout;

  /** 实例级文本测量函数，优先于 `defaultMeasure` */
  get measure() {
    return this.#measure;
  }

  set measure(value: TextMeasureFn | null) {
    this.#measure = value;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  get layoutOptions(): Readonly<TextLayoutOptions> | undefined {
    return this.#options;
  }

  /** 最近一次 build 的多行排版结果。单行模式下为 undefined。 */
  get layout() {
    return this.#layout;
  }

  /** options({}) 启用显式换行，options() 恢复单行。 */
  options(options?: TextLayoutOptions) {
    for (const key of ['lineHeight', 'maxWidth'] as const) {
      const value = options?.[key];
      if (value !== undefined && (!Number.isFinite(value) || value <= 0)) throw new RangeError(`TextShape.${key} 必须是有限正数`);
    }
    this.#options = options && { ...options };
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  /** 当前绑定的属性（Node.update → shape.setAttrs 注入，供测量函数读取字体信息） */
  #attrs: AO = {};

  override setAttrs(attrs: AO, changed = true) {
    this.#attrs = attrs;
    if (changed) this.needUpdate = true;
  }

  from(text: string, x: number, y: number) {
    this.x = x;
    this.y = y;
    this.text = text;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  box(): BoundingBox {
    const measure = this.measure ?? TextShape.defaultMeasure;
    if (this.#options) {
      this.#layout = layoutText(this.text, this.x, this.y, this.#attrs, this.#options, measure);
      this.boundingBox = this.#layout.boundingBox;
    } else {
      this.#layout = undefined;
      const metrics = this.text && measure ? measure(this.text, this.#attrs) : null;
      this.boundingBox = metrics ? lineBox(metrics, this.x, this.y, this.#attrs) : new BoundingBox();
    }
    return this.boundingBox;
  }

  hit([x, y]: Point) {
    if (!this.#layout) return !this.boundingBox.empty && this.boundingBox.containsPoint(x, y);
    return this.#layout.lines.some((line) => line.box?.containsPoint(x, y));
  }
}
