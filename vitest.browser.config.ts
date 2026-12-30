import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

import { workspaceAliases } from './scripts/vite-aliases.ts';

import type { TestUserConfig } from 'vitest/config';

const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;

/** 真实后端基准固定使用 Chromium，只有像素测试读取 RENDX_BROWSER。 */
export function createBrowserConfig(target: string, test: Pick<TestUserConfig, 'include' | 'fileParallelism'>) {
  const browsers = BROWSERS.filter((browser) => target === 'all' || target === browser);
  if (!browsers.length) throw new Error(`Invalid RENDX_BROWSER=${JSON.stringify(target)}. Expected ${BROWSERS.join(', ')} or all.`);

  return defineConfig({
    resolve: { alias: workspaceAliases(import.meta.dirname) },
    test: {
      ...test,
      browser: {
        enabled: true,
        headless: true,
        provider: playwright(),
        instances: browsers.map((browser) => ({ browser })),
        screenshotFailures: false,
      },
    },
  });
}

// 在真实浏览器中读取 Canvas 像素或光栅化后的 SVG。默认只运行 Chromium。
export default defineConfig(() => createBrowserConfig(process.env.RENDX_BROWSER ?? 'chromium', { include: ['pixel/**/*.pixel.test.ts'] }));
