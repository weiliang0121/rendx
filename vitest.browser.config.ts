import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

import { workspaceAliases } from './scripts/vite-aliases.ts';

/**
 * 像素测试专用配置：`pnpm test:pixel`。
 *
 * 单元测试跑在 happy-dom 里，那里没有 Canvas 上下文，所有用例都把渲染器 mock 掉了——
 * 「调用了 draw」能测，「画出来对不对」测不到。这一套在真实 Chromium 里跑，
 * 断言的是位图上某个点的颜色：Canvas 直接 getImageData，SVG 先光栅化再取。
 *
 * 不用整图截图比对：字体与抗锯齿随平台变，golden 图换台机器就红。取点断言只看
 * 「这里该有颜色 / 该没有」，结论与平台无关。
 */
export default defineConfig({
  resolve: { alias: workspaceAliases(import.meta.dirname) },
  test: {
    include: ['pixel/**/*.pixel.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
      screenshotFailures: false,
    },
  },
});
