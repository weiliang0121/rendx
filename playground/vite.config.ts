import path from 'node:path';

import {defineConfig} from 'vite';

import {workspaceAliases} from '../scripts/vite-aliases';

// Vite 正在把配置加载器切到 native，`__dirname` 在那套加载器里不可用，统一用 import.meta.dirname
const root = import.meta.dirname;

export default defineConfig({
  base: process.env.GITHUB_PAGES ? '/rendx/playground/' : '/',
  resolve: {alias: workspaceAliases(path.resolve(root, '..'))},
  build: {
    rollupOptions: {
      input: {
        // 两节结构一致：每节一个目录页 + 一个用例页（?id= 决定看哪条），外加图编辑器与入口页。
        // 用例页只有一份，所以加示例不用再回来改这里——之前的「一图一个 html」已经删掉了。
        home: path.resolve(root, 'index.html'),
        basic: path.resolve(root, 'basic/index.html'),
        basicExample: path.resolve(root, 'basic/example.html'),
        editor: path.resolve(root, 'basic/editor.html'),
        chart: path.resolve(root, 'chart/index.html'),
        chartExample: path.resolve(root, 'chart/example.html'),
      },
    },
  },
  server: {
    port: 5174,
  },
});
