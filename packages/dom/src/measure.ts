import { FontOptions, convertFontOptionsToCSS } from './font';
import { getTextBoundingBoxByCanvas } from './canvas';

/**
 * 文本包围盒。环境里没有 `OffscreenCanvas`（Node / SSR / 老浏览器）时返回 `null`。
 *
 * 这里不做静态字体表兜底：那是三张只有键名、没有字形数据的表，任何真实文本走进去
 * 都只能抛错。留着它等于把「没有尺子」伪装成「有尺子」，调试时先在兜底里绕一圈
 * 才能发现问题。量不出来就说量不出来，与 `TextShape` 的测量契约一致。
 */
export const getTextBoundingBox = (font: Partial<FontOptions>, text: string) => getTextBoundingBoxByCanvas(convertFontOptionsToCSS(font), text);
