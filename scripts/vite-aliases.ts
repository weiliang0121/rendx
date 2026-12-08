import path from 'node:path';

/**
 * rendx 各包的源码入口，供仓库里的 vite 配置共用，免得三份 alias 各写各的。
 *
 * 消费者：`playground`（示例页）、`bench/browser`（浏览器性能页）、`.local/lab`（本地实验页）。
 * 一律指向 `packages/<name>/src/main.ts` 而不是 dist —— 改完源码刷新就生效。
 */
const PACKAGE_NAMES = [
  'engine',
  'canvas',
  'svg',
  'shape',
  'path',
  'bounding',
  'ease',
  'curve',
  'interpolate',
  'core',
  'gradient',
  'dom',
  'graph-plugin',
  'selection-plugin',
  'drag-plugin',
  'connect-plugin',
  'history-plugin',
  'grid-plugin',
  'minimap-plugin',
  'zoom-plugin',
  'chart-plugin',
  'diagram',
  'mini-chart',
] as const;

/** 以仓库根为基准，返回 `@weiliang0121/rendx-*` → 源码入口 的 alias 表。 */
export function workspaceAliases(repoRoot: string): Record<string, string> {
  return Object.fromEntries(PACKAGE_NAMES.map(name => [`@weiliang0121/rendx-${name}`, path.resolve(repoRoot, 'packages', name, 'src/main.ts')]));
}
