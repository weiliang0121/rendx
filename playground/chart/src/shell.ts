import {charts} from './registry';

import type {ChartGroup} from './types';

const GROUP_ORDER: readonly ChartGroup[] = ['基础标记', '组合与统计'];

function navHtml(activeId: string | null): string {
  return GROUP_ORDER.map(group => {
    const items = charts.filter(demo => demo.group === group);
    if (items.length === 0) return '';
    const links = items.map(demo => `<li><a href="./${demo.id}.html"${demo.id === activeId ? ' class="active"' : ''}>${demo.title}</a></li>`).join('');
    return `<p class="nav-group">${group}</p><ul class="nav-list">${links}</ul>`;
  }).join('');
}

function sidebarHtml(activeId: string | null): string {
  return `
    <aside id="sidebar">
      <div class="sidebar-header"><h1>Rendx</h1><span class="badge">图表</span></div>
      <a class="nav-index${activeId === null ? ' active' : ''}" href="./">全部示例</a>
      ${navHtml(activeId)}
      <div class="sidebar-links">
        <a class="side-link" href="../basic/">← 基础示例</a>
        <a class="side-link" href="../basic/editor.html">图编辑器 →</a>
      </div>
    </aside>`;
}

/**
 * 侧栏 + 一个空的 main。
 *
 * 侧栏由注册表生成，所以「一页一图」不需要在 8 个 HTML 里各抄一份导航：
 * 页面只声明自己是谁（`<body data-chart="bar">`），壳子统一渲染。
 */
export function mountShell(activeId: string | null): HTMLElement {
  const root = document.getElementById('app');
  if (!root) throw new Error('页面缺少 #app');
  root.innerHTML = `${sidebarHtml(activeId)}<main id="main"></main>`;
  const main = document.getElementById('main');
  if (!main) throw new Error('侧栏渲染后找不到 #main');
  return main;
}
