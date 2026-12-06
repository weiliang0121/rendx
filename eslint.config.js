import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(js.configs.recommended, ...tseslint.configs.recommended, {
  // `playground/*/src/demos|charts/**` 是「给浏览器执行的源码字符串」，不是项目模块：
  // 里面的 `container` / `__rendx_engine__` 都是运行时注入的，顶层还可能有 return
  ignores: ['**/dist/**', '**/types/**', '**/node_modules/**', 'playground/basic/src/demos/**', 'playground/chart/src/charts/**'],
});
