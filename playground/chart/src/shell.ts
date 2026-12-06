import {charts} from './registry';

import type {ChartGroup} from './types';

const GROUP_ORDER: readonly ChartGroup[] = ['基础标记', '组合与统计'];

/**
 * 顶栏：品牌 + 两个区域 + 右侧单页入口。
 *
 * 这段结构一共出现在三处：这里、`playground/index.html`、`playground/basic/index.html`。
 * 三处都是静态的，改导航得一起改；图编辑器那页（`basic/editor.html`）是独立应用，用自己的顶栏。
 */
function topbarHtml(): string {
  return `
    <header class="topbar">
      <a class="brand" href="../">Rendx<span class="brand-tag">Playground</span></a>
      <nav class="topnav">
        <a href="../basic/">基础示例</a>
        <a href="./" aria-current="page">图表示例</a>
      </nav>
      <div class="topbar-end"><a class="topbar-link" href="../basic/editor.html">图编辑器 →</a></div>
    </header>`;
}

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
    <aside class="sidebar">
      <a class="nav-index${activeId === null ? ' active' : ''}" href="./">全部示例</a>
      ${navHtml(activeId)}
    </aside>`;
}

/**
 * 顶栏 + 侧栏 + 一个空的 main。
 *
 * 侧栏由注册表生成，所以「一页一图」不需要在 8 个 HTML 里各抄一份导航：
 * 页面只声明自己是谁（`<body data-chart="bar">`），壳子统一渲染。
 */
export function mountShell(activeId: string | null): HTMLElement {
  const root = document.getElementById('app');
  if (!root) throw new Error('页面缺少 #app');
  root.innerHTML = `${topbarHtml()}<div class="layout">${sidebarHtml(activeId)}<main id="main"></main></div>`;
  const main = document.getElementById('main');
  if (!main) throw new Error('侧栏渲染后找不到 #main');
  return main;
}
