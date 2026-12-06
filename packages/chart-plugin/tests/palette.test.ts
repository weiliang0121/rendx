import {describe, expect, it} from 'vitest';
import {getPalette, paletteIds, palettes, sampleRamp} from '../src/main';

/**
 * 色卡是**抄来的数据**，所以这里不测「好不好看」，只测三件事：
 * 值有没有抄错（挑几个有出处可比对的端点）、结构与类型自洽、派生（sampleRamp）不改语义。
 */
const HEX = /^#[0-9a-f]{6}$/;

const luma = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
};

describe('色卡表', () => {
  it('id 唯一，且都是小写十六进制', () => {
    expect(new Set(paletteIds).size).toBe(palettes.length);
    for (const def of palettes) {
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
