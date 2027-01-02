import path from 'node:path';

import { defineConfig } from 'vite';

// 扩展名不能省：native 配置加载器走 Node ESM，裸路径会 ERR_MODULE_NOT_FOUND（只有 bundle 加载器替你补）
import { workspaceAliases } from '../scripts/vite-aliases.ts';
import { agentPlugin } from './agent/server/plugin.ts';

// Vite 正在把配置加载器切到 native，`__dirname` 在那套加载器里不可用，统一用 import.meta.dirname
const root = import.meta.dirname;

export default defineConfig({
  plugins: [agentPlugin()],
  base: process.env.GITHUB_PAGES ? '/rendx/playground/' : '/',
  resolve: { alias: workspaceAliases(path.resolve(root, '..')) },
  optimizeDeps: { exclude: ['@mermaid-js/core', '@mermaid-js/diagram-flowchart', '@mermaid-js/diagram-sequence'] },
  build: {
    rollupOptions: {
      input: {
        // 两节结构一致：每节一个目录页 + 一个用例页（?id= 决定看哪条），外加图编辑器与入口页。
        // 用例页只有一份，所以加示例不用再回来改这里——之前的「一图一个 html」已经删掉了。
        home: path.resolve(root, 'index.html'),
        agent: path.resolve(root, 'agent/index.html'),
        agentReading: path.resolve(root, 'agent/reading.html'),
        agentAnnotations: path.resolve(root, 'agent/annotations.html'),
        agentHourly: path.resolve(root, 'agent/hourly.html'),
        agentBrief: path.resolve(root, 'agent/brief.html'),
        agentInsight: path.resolve(root, 'agent/insight.html'),
        agentBinding: path.resolve(root, 'agent/binding.html'),
        agentLive: path.resolve(root, 'agent/live.html'),
        agentViews: path.resolve(root, 'agent/views.html'),
        basic: path.resolve(root, 'basic/index.html'),
        basicExample: path.resolve(root, 'basic/example.html'),
        editor: path.resolve(root, 'basic/editor.html'),
        chart: path.resolve(root, 'chart/index.html'),
        chartExample: path.resolve(root, 'chart/example.html'),
        // 色卡只有目录页：它要比着看，不按「一条一页」
        palette: path.resolve(root, 'palette/index.html'),
      },
    },
  },
  server: {
    port: 5174,
  },
});
