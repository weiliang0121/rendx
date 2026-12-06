import fs from 'node:fs';
import path from 'node:path';

import {defineConfig} from 'vite';

import {workspaceAliases} from '../scripts/vite-aliases';

// Vite 正在把配置加载器切到 native，`__dirname` 在那套加载器里不可用，统一用 import.meta.dirname
const root = import.meta.dirname;

// chart/ 下每个 html 就是一个图表页：扫目录生成入口，加一张图不用回来改配置
const chartPages = fs
  .readdirSync(path.join(root, 'chart'))
  .filter(file => file.endsWith('.html'))
  .map(file => path.join(root, 'chart', file));

export default defineConfig({
  base: process.env.GITHUB_PAGES ? '/rendx/playground/' : '/',
  resolve: {alias: workspaceAliases(path.resolve(root, '..'))},
  build: {
    rollupOptions: {
      input: {
        // 两个目录各一套：basic 是引擎 demo + 图编辑器，chart 是一页一张图；根上只放入口页
        home: path.resolve(root, 'index.html'),
        basic: path.resolve(root, 'basic/index.html'),
        editor: path.resolve(root, 'basic/editor.html'),
        ...Object.fromEntries(
          chartPages.map(page => [
            path
              .relative(root, page)
              .replace(/\.html$/, '')
              .replace(/\//g, '-'),
            page,
          ]),
        ),
      },
    },
  },
  server: {
    port: 5174,
  },
});
