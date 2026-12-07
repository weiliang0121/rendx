import {describe, expect, it, vi} from 'vitest';
import {BoundingBox} from 'rendx-bounding';

/**
 * omit / split 的判据只有「文本有多宽」，宽度从哪来与算法无关。
 * 这里把尺子换成「1 个字符 = 10px」，断言就落在「在哪里切」上，
 * 而不是某张字体表的宽度数据（那种断言换个字体就得改）。
 */
vi.mock('../src/measure', () => ({
  getTextBoundingBox: (_style: unknown, text: string) => BoundingBox.fromRect(0, 0, String(text).length * 10, 20),
}));

const {omitText} = await import('../src/omit');
const {splitText} = await import('../src/split');
const {getTextBoundingBoxByStatic} = await import('../src/static');
// canvas 那张表要在每个用例里重新载入（模块级缓存了 ctx），所以不用顶层解构

describe('omitText（截断加省略号）', () => {
  const text = 'abcdefghij'; // 10 字符 = 100px
  const style = {};
  // 占位符 '...' = 30px

  it('放得下就原样返回，不加省略号', () => {
    expect(omitText(text, 100, style, 'end')).toBe(text);
    expect(omitText('abc', 100, style, 'start')).toBe('abc');
  });

  it('连省略号都放不下时返回空串', () => {
    // 30px 的 '...' 塞不进 20px：此时留省略号会溢出，留空更诚实
    expect(omitText(text, 20, style, 'end')).toBe('');
    expect(omitText(text, 30, style, 'middle')).toBe('');
  });

  it('start 去掉开头，保留结尾', () => {
    expect(omitText(text, 50, style, 'start')).toBe('...ij');
  });

  it('end 去掉结尾，保留开头', () => {
    expect(omitText(text, 50, style, 'end')).toBe('ab...');
  });

  it('middle 从两边轮流各让一步，不会只截一边', () => {
    expect(omitText(text, 50, style, 'middle')).toBe('a...j');
  });

  it('三种位置的结果都不超过给定宽度', () => {
    for (const position of ['start', 'middle', 'end']) {
      const result = omitText(text, 70, style, position);
      expect(result.length * 10).toBeLessThanOrEqual(70);
    }
  });

  it('未知位置返回空串（调用方必须给 three 之一）', () => {
    expect(omitText(text, 50, style, 'top')).toBe('');
  });

  it('非字符串输入先转成字符串再量宽', () => {
    expect(omitText(12345 as unknown as string, 100, style, 'end')).toBe('12345');
  });
});

describe('splitText（按宽度折行）', () => {
  const style = {};

  it('放得下就一行', () => {
    expect(splitText('abc', 100, style)).toEqual(['abc']);
  });

  it('中文逐字可断：每行塞满为止', () => {
    expect(splitText('一二三四五六七八', 30, style)).toEqual(['一二三', '四五六', '七八']);
  });

  it('英文按空格断词，不把单词切碎', () => {
    // 40px 一行 = 4 个字符；行尾的空格会留在上一行（拼接后再量宽的结果）
    expect(splitText('aaa bbb ccc', 40, style)).toEqual(['aaa ', 'bbb ', 'ccc']);
  });

  it('单个词超宽时独立成行，而不是被切成两半', () => {
    expect(splitText('aaaaaaaaaa', 30, style)).toEqual(['aaaaaaaaaa']);
  });

  it('标点单独成段，但会跟在上一行末尾', () => {
    expect(splitText('abcd,ef', 50, style)).toEqual(['abcd,', 'ef']);
  });

  it('空串返回一个空行，不会返回空数组', () => {
    expect(splitText('', 30, style)).toEqual(['']);
  });
});

describe('getTextBoundingBoxByStatic（无 Canvas 时的字体表兜底）', () => {
  it('空文本得到零宽：高度仍按 fontSize × lineHeight 算', () => {
    // 空串不查表，是这条路径唯一能拿到正常返回值的输入
    const box = getTextBoundingBoxByStatic({fontSize: 10, lineHeight: 1.5}, '');

    expect(box.width).toBe(0);
    expect(box.height).toBe(15);
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
  });

  it('不认识的字体抛错，并把字体名写进消息', () => {
    expect(() => getTextBoundingBoxByStatic({fontFamily: 'Comic Sans'}, 'a')).toThrow('Font family "Comic Sans" is not supported.');
  });

  it('字体表里没有字形数据时明说没有，而不是抛 TypeError', () => {
    // 三张表（PingFang / SimHei / YouSheBiaoTiHei）目前都是空的。
    // 原来 fontMap[char][i] 直接抛 “Cannot read properties of undefined”，
    // 把「没有数据」报成了「宽度算不了」。
    expect(() => getTextBoundingBoxByStatic({fontSize: 10}, '中')).toThrow('has no glyph data for "中"');
  });

  it('字体名大小写不敏感：大写同样落到同一张表', () => {
    const lower = () => getTextBoundingBoxByStatic({fontFamily: 'pingfang sc'}, 'a');
    const upper = () => getTextBoundingBoxByStatic({fontFamily: 'PingFang SC'}, 'a');

    expect(lower).toThrow('pingfang sc');
    expect(upper).toThrow('pingfang sc');
  });

  it('三种字体都登记过（都不会报「不支持」）', () => {
    for (const fontFamily of ['pingfang sc', 'simhei', 'youshebiaotihei']) {
      expect(() => getTextBoundingBoxByStatic({fontFamily}, 'a')).toThrow('has no glyph data');
    }
  });
});

describe('getTextBoundingBoxByCanvas', () => {
  it('没有 OffscreenCanvas 时返回 null，交给静态兜底', async () => {
    vi.resetModules();
    vi.stubGlobal('OffscreenCanvas', undefined);
    const mod = await import('../src/canvas');

    expect(mod.getTextBoundingBoxByCanvas('10px sans-serif', 'abc')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('宽高取 measureText 四个方向的绝对值之和', async () => {
    vi.resetModules();
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            font: '',
            measureText: () => ({actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2, actualBoundingBoxLeft: -3, actualBoundingBoxRight: 40}),
          };
        }
      },
    );
    const mod = await import('../src/canvas');
    const box = mod.getTextBoundingBoxByCanvas('10px sans-serif', 'abc');

    // 宽 3 + 40、高 8 + 2：四个方向可能带符号，取绝对值再加
    expect(box!.width).toBe(43);
    expect(box!.height).toBe(10);
    expect(box!.x).toBe(0);
    expect(box!.y).toBe(0);
    vi.unstubAllGlobals();
  });

  it('getContext 返回 null 时也返回 null', async () => {
    vi.resetModules();
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return null;
        }
      },
    );
    const mod = await import('../src/canvas');

    expect(mod.getTextBoundingBoxByCanvas('10px sans-serif', 'abc')).toBeNull();
    vi.unstubAllGlobals();
  });
});
