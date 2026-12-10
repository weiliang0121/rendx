/**
 * 明暗主题：和 docs 站点共用同一份偏好，不另做一套。
 *
 * 分两半：
 *   - `public/theme-boot.js` 在首帧定下 `<html class="dark">`（同步、无闪烁），并把结果挂在 window 上；
 *   - 这里负责**换主题**那一半：写回 storage、改 class、通知订阅者、给顶栏做一个按钮。
 *
 * 键名与取值直接沿用 VitePress：`vitepress-theme-appearance` = `'light' | 'dark' | 'auto'`。
 * 共用键名的后果是「跟随文档网站」真的成立——docs 与 playground 同源，用户在 docs 里点过浅色，
 * 进 playground 就是浅色，反之亦然。没存过值时两边也都用 docs 的默认（深色）。
 */

export type Appearance = 'light' | 'dark' | 'auto';

export interface ThemeState {
  /** 用户的偏好，可能就是 'auto' */
  readonly appearance: Appearance;
  /** 这一帧实际画的是深色还是浅色 */
  readonly dark: boolean;
}

/** 与 VitePress 的 APPEARANCE_KEY 同值：这是两边互认的唯一约定，不要改写 */
export const APPEARANCE_KEY = 'vitepress-theme-appearance';

/** 换主题时在 window 上发的事件；monaco、示例页都靠它跟 */
export const THEME_EVENT = 'rendx:theme';

/** docs 的 `appearance: 'dark'` —— 没存过值时两边都是深色 */
const FALLBACK: Appearance = 'dark';

interface Booted {
  readonly key: string;
  readonly appearance: Appearance;
  readonly dark: boolean;
}

declare global {
  interface Window {
    /** theme-boot.js 在首帧写下的结果；脚本没跑（被跳过、被拦）时为 undefined */
    __rendxAppearance?: Booted;
  }
}

function media(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
}

/** 系统偏好；没有 matchMedia 就当浅色（与 CSS 默认一致） */
function systemDark(): boolean {
  return media()?.matches ?? false;
}

function storedAppearance(): Appearance | null {
  try {
    const value = window.localStorage.getItem(APPEARANCE_KEY);
    return value === 'light' || value === 'dark' || value === 'auto' ? value : null;
  } catch {
    return null;
  }
}

function resolveDark(appearance: Appearance): boolean {
  return appearance === 'auto' ? systemDark() : appearance === 'dark';
}

/**
 * 当前主题。
 *
 * `appearance` 优先取内存里那份：首帧脚本写入，之后每次切换跟着更新——它是「这一页现在是什么」的权威。
 * 首帧脚本没跑时才回退到 storage / docs 的默认值。
 */
export function themeState(): ThemeState {
  const appearance = window.__rendxAppearance?.appearance ?? storedAppearance() ?? FALLBACK;
  return { appearance, dark: resolveDark(appearance) };
}

function apply(dark: boolean): void {
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
}

function announce(state: ThemeState): void {
  window.dispatchEvent(new CustomEvent<ThemeState>(THEME_EVENT, { detail: state }));
}

/**
 * 设定偏好、落盘并广播。'auto' 会立刻按系统偏好算一次，而不是等系统变化。
 *
 * 内存里那份（`window.__rendxAppearance`）无条件更新：storage 可能写不进去（隐私模式、配额），
 * 但「这一页现在是什么主题」不能因此变成不知道。写不进去只影响下次进来用哪个值。
 */
export function setAppearance(next: Appearance): void {
  const dark = resolveDark(next);
  apply(dark);
  try {
    window.localStorage.setItem(APPEARANCE_KEY, next);
  } catch {
    // 存不下：只是下次进来会回到默认
  }
  window.__rendxAppearance = { key: APPEARANCE_KEY, appearance: next, dark };
  announce({ appearance: next, dark });
}

/**
 * 两态切换：点一下就在明 / 暗之间翻，不经过 'auto'。
 *
 * 用户在按钮上表达的是「我要另一种」，不是「我要跟随系统」；'auto' 只从系统来（首帧的默认、或已有的偏好）。
 */
export function toggleTheme(): void {
  setAppearance(themeState().dark ? 'light' : 'dark');
}

/** 订阅主题变化；返回退订函数。'auto' 时系统的明暗变化也会走到这里 */
export function onThemeChange(handler: (state: ThemeState) => void): () => void {
  const listener = (event: Event): void => {
    handler((event as CustomEvent<ThemeState>).detail);
  };
  window.addEventListener(THEME_EVENT, listener);

  const query = media();
  const onSystemChange = (): void => {
    // 只有 'auto' 才跟随系统：用户点过明 / 暗之后，系统变不变都不该覆盖他的选择
    if (themeState().appearance !== 'auto') return;
    const dark = systemDark();
    apply(dark);
    announce({ appearance: 'auto', dark });
  };
  query?.addEventListener('change', onSystemChange);

  return () => {
    window.removeEventListener(THEME_EVENT, listener);
    query?.removeEventListener('change', onSystemChange);
  };
}

const MOON_ICON = `<svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.3A8.5 8.5 0 1 1 9.7 3.5a6.6 6.6 0 0 0 10.8 10.8Z" /></svg>`;
const SUN_ICON = `<svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>`;

/**
 * 在顶栏末尾放一个明暗切换按钮。
 *
 * 图标画的是「点下去会得到什么」：浅色时显示月亮，深色时显示太阳——和 VitePress 的切换器一致。
 * 无障碍名称跟着变，读屏念出来的是动作而不是图标。
 */
export function mountThemeToggle(host: Element | null): HTMLButtonElement | null {
  if (!host) return null;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'theme-toggle';
  button.innerHTML = `${MOON_ICON}${SUN_ICON}`;

  const sync = (state: ThemeState): void => {
    button.dataset.dark = String(state.dark);
    const label = state.dark ? '切换到浅色主题' : '切换到深色主题';
    button.title = label;
    button.setAttribute('aria-label', label);
  };
  sync(themeState());
  onThemeChange(sync);

  button.addEventListener('click', () => toggleTheme());
  host.append(button);
  return button;
}
