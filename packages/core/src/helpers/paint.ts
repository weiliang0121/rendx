import type { AO } from '../types';

/**
 * 将 Rendx 的逐笔透明度换算为 SVG 属性。SVG 原生 opacity 会在填充和描边
 * 合并后才生效。两者同时绘制时，改为逐项相乘，保留重叠处的两次合成。
 * 仅处理数值透明度，保留原生 CSS 表达式。无需换算时复用输入。
 */
export function svgPaintAttributes(attrs: AO): AO {
  const { fill, stroke, opacity, fillOpacity, strokeOpacity } = attrs;
  if (opacity == null || opacity === 1 || !fill || fill === 'none' || !stroke || stroke === 'none') return attrs;
  const fillAlpha = Number(opacity) * Number(fillOpacity ?? 1);
  const strokeAlpha = Number(opacity) * Number(strokeOpacity ?? 1);
  if (!Number.isFinite(fillAlpha) || !Number.isFinite(strokeAlpha)) return attrs;
  return { ...attrs, opacity: undefined, fillOpacity: fillAlpha, strokeOpacity: strokeAlpha };
}
