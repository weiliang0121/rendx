import { type FontOptions, convertFontOptionsToCSS } from './font';
import { getTextBoundingBoxByCanvas } from './canvas';

/** 使用 OffscreenCanvas 测量单行文字。环境缺少可用的 2D 上下文时返回 null。 */
export const getTextBoundingBox = (font: Partial<FontOptions>, text: string) => getTextBoundingBoxByCanvas(convertFontOptionsToCSS(font), text);
