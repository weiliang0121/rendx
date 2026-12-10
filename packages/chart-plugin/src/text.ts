export interface TextSize {
  readonly width: number;
  readonly height: number;
}

export interface DeclaredTextSize {
  /** 一段文本最多能放几个字符——由调用方按数据声明，而不是由渲染器事后测量 */
  maxChars: number;
  fontSize: number;
  /** 单字符宽度 / 字号，默认 0.62（数字与大写字母的最坏情况均值） */
  ratio?: number;
  /** 行高倍数，默认 1.2 */
  lineHeight?: number;
}

const DEFAULT_RATIO = 0.62;
const DEFAULT_LINE_HEIGHT = 1.2;

/**
 * 由声明推出文本盒。
 *
 * 这是**声明**不是测量：宽度取“最坏情况下这段文本能有多宽”，因此同一个盒子在任何字体、
 * 任何环境里都相同，布局可以在 CI 里精确断言。
 *
 * 代价要认：最大盒比实际文字宽，相邻标签的命中区会互相压，所以可点的条目应当把命中
 * 挂在背景 `rect` 上，文本只负责显示。
 */
export function declareTextSize({ maxChars, fontSize, ratio = DEFAULT_RATIO, lineHeight = DEFAULT_LINE_HEIGHT }: DeclaredTextSize): TextSize {
  const chars = Math.max(0, maxChars);
  return {
    width: chars * fontSize * ratio,
    height: fontSize * lineHeight,
  };
}

/** 只要宽度时的快捷方式，等价于 `declareTextSize(...).width`。 */
export function declareTextWidth(maxChars: number, fontSize: number, ratio = DEFAULT_RATIO): number {
  return declareTextSize({ maxChars, fontSize, ratio }).width;
}

/**
 * 不知道最长字符串时的兜底：按字符类型给权重估一个宽度。
 *
 * 东亚全角字符 ≈ 1 em，其余 ≈ 0.55 em。这个函数存在的意义是“别在渲染时去测量”，
 * 结果仍然只依赖入参，与字体无关；精度不够就回到 `declareTextSize` 显式声明。
 */
export function estimateTextWidth(text: string, fontSize: number, ratio = DEFAULT_RATIO): number {
  let em = 0;
  for (const char of text) {
    em += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(char) ? 1 : ratio;
  }
  return em * fontSize;
}
