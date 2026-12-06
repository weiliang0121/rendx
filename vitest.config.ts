import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    // playground 的公共代码（主题、执行器这类和页面无关的逻辑）也有用例：它不在 packages/ 下，单独给一条 include
    include: ['packages/*/tests/**/*.test.ts', 'playground/shared/tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/engine/src/**/*.ts'],
    },
  },
});
