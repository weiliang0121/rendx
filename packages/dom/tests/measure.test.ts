import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * 真实测量链路：measure → canvas，以及 omit / split 在「没有尺子」时的行为。
 * 这个文件故意不像 text.test.ts 那样把 `../src/measure` 换成假尺子，
 * 而是走真模块——canvas.ts 在 import 时就把 ctx 定下来了，
 * 所以每个用例先 resetModules，在 stub 之后动态 import。
 */

const importFresh = async () => {
  vi.resetModules();
  const { getTextBoundingBox } = await import('../src/measure');
  const { omitText } = await import('../src/omit');
  const { splitText } = await import('../src/split');
  return { getTextBoundingBox, omitText, splitText };
};

/** 每个字符 width 像素 */
const stubCanvas = (width: number) =>
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          font: '',
          measureText: (text: string) => ({
            actualBoundingBoxAscent: 8,
            actualBoundingBoxDescent: 2,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: width * text.length,
          }),
        };
      }
    },
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('没有 OffscreenCanvas（Node / SSR）', () => {
  it('getTextBoundingBox 返回 null，静态字体表兜底已经移除', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    const { getTextBoundingBox } = await importFresh();

    expect(getTextBoundingBox({ fontSize: 14 }, 'Hello')).toBeNull();
    // 以前这里会进静态表：不认识的字体会抛「Font family ... is not supported」
    expect(getTextBoundingBox({ fontFamily: 'Comic Sans' }, 'a')).toBeNull();
  });

  it('omitText 量不出宽度就原样返回：不截断，也不留省略号', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    const { omitText } = await importFresh();

    for (const position of ['start', 'middle', 'end', 'top']) {
      expect(omitText('abcdefghij', 10, {}, position)).toBe('abcdefghij');
    }
  });

  it('splitText 量不出宽度就整段一行，不猜断点', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    const { splitText } = await importFresh();

    expect(splitText('aaa bbb ccc', 10, {})).toEqual(['aaa bbb ccc']);
  });
});

describe('有 OffscreenCanvas', () => {
  it('getTextBoundingBox 直接用 Canvas 的测量结果', async () => {
    stubCanvas(10);
    const { getTextBoundingBox } = await importFresh();
    const box = getTextBoundingBox({ fontSize: 14 }, 'abc');

    expect(box).not.toBeNull();
    expect(box!.width).toBe(30);
    expect(box!.height).toBe(10); // 8 升部 + 2 降部
    expect(box!.x).toBe(0);
    expect(box!.y).toBe(0);
  });

  it('omitText / splitText 用同一把尺子，按字宽切', async () => {
    stubCanvas(10);
    const { omitText, splitText } = await importFresh();

    // 10 个字符 = 100px，'...' = 30px
    expect(omitText('abcdefghij', 50, {}, 'end')).toBe('ab...');
    expect(splitText('aaa bbb ccc', 60, {})).toEqual(['aaa ', 'bbb ', 'ccc']);
  });
});
