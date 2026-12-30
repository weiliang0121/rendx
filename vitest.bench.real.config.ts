import { defineConfig } from 'vitest/config';

import browserConfig from './vitest.browser.config.ts';

/**
 * 真实后端基准：`pnpm bench:real`。
 *
 * 与像素测试同一套浏览器环境（真实 Chromium），只是换一组文件。
 * vitest 的 bench 模式跑不了浏览器，所以基准写成普通用例、手工计时，结果逐行打印
 * （要 `--reporter=verbose` 才看得到 console 输出，脚本里已经带上）。
 *
 * 这里手工展开而不用 `mergeConfig`：它会把两边的 `include` 数组拼起来，像素用例也会跟着跑。
 */
export default defineConfig({
  ...browserConfig,
  test: {
    ...browserConfig.test,
    // 堆采样会主动触发 GC，避免干扰整帧计时。
    fileParallelism: false,
    include: ['bench/real/**/*.real.ts'],
  },
});
