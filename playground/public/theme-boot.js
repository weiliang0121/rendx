/*
 * 明暗主题的「首帧」脚本：同步执行，必须放在 <head> 里，而且不能是 module。
 *
 * module 要等文档解析完才跑，深色页面上会先白闪一下——每次翻示例都是整页刷新，那一下就看得见。
 * 所以整个 playground 只有这一个经典脚本：它在 public/ 里，Vite 原样拷到产物根目录，
 * 浏览器按 <script src> 同步取它（Vite 只打包 module 脚本，写在 src/ 里的普通脚本构建后会指向不存在的路径）。
 *
 * 它只做一件事：按 docs 站点那套规则定下 <html class="dark">。
 *   - 键名就是 VitePress 的 APPEARANCE_KEY（'vitepress-theme-appearance'），同站点下两边互认，
 *     在 docs 里点过浅色，进来 playground 也是浅色；
 *   - 值是 'light' | 'dark' | 'auto'；
 *   - 什么都没存过时用 docs 的默认值——docs 配的是 `appearance: 'dark'`，所以这里也是深色。
 *
 * 其余逻辑在 shared/src/theme.ts：它读这个文件挂到 window 上的结果，不再自己解析一遍，
 * 键名与默认值只有这一份（shared/tests/theme.test.ts 盯着两边不许各写一套）。
 */
(function () {
  var KEY = 'vitepress-theme-appearance';
  var FALLBACK = 'dark';

  var stored = null;
  try {
    stored = window.localStorage.getItem(KEY);
  } catch {
    // 隐私模式 / 禁用 storage：当成没存过，页面照样能看
  }

  var appearance = stored === 'light' || stored === 'dark' || stored === 'auto' ? stored : FALLBACK;
  var systemDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var dark = appearance === 'auto' ? Boolean(systemDark) : appearance === 'dark';

  document.documentElement.classList.toggle('dark', dark);
  // color-scheme 决定原生控件（滚动条、输入框、选区）用哪一档，光有 class 不够
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';

  window.__rendxAppearance = { key: KEY, appearance: appearance, dark: dark };
})();
