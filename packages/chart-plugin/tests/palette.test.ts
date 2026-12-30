import { describe, expect, it } from 'vitest';
import { DEFAULT_MARK_COLOR, DEFAULT_OUTLINE_COLOR, defaultSeries, getPalette, paletteIds, palettes, sampleRamp, SERIES_PALETTE } from '../src/main';

/**
 * 色卡是**抄来的数据**，所以这里不测「好不好看」，只测三件事：
 * 值有没有抄错（挑几个有出处可比对的端点）、结构与类型自洽、派生（sampleRamp）不改语义。
 */
const HEX = /^#[0-9a-f]{6}$/;

/** WCAG 相对亮度：只用来算「两档分不分得开」，不是画图用的颜色空间 */
const relative = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [relative(a), relative(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const luma = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
};

describe('色卡表', () => {
  it('id 唯一，且都是小写十六进制', () => {
    expect(new Set(paletteIds).size).toBe(palettes.length);
    expect(paletteIds).toEqual(palettes.map((def) => def.id));
    for (const def of palettes) {
      expect(getPalette(def.id)).toBe(def);
      expect(def.steps.length, def.id).toBeGreaterThan(1);
      for (const step of def.steps) expect(step, def.id).toMatch(HEX);
      expect(def.source, def.id).not.toBe('');
      expect(def.note, def.id).not.toBe('');
    }
  });

  it('labels 与 steps 等长（给的才有）', () => {
    for (const def of palettes) {
      if (def.labels) expect(def.labels.length, def.id).toBe(def.steps.length);
    }
  });

  it('d3 分类色：档数与首尾值与原表一致', () => {
    // 只钉端点：中间每一档都抄错才会连端点也错，那属于「抄错整行」，用页面对比更快
    expect(getPalette('d3.category10').steps).toHaveLength(10);
    expect(getPalette('d3.category10').steps[0]).toBe('#1f77b4');
    expect(getPalette('d3.category10').steps[9]).toBe('#17becf');
    expect(getPalette('d3.tableau10').steps.slice(0, 2)).toEqual(['#4e79a7', '#f28e2c']);
    expect(getPalette('d3.observable10').steps[0]).toBe('#4269d0');
    expect(getPalette('d3.set3').steps).toHaveLength(12);
    expect(getPalette('d3.paired').steps).toHaveLength(12);
    expect(getPalette('d3.pastel1').steps).toHaveLength(9);
  });

  it('单色阶：档数与端点', () => {
    expect(getPalette('d3.greys').steps[0]).toBe('#ffffff');
    expect(getPalette('d3.greys').steps.at(-1)).toBe('#000000');
    expect(getPalette('d3.greys').steps).toHaveLength(9);

    expect(getPalette('mono.radix-gray').steps).toHaveLength(12);
    expect(getPalette('mono.radix-gray').steps[0]).toBe('#fcfcfc');
    expect(getPalette('mono.radix-gray').steps.at(-1)).toBe('#202020');
    expect(getPalette('mono.radix-gray-dark').steps[0]).toBe('#111111');
    expect(getPalette('mono.radix-gray-dark').steps.at(-1)).toBe('#eeeeee');

    expect(getPalette('mono.tw-neutral').steps).toHaveLength(11);
    expect(getPalette('mono.tw-neutral').steps[0]).toBe('#fafafa');
    expect(getPalette('mono.tw-neutral').steps.at(-1)).toBe('#0a0a0a');

    expect(getPalette('mono.carbon-gray').steps).toHaveLength(10);
    expect(getPalette('mono.carbon-gray').steps[0]).toBe('#f4f4f4');
    expect(getPalette('mono.carbon-gray').steps.at(-1)).toBe('#161616');
  });

  it('参考图实测的 5 档就是 Tailwind Neutral 的 300/500/600/700/800', () => {
    // 量出来的柱子颜色和某个设计系统撞值不是巧合，是那张图本来就是这么配的。
    // 这条断言的意义：以后谁改了其中一边（或改注释里「与 Neutral 相同」这句），这里会红。
    const neutral = getPalette('mono.tw-neutral');
    const byLabel = (label: string) => neutral.steps[neutral.labels!.indexOf(label)];
    expect(getPalette('mono.ref-dark-5').steps).toEqual([byLabel('300'), byLabel('500'), byLabel('600'), byLabel('700'), byLabel('800')]);
  });

  it('未知 id 抛错并列出可用的', () => {
    expect(() => getPalette('d3.tableau20')).toThrow(/未知色卡/);
    expect(() => getPalette('d3.tableau20')).toThrow(/d3\.tableau10/);
  });
});

describe('sampleRamp：按索引等距取档', () => {
  it('取 5 档：端点落在首尾，且每一档都是原表里真实存在的值', () => {
    const five = sampleRamp('mono.tw-neutral', 5);
    expect(five).toHaveLength(5);
    expect(five[0]).toBe('#fafafa');
    expect(five[4]).toBe('#0a0a0a');
    for (const step of five) expect(getPalette('mono.tw-neutral').steps).toContain(step);
    // 11 档取 5 档：下标 0 / 2.5→3 / 5 / 7.5→8 / 10 —— 不插值，只挑
    expect(five).toEqual(['#fafafa', '#d4d4d4', '#737373', '#262626', '#0a0a0a']);
  });

  it('取满档数时等于原表', () => {
    expect(sampleRamp('mono.radix-gray', 12)).toEqual(getPalette('mono.radix-gray').steps);
  });

  it('取样台阶是单调的（深色界面里「越高越亮」不能反过来）', () => {
    const five = sampleRamp('mono.ref-dark-5', 5).map(luma);
    for (let i = 1; i < five.length; i += 1) expect(five[i]).toBeLessThan(five[i - 1]);
  });

  it('分类色不能取样：顺序就是它的语义', () => {
    expect(() => sampleRamp('d3.tableau10', 5)).toThrow(/分类色/);
  });

  it('边界：0 档给空表，1 档给第一档', () => {
    expect(sampleRamp('d3.greys', 0)).toEqual([]);
    expect(sampleRamp('d3.greys', 1)).toEqual(['#ffffff']);
  });
});

describe('defaultSeries：默认系列色', () => {
  const card = getPalette(SERIES_PALETTE);

  it('两套默认色与原卡中的档位和顺序一致，每次调用独立取色', () => {
    const byLabel = (label: string) => card.steps[card.labels!.indexOf(label)];
    expect(defaultSeries('dark')).toEqual(['12', '11', '10', '9', '8', '7', '6'].map(byLabel));
    expect(defaultSeries('light')).toEqual(['1', '4', '6', '7', '8', '10', '11'].map(byLabel));
    expect(defaultSeries()).not.toBe(defaultSeries());
  });

  it('浅色纸从最暗那档起、深色纸从最亮那档起；不给参数就是深色', () => {
    expect(defaultSeries('light')[0]).toBe('#111111');
    expect(defaultSeries('dark')[0]).toBe('#eeeeee');
    expect(defaultSeries()).toEqual(defaultSeries('dark'));
  });

  it('每一档离纸色 ≥ 1.25、相邻两档 ≥ 1.2', () => {
    // 这两条是这套默认色能用的**下限**：低于它就分不出两片（或干脆看不见）。
    // 想要更多档位不是把这个数调小，而是换一张分类色卡。
    const papers = { dark: '#171717', light: '#ffffff' } as const;
    for (const theme of ['dark', 'light'] as const) {
      const series = defaultSeries(theme);
      for (const hex of series) expect(contrast(hex, papers[theme]), `${theme} ${hex} 贴纸色`).toBeGreaterThanOrEqual(1.25);
      for (let i = 1; i < series.length; i += 1) expect(contrast(series[i - 1], series[i]), `${theme} 第 ${i + 1} 档`).toBeGreaterThanOrEqual(1.2);
    }
  });
});

describe('默认色：没传颜色时用色卡里的哪一档', () => {
  const card = getPalette(SERIES_PALETTE);

  it('默认填充与描边都取自这张卡', () => {
    expect(card.steps).toContain(DEFAULT_MARK_COLOR);
    expect(card.steps).toContain(DEFAULT_OUTLINE_COLOR);
    expect(DEFAULT_MARK_COLOR).toBe('#7b7b7b'); // 第 10 档
    expect(DEFAULT_OUTLINE_COLOR).toBe('#484848'); // 第 7 档
  });

  it('默认填充在两种纸面上对比一样：挑中间档的全部理由', () => {
    const onWhite = contrast(DEFAULT_MARK_COLOR, '#ffffff');
    const onDark = contrast(DEFAULT_MARK_COLOR, '#171717');
    expect(onWhite).toBeGreaterThanOrEqual(4);
    expect(Math.abs(onWhite - onDark)).toBeLessThan(0.1);
  });

  it('描边比填充深，白纸上仍看得出轮廓', () => {
    expect(relative(DEFAULT_OUTLINE_COLOR)).toBeLessThan(relative(DEFAULT_MARK_COLOR));
    expect(contrast(DEFAULT_OUTLINE_COLOR, '#ffffff')).toBeGreaterThanOrEqual(8);
  });
});
