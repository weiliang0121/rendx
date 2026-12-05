import {defineConfig} from 'vitest/config';

/**
 * 基准专用配置：`pnpm bench`（= `vitest bench --config vitest.bench.config.ts`）。
 *
 * 和 vitest.config.ts 分开，让 `pnpm test` 只跑单元测试、
 * `pnpm bench` 只跑基准，互不拖慢。
 */
export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['bench/**/*.bench.ts'],
    benchmark: {
      enabled: true,
      // vitest 的模块运行器会包一层导出 getter，高频调用（如 Node.create）时
      // 会刷警告；这类开销对所有用例一致，不影响横向比较，这里静音。
      suppressExportGetterWarnings: true,
    },
  },
});
