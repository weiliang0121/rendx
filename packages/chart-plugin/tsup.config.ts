import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  external: [/^@weiliang0121\/rendx-/],
  esbuildOptions(options, { format }) {
    options.charset = 'utf8';
    options.minifySyntax = true;
    options.minifyIdentifiers = true;
    options.minifyWhitespace = format === 'cjs';
    // 保留纯调用注解。分离 ES2020 私有字段生成的顶层赋值，让使用方能移除整块渲染代码。
    // 只对 ESM 分块，公开入口和类型声明仍然只有 main。
    if (format === 'esm') {
      options.entryPoints = { main: 'src/main.ts', render: 'src/static/index.ts', request: 'src/spec/request.ts', marks: 'src/mark/index.ts', transforms: 'src/transform/index.ts' };
    }
  },
});
