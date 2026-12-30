import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { APPEARANCE_KEY, mountThemeToggle, onThemeChange, setAppearance, themeState, toggleTheme } from '../src/theme';

import type { ThemeState } from '../src/theme';

/**
 * 明暗主题。
 *
 * 这份偏好的键名、默认值、以及中性色的具体数值全部继承自 docs 站点；用例只做两件事：
 *   1. 钉住「跟 docs 一致」——键名、默认值、11 个中性色逐条比；
 *   2. 钉住切换的副作用——html.dark、color-scheme、storage、事件、按钮的无障碍名称。
 *
 * 第 1 类是防漂移：docs 改了色这份会红，playground 自己改色也会红，提醒同步。
 */

// happy-dom 环境里 import.meta.url 不是 file: 协议，所以用仓库根（vitest 从根上跑）拼路径
const read = (relative: string): string => readFileSync(resolve(process.cwd(), relative), 'utf8');

const boot = read('playground/public/theme-boot.js');
const docsCss = read('docs/.vitepress/theme/style.css');
const docsConfig = read('docs/.vitepress/config.ts');
const playgroundCss = read('playground/shared/src/base.css');

/** 取出一个选择器的声明块（只认行首、紧跟 `{` 的那种，够用且不会被 `.dark-xxx` 骗到） */
function ruleBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{`).exec(css);
  if (!match) throw new Error(`样式里找不到 ${selector}`);
  const start = match.index + match[0].length;
  return css.slice(start, css.indexOf('}', start));
}

/** 块里的自定义属性 */
function customProps(block: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const match of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out.set(match[1], match[2].trim());
  return out;
}

/** playground 的变量 → docs 的变量：浅色与深色两档共用这一张表 */
const SAME_AS_DOCS: readonly (readonly [string, string])[] = [
  ['bg', 'doc-background'],
  ['bg-soft', 'doc-secondary'],
  ['card', 'doc-card'],
  ['fg', 'doc-foreground'],
  ['fg-muted', 'doc-muted'],
  ['border', 'doc-border'],
  ['primary', 'doc-primary'],
  ['primary-fg', 'doc-primary-foreground'],
  ['primary-hover', 'doc-primary-hover'],
  ['ring', 'doc-ring'],
  ['soft', 'doc-soft'],
];

/** 可控的 prefers-color-scheme：能改 matches，也能像真的一样触发 change */
function fakeSystem(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_type: string, handler: () => void) => listeners.add(handler),
    removeEventListener: (_type: string, handler: () => void) => listeners.delete(handler),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
  return {
    listeners,
    flip(next: boolean) {
      matches = next;
      for (const handler of [...listeners]) handler();
    },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  window.__rendxAppearance = undefined;
  document.documentElement.classList.remove('dark');
  document.documentElement.removeAttribute('style');
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('theme：跟 docs 是同一套', () => {
  it('没存过值时用 docs 的默认（appearance: dark）', () => {
    expect(docsConfig).toContain("appearance: 'dark'");
    expect(boot).toContain("var FALLBACK = 'dark'");
    expect(themeState()).toEqual({ appearance: 'dark', dark: true });
  });

  it('首帧脚本与 theme.ts 用的是同一个 storage 键', () => {
    expect(APPEARANCE_KEY).toBe('vitepress-theme-appearance');
    expect(boot).toContain(`'${APPEARANCE_KEY}'`);
  });

  it('浅色与深色的中性色逐条等于 docs 的 --doc-*', () => {
    for (const selector of [':root', '.dark']) {
      const docs = customProps(ruleBlock(docsCss, selector));
      const playground = customProps(ruleBlock(playgroundCss, selector));
      for (const [variable, docVariable] of SAME_AS_DOCS) {
        expect(playground.get(variable), `${selector} 的 --${variable} 应与 docs 的 --${docVariable} 相同`).toBe(docs.get(docVariable));
      }
    }
  });
});

describe('theme：读', () => {
  it('存了 light 就用浅色，不再看系统', () => {
    fakeSystem(true);
    window.localStorage.setItem(APPEARANCE_KEY, 'light');
    expect(themeState()).toEqual({ appearance: 'light', dark: false });
  });

  it("'auto' 跟随系统；系统变了要重新应用并广播", () => {
    const system = fakeSystem(false);
    window.localStorage.setItem(APPEARANCE_KEY, 'auto');
    expect(themeState().dark).toBe(false);

    const seen: ThemeState[] = [];
    onThemeChange((state) => seen.push(state));

    system.flip(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(seen).toEqual([{ appearance: 'auto', dark: true }]);
  });

  it('用户点过明暗之后，系统再怎么变也不覆盖他的选择', () => {
    const system = fakeSystem(false);
    window.localStorage.setItem(APPEARANCE_KEY, 'auto');
    setAppearance('light');

    system.flip(true);
    expect(themeState()).toEqual({ appearance: 'light', dark: false });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('theme：切换', () => {
  it('写回 storage、改 class 与 color-scheme', () => {
    setAppearance('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe('light');

    setAppearance('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe('dark');
  });

  it('toggleTheme 在两态之间翻，不经过 auto', () => {
    setAppearance('dark');
    toggleTheme();
    expect(themeState()).toEqual({ appearance: 'light', dark: false });
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe('light');

    toggleTheme();
    expect(themeState()).toEqual({ appearance: 'dark', dark: true });
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe('dark');
  });

  it('订阅者收到每次切换，退订后不再收到', () => {
    const seen: ThemeState[] = [];
    const off = onThemeChange((state) => seen.push(state));

    setAppearance('light');
    setAppearance('dark');
    off();
    setAppearance('light');

    expect(seen).toEqual([
      { appearance: 'light', dark: false },
      { appearance: 'dark', dark: true },
    ]);
  });

  it('storage 写不进去也不影响这一页（隐私模式）', () => {
    const setItem = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => setAppearance('light')).not.toThrow();
    expect(themeState()).toEqual({ appearance: 'light', dark: false });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    setItem.mockRestore();
  });
});

describe('theme：顶栏按钮', () => {
  it('图标与无障碍名称画的是「点下去会得到什么」', () => {
    setAppearance('dark');
    const host = document.createElement('div');
    document.body.append(host);

    const button = mountThemeToggle(host);
    expect(button).not.toBeNull();
    if (!button) throw new Error('按钮没建出来');
    expect(button.dataset.dark).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('切换到浅色主题');

    button.click();
    expect(themeState().dark).toBe(false);
    expect(button.dataset.dark).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('切换到深色主题');
  });

  it('顶栏末尾没有容器时安静地什么都不做', () => {
    expect(mountThemeToggle(null)).toBeNull();
  });
});
