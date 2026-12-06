import {defineConfig} from 'vite';
import path from 'node:path';

import {workspaceAliases} from '../scripts/vite-aliases';

// Vite 正在把配置加载器切到 native，`__dirname` 在那套加载器里不可用，统一用 import.meta.dirname
const root = import.meta.dirname;

export default defineConfig({
  base: process.env.GITHUB_PAGES ? '/rendx/playground/' : '/',
  resolve: {alias: workspaceAliases(path.resolve(root, '..'))},
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(root, 'index.html'),
        editor: path.resolve(root, 'editor.html'),
        chart: path.resolve(root, 'chart.html'),
      },
    },
  },
  server: {
    port: 5174,
  },
});
