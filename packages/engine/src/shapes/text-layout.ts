import { BoundingBox } from '@weiliang0121/rendx-bounding';

import type { AO } from '@weiliang0121/rendx-core';
import type { TextLayout, TextLayoutOptions, TextLine, TextMeasureFn } from './text';

type Metrics = BoundingBox | TextMetrics;
type Measure = (text: string) => Metrics | null;

let context: OffscreenCanvasRenderingContext2D | null;
let segmenter: Intl.Segmenter | undefined;

// 只有显式开启多行排版才需要默认测量。没有 OffscreenCanvas 时仍可按换行符绘制。
function canvasMeasure(attrs: AO): Measure {
  if (typeof OffscreenCanvas !== 'undefined') context ??= new OffscreenCanvas(1, 1).getContext('2d');
  const ctx = context;
  if (!ctx?.measureText) return () => null;
  const { fontStyle, fontWeight, fontSize, fontFamily, dominantBaseline } = attrs;
  ctx.font = [fontStyle, fontWeight, `${fontSize}px`, fontFamily].filter(Boolean).join(' ');
  ctx.textAlign = 'left';
  ctx.textBaseline = dominantBaseline === 'central' ? 'middle' : dominantBaseline;
  return (value) => ctx.measureText(value);
}

/** 宽度决定断行与锚点。浏览器还会提供相对基线的字形范围，包括下伸部和斜体外伸。 */
export function lineBox(metrics: Metrics, x: number, y: number, attrs: AO): BoundingBox {
  const { textAnchor, dominantBaseline } = attrs;
  const left = x - (textAnchor === 'middle' ? metrics.width / 2 : textAnchor === 'end' ? metrics.width : 0);
  if ('actualBoundingBoxLeft' in metrics) {
    const { actualBoundingBoxLeft: l, actualBoundingBoxRight: r, actualBoundingBoxAscent: a, actualBoundingBoxDescent: d } = metrics;
    return BoundingBox.fromRect(left - l, y - a, l + r, a + d);
  }
  // 注入的旧测量契约只提供宽高，以整行的上沿、中线或下沿近似相应基线。
  const middle = dominantBaseline === 'middle' || dominantBaseline === 'central';
  const top = dominantBaseline === 'hanging' || dominantBaseline === 'mathematical';
  return BoundingBox.fromRect(left, y - (middle ? metrics.height / 2 : top ? 0 : metrics.height), metrics.width, metrics.height);
}

function* graphemes(text: string) {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    yield* text;
    return;
  }
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const part of segmenter.segment(text)) yield part.segment;
}

// 优先在词间空白处断行。没有空格的中文或过长的单词按字素拆开，单个超宽字素仍独占一行。
function wrap(text: string, width: number, measure: Measure): string[] {
  const chars = Array.from(graphemes(text));
  const lines: string[] = [];
  let start = 0;
  while (start < chars.length) {
    // 从一个完整字素开始倍增试探，再二分定位断点，避免逐字测量越来越长的前缀。
    let end = start + 1;
    let overflow = Infinity;
    while (end < chars.length && end + 1 < overflow) {
      const probe = overflow === Infinity ? Math.min(chars.length, end + (end - start)) : Math.floor((end + overflow) / 2);
      const metrics = measure(chars.slice(start, probe).join(''));
      if (!metrics) return [text];
      if (metrics.width <= width) end = probe;
      else overflow = probe;
    }
    if (end < chars.length) {
      let space = end;
      while (space > start && !/\s/u.test(chars[space])) space--;
      if (space > start) end = space;
    }
    const line = chars.slice(start, end).join('').trimEnd();
    if (line) lines.push(line);
    start = end;
    while (start < chars.length && /\s/u.test(chars[start])) start++;
  }
  return lines.length ? lines : [''];
}

export function layoutText(text: string, x: number, y: number, values: AO, options: TextLayoutOptions, injected: TextMeasureFn | null): TextLayout {
  // SVG 默认会折叠空格，且默认字体不同。把两端都约定到同一组字体、基线与空白规则。
  const baseline = values.dominantBaseline;
  const dominantBaseline = baseline === 'central' || baseline === 'middle' ? 'central' : baseline === 'mathematical' || baseline === 'hanging' ? 'hanging' : baseline === 'ideographic' ? 'ideographic' : 'alphabetic';
  const attrs = { ...values, fontSize: values.fontSize ?? 10, fontFamily: values.fontFamily ?? 'sans-serif', dominantBaseline, whiteSpace: 'pre' };
  const { maxWidth, lineHeight = attrs.fontSize * 1.2 } = options;
  const measure: Measure = injected ? (value) => injected(value, values) : canvasMeasure(attrs);
  const lines: TextLine[] = [];
  let bounds: BoundingBox | undefined;
  let complete = true;
  for (const paragraph of text.split(/\r\n?|\n/)) {
    const natural = paragraph ? measure(paragraph) : null;
    const parts = maxWidth && natural && natural.width > maxWidth ? wrap(paragraph, maxWidth, measure) : [paragraph];
    for (const value of parts) {
      const baselineY = y + lines.length * lineHeight;
      const metrics = value === paragraph ? natural : value ? measure(value) : null;
      if (value && !metrics) complete = false;
      const box = metrics ? lineBox(metrics, x, baselineY, attrs) : null;
      if (box && !box.empty) bounds = bounds ? bounds.union(box) : box;
      lines.push({ text: value, y: baselineY, box: box?.empty ? null : box });
    }
  }
  // 部分行未知时不能拿其余行的并集做视口裁剪，否则会漏画未知行。
  return { attrs, lines, boundingBox: complete && bounds ? bounds : new BoundingBox() };
}
