import { createBrowserConfig } from './vitest.browser.config.ts';

/**
 * 真实后端基准：`pnpm bench:real`。
 * Vitest 的 bench 模式不支持浏览器，基准写成普通用例并手工计时。
 * 堆采样依赖 Chromium 的 CDP，会主动触发 GC，逐文件执行避免干扰整帧计时。
 */
export default createBrowserConfig('chromium', {
  fileParallelism: false,
  include: ['bench/real/**/*.real.ts'],
});
