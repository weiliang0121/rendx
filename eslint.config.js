import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // `playground/*/src/demos|charts/**` 是「给浏览器执行的源码字符串」，不是项目模块：
    // 里面的 `container` / `__rendx_engine__` 都是运行时注入的，顶层还可能有 return
    ignores: ['**/dist/**', '**/types/**', '**/node_modules/**', 'playground/basic/src/demos/**', 'playground/chart/src/charts/**'],
  },
  {
    // public/ 下是原样拷进产物的经典脚本（theme-boot.js）：它是 .js，拿不到 TypeScript 那套
    // 「no-undef 关掉」的豁免（eslint-recommended 只对 .ts 生效），所以浏览器全局得显式给出。
    files: ['playground/public/**/*.js'],
    languageOptions: {
      globals: { window: 'readonly', document: 'readonly' },
    },
  },
);
