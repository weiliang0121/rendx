import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { defaultSeries, getPalette } from '@weiliang0121/rendx-chart-plugin';
import { afterEach, describe, expect, it } from 'vitest';

import { chartTheme } from '../src/example/chart-theme';

/**
 * 图表示例的配色。
 *
 * 这里钉三件事：
 *   1. 变量是**一套完整的**：`--chart-*` 九个在浅色与深色里都定义了——少一个不会报错，
 *      只会静默用兜底值，于是「跟着主题走」这句话在那一项上不成立；
 *   2. 读的是当下的 CSS 而不是模块加载那一刻的快照：画布是 2D 上下文，颜色必须在重建时取；
 *   3. 系列色是单色阶：每个色值都能在 `mono.radix-gray-dark` 里找到，且离纸色、
 *      两两相邻都够远——否则饼图会有两片看起来是同一个颜色（或干脆看不见）。
 */

const css = readFileSync(resolve(process.cwd(), 'playground/shared/src/base.css'), 'utf8');

/** 取出一个选择器的声明块（只认行首、紧跟 `{` 的那种） */
function ruleBlock(text: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{`).exec(text);
  if (!match) throw new Error(`样式里找不到 ${selector}`);
  const start = match.index + match[0].length;
  return text.slice(start, text.indexOf('}', start));
}

function customProps(block: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out.set(match[1], match[2].trim());
  return out;
}

const light = customProps(ruleBlock(css, ':root'));
const dark = customProps(ruleBlock(css, '.dark'));

/** chartTheme() 会读的那几个变量；顺序就是下面逐条比对的顺序 */
const TOKENS = ['paper', 'plot', 'ring', 'ink', 'muted', 'faint', 'grid', 'axis', 'hilite'] as const;

const root = document.documentElement;

/** WCAG 的相对亮度。只用它算「这两档分不分得开」，不是画图用的颜色空间 */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

afterEach(() => {
  root.classList.remove('dark');
  for (const name of TOKENS) root.style.removeProperty(`--chart-${name}`);
});

describe('图表配色令牌', () => {
  it('九个 --chart-* 在浅色与深色里都定义了', () => {
    for (const name of TOKENS) {
      expect(light.get(`chart-${name}`), `:root 缺 --chart-${name}`).toBeTruthy();
      expect(dark.get(`chart-${name}`), `.dark 缺 --chart-${name}`).toBeTruthy();
    }
  });

  it('深色那份不是把浅色原样抄一遍：所有档位都换过', () => {
    for (const name of TOKENS) {
      expect(dark.get(`chart-${name}`), `--chart-${name} 深浅两档相同`).not.toBe(light.get(`chart-${name}`));
    }
  });

  it('绘图区与画布有明度差，否则底和纸分不开', () => {
    for (const block of [light, dark]) {
      const paper = block.get('chart-paper') ?? '';
      const plot = block.get('chart-plot') ?? '';
      expect(paper).not.toBe(plot);
    }
  });
});

describe('chartTheme()', () => {
  it('读当下的 CSS 变量', () => {
    root.style.setProperty('--chart-ink', '#123456');
    root.style.setProperty('--chart-axis', '#654321');
    const theme = chartTheme();
    expect(theme.ink).toBe('#123456');
    expect(theme.axis).toBe('#654321');
  });

  it('变量没定义时退回浅色那一套，而不是空字符串', () => {
    const theme = chartTheme();
    for (const name of TOKENS) expect(theme[name], name).toMatch(/^#/);
  });

  it('dark 跟着 html 上的 class 走', () => {
    expect(chartTheme().dark).toBe(false);
    root.classList.add('dark');
    expect(chartTheme().dark).toBe(true);
  });

  it('guide 的四个色块用的是同一批令牌', () => {
    root.style.setProperty('--chart-axis', '#010101');
    root.style.setProperty('--chart-muted', '#020202');
    root.style.setProperty('--chart-ink', '#030303');
    root.style.setProperty('--chart-grid', '#040404');
    const { guide } = chartTheme();
    expect(guide.axis.line.color).toBe('#010101');
    expect(guide.axis.label.fill).toBe('#020202');
    expect(guide.axis.title.fill).toBe('#030303');
    expect(guide.grid.stroke).toBe('#040404');
    expect(guide.legend.label.fill).toBe('#020202');
  });

  it('系列色直接用插件给的默认色卡，不另抄一份', () => {
    const card = getPalette('mono.radix-gray-dark');
    for (const dark of [false, true]) {
      root.classList.toggle('dark', dark);
      const { series } = chartTheme();
      if (dark) expect([...series]).toEqual([...defaultSeries('dark')]);
      else expect([...series]).toEqual([...defaultSeries('light')]);
      expect(series).toHaveLength(7);
      for (const hex of series) expect(card.steps, `${hex} 不在色卡里`).toContain(hex);
    }
  });

  it('深浅两套不是同一组色：深色纸取亮的、浅色纸取暗的', () => {
    const lightSeries = chartTheme().series;
    root.classList.add('dark');
    const darkSeries = chartTheme().series;
    // 两段在中间几档确实会重叠（同一张卡），但首档一定相反：浅色纸从最暗那头起、深色纸从最亮那头起
    expect(lightSeries[0]).toBe('#111111');
    expect(darkSeries[0]).toBe('#eeeeee');
    expect(darkSeries).not.toEqual(lightSeries);
    const mean = (series: readonly string[]) => series.reduce((sum, hex) => sum + luminance(hex), 0) / series.length;
    expect(mean(darkSeries)).toBeGreaterThan(mean(lightSeries));
  });

  it('每一档都离纸色够远、相邻两档也分得开', () => {
    const cases = [
      { dark: false, paper: '#ffffff' },
      { dark: true, paper: '#171717' },
    ];
    for (const { dark, paper } of cases) {
      root.classList.toggle('dark', dark);
      root.style.setProperty('--chart-paper', paper);
      const { series } = chartTheme();
      for (const hex of series) expect(contrast(hex, paper), `${hex} 贴在 ${paper} 上`).toBeGreaterThanOrEqual(1.25);
      for (let i = 1; i < series.length; i += 1) expect(contrast(series[i - 1], series[i]), `第 ${i + 1} 档与前一顿分不开`).toBeGreaterThanOrEqual(1.2);
    }
  });
});
