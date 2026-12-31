import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  splitting: false,
  external: [/^@weiliang0121\/rendx-/],
  esbuildOptions(options, { format }) {
    options.minifySyntax = true;
    options.minifyIdentifiers = true;
    options.minifyWhitespace = format === 'cjs';
  },
});
