import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    // playground 的公共代码（主题、执行器这类和页面无关的逻辑）也有用例：它不在 packages/ 下，单独给一条 include
    include: ['packages/*/tests/**/*.test.ts', 'playground/shared/tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // 所有包的源码都计入。只统计 engine 时，chart / shape 这些真正的薄弱点根本不进报告——
      // 覆盖率数字很好看，但它统计的不是你在开发的那部分。
      include: ['packages/*/src/**/*.ts'],
      // 纯类型 / 纯入口重导出：没有可执行分支，计进去只会稀释数字
      exclude: ['**/*.d.ts', 'packages/*/src/main.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
      // 下限取的是「当前实测值再让开几个点」，作用是拦住“大块代码没测就合进来”，
      // 不是把数字抬到好看。按包看薄弱面用 `node scripts/coverage-by-package.mjs`。
      thresholds: {lines: 80, statements: 78, functions: 78, branches: 68},
    },
  },
});
