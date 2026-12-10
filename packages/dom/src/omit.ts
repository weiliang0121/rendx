import { getTextBoundingBox } from './measure';
import { FontOptions } from './font';

const PLACEHOLDER = '...';

export const omitText = (text: string, w: number, style: Partial<FontOptions>, position: string): string => {
  text = String(text);

  // 没有 OffscreenCanvas 就量不出宽度：不猜，原样返回（截错比不截更糟）
  const natural = getTextBoundingBox(style, text);
  if (!natural) return text;
  if (natural.width <= w) return text;

  // 走到这里说明这把尺子刚量到过东西：同一个环境、同一份 style，后续不会突然量不出来
  const measure = (s: string) => getTextBoundingBox(style, s)!.width;

  if (measure(PLACEHOLDER) >= w) return '';

  let w0 = measure(text + PLACEHOLDER);

  if (position === 'start') {
    let i = 0;
    while (i < text.length && w0 > w) {
      i++;
      w0 = measure(PLACEHOLDER + text.slice(i));
    }
    return PLACEHOLDER + text.slice(i);
  }

  if (position === 'middle') {
    let l = Math.floor(text.length / 2);
    let r = text.length - l;
    let flag = 1;
    while (l > 0 && r < text.length && w0 > w) {
      if (flag) {
        l--;
      } else {
        r++;
      }
      w0 = measure(text.slice(0, l) + PLACEHOLDER + text.slice(r));
      flag = 1 - flag;
    }
    return text.slice(0, l) + PLACEHOLDER + text.slice(r);
  }

  if (position === 'end') {
    let w0 = measure(text + PLACEHOLDER);
    let i = text.length - 1;
    while (i >= 0 && w0 > w) {
      i--;
      w0 = measure(text.slice(0, i + 1) + PLACEHOLDER);
    }
    return text.slice(0, i + 1) + PLACEHOLDER;
  }

  return '';
};
