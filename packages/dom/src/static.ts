import {BoundingBox} from 'rendx-bounding';
import type {FontMap} from './type';
import {FontOptions} from './font';
import {PingFangSC} from './fonts/pingfangsc';
import {YouSheBiaoTiHei} from './fonts/youshebiaotihei';
import {SimHei} from './fonts/simhei';

const fonts: Record<string, FontMap> = {
  'pingfang sc': PingFangSC,
  youshebiaotihei: YouSheBiaoTiHei,
  simhei: SimHei,
};

export const getTextBoundingBoxByStatic = (font: Partial<FontOptions>, text: string) => {
  const {fontSize = 12, fontFamily = 'pingfang sc', fontWeight, fontStyle, lineHeight = 1} = font ?? {};
  const fontMap = fonts[fontFamily.toLowerCase()];
  if (!fontMap) throw new Error(`Font family "${fontFamily}" is not supported.`);
  const i = 0 + (fontWeight === 'bold' ? 1 : 0) + (fontStyle === 'italic' ? 2 : 0);
  const total = text.split('').reduce((sum, char) => {
    // 三张字体表目前都是空的（只有键名，没有字形数据）。原来直接取 fontMap[char][i]
    // 会抛 TypeError: Cannot read properties of undefined —— 一个查表失败被当成
    // 「宽度是 undefined」的算术错误。这里换成说得清的错误：没有数据就明说没有。
    const widths = fontMap[char] ?? fontMap.x;
    if (!widths) throw new Error(`Font map "${fontFamily.toLowerCase()}" has no glyph data for "${char}".`);
    return sum + widths[i];
  }, 0);
  return BoundingBox.fromRect(0, 0, (total * fontSize) / 100, fontSize * lineHeight);
};
