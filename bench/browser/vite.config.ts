import path from 'node:path';

// 扩展名不能省：native 配置加载器走 Node ESM，裸路径会 ERR_MODULE_NOT_FOUND
import { workspaceAliases } from '../../scripts/vite-aliases.ts';

/**
 * 浏览器性能页的独立构建。
 *
 * 单独一份配置、单独一个 root：示例页（`playground`）和测量页不该共用一套构建，
 * 否则又会回到「一个页面既演示又计时」的老路上。
 * 产物落在 `bench/browser/dist`（已被 `dist/` 规则忽略）。
 *
 * 这里导出裸对象而不是 `defineConfig(...)`：`vite` 只是 playground 的依赖、没提到根，
 * 从 `bench/browser` 解析不到它。vite 接受裸对象，`defineConfig` 本来也只是类型糖。
 */
const root = import.meta.dirname;

export default {
  root,
  base: './',
  resolve: { alias: workspaceAliases(path.resolve(root, '../..')) },
  build: { outDir: path.resolve(root, 'dist'), emptyOutDir: true },
  server: { port: 5175 },
};
