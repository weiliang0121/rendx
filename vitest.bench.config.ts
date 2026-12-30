import { defineConfig } from 'vitest/config';

import { workspaceAliases } from './scripts/vite-aliases.ts';

/**
 * 基准专用配置：`pnpm bench`（= `vitest bench --config vitest.bench.config.ts`）。
 *
 * 和 vitest.config.ts 分开，让 `pnpm test` 只跑单元测试、
 * `pnpm bench` 只跑基准，互不拖慢。
 */
export default defineConfig({
  // 与 vitest.config.ts 同一条规矩：基准量的是源码，不是上一次构建的产物
  resolve: { alias: workspaceAliases(import.meta.dirname) },
  test: {
    environment: 'happy-dom',
    // 终端和自动化环境均输出基准表。
    reporters: ['default'],
    include: ['bench/**/*.bench.ts'],
    benchmark: {
      enabled: true,
      // vitest 的模块运行器会包一层导出 getter，高频调用（如 Node.create）时
      // 会刷警告；这类开销对所有用例一致，不影响横向比较，这里静音。
      suppressExportGetterWarnings: true,
    },
  },
});
