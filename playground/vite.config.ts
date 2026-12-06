import {defineConfig} from 'vite';
import path from 'node:path';

// Vite 正在把配置加载器切到 native，`__dirname` 在那套加载器里不可用，统一用 import.meta.dirname
const src = (name: string) => path.resolve(import.meta.dirname, '../packages', name, 'src/main.ts');

export default defineConfig({
  base: process.env.GITHUB_PAGES ? '/rendx/playground/' : '/',
  resolve: {
    alias: {
      'rendx-engine': src('engine'),
      'rendx-canvas': src('canvas'),
      'rendx-svg': src('svg'),
      'rendx-shape': src('shape'),
      'rendx-path': src('path'),
      'rendx-bounding': src('bounding'),
      'rendx-ease': src('ease'),
      'rendx-curve': src('curve'),
      'rendx-interpolate': src('interpolate'),
      'rendx-core': src('core'),
      'rendx-gradient': src('gradient'),
      'rendx-dom': src('dom'),
      'rendx-graph-plugin': src('graph-plugin'),
      'rendx-selection-plugin': src('selection-plugin'),
      'rendx-drag-plugin': src('drag-plugin'),
      'rendx-connect-plugin': src('connect-plugin'),
      'rendx-history-plugin': src('history-plugin'),
      'rendx-grid-plugin': src('grid-plugin'),
      'rendx-minimap-plugin': src('minimap-plugin'),
      'rendx-zoom-plugin': src('zoom-plugin'),
      'rendx-chart-plugin': src('chart-plugin'),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        editor: path.resolve(import.meta.dirname, 'editor.html'),
        chart: path.resolve(import.meta.dirname, 'chart.html'),
      },
    },
  },
  server: {
    port: 5174,
  },
});
