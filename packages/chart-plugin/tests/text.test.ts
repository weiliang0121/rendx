import { describe, expect, it } from 'vitest';

import { declareTextSize, declareTextWidth, estimateTextWidth } from '../src/main';

describe('text / 声明尺寸', () => {
  it('宽度 = 字符数 × 字号 × 比例，高度 = 字号 × 行高', () => {
    expect(declareTextWidth(10, 12)).toBeCloseTo(10 * 12 * 0.62, 10);
    expect(declareTextSize({ maxChars: 10, fontSize: 12 })).toEqual({
      width: 10 * 12 * 0.62,
      height: 12 * 1.2,
    });
  });

  it('比例与行高可显式覆盖', () => {
    expect(declareTextWidth(10, 10, 1)).toBe(100);
    expect(declareTextSize({ maxChars: 10, fontSize: 10, ratio: 1, lineHeight: 2 }).height).toBe(20);
  });

  it('负数或零字符数得到 0 宽，不出现负盒', () => {
    expect(declareTextWidth(-3, 12)).toBe(0);
    expect(declareTextWidth(0, 12)).toBe(0);
  });

  it('同一个声明在任何环境下给出同样的盒：不依赖字体', () => {
    const a = declareTextSize({ maxChars: 5, fontSize: 14 });
    const b = declareTextSize({ maxChars: 5, fontSize: 14 });
    expect(a).toEqual(b);
  });
});

describe('text / 估算', () => {
  it('全角字符按 1 em，半角按比例', () => {
    expect(estimateTextWidth('abcd', 10)).toBeCloseTo(4 * 10 * 0.62, 10);
    expect(estimateTextWidth('中文', 10)).toBeCloseTo(20, 10);
  });

  it('混排时逐字累加', () => {
    expect(estimateTextWidth('中a', 10)).toBeCloseTo(10 + 6.2, 10);
  });

  it('空串宽度为 0', () => {
    expect(estimateTextWidth('', 12)).toBe(0);
  });
});
