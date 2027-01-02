import path from 'node:path';

import { defineConfig } from 'vite';

// 扩展名不能省：native 配置加载器走 Node ESM，裸路径会 ERR_MODULE_NOT_FOUND（只有 bundle 加载器替你补）
import { workspaceAliases } from '../scripts/vite-aliases.ts';
import { agentPlugin } from './agent/server/plugin.ts';
import { publicEntries } from './entries.ts';

// Vite 正在把配置加载器切到 native，`__dirname` 在那套加载器里不可用，统一用 import.meta.dirname
const root = import.meta.dirname;

export default defineConfig({
  plugins: [agentPlugin()],
  base: process.env.GITHUB_PAGES ? '/rendx/playground/' : '/',
  resolve: { alias: workspaceAliases(path.resolve(root, '..')) },
  optimizeDeps: { exclude: ['@mermaid-js/core', '@mermaid-js/diagram-flowchart', '@mermaid-js/diagram-sequence'] },
  build: {
    rollupOptions: {
      input: Object.fromEntries(Object.entries(publicEntries).map(([name, file]) => [name, path.resolve(root, file)])),
    },
  },
  server: {
    port: 5174,
  },
});
