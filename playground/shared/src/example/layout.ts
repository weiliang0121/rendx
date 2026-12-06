import {mountThemeToggle} from '../theme';

import type {SectionKey} from './types';

/**
 * 页面外壳：顶栏 + 一个空的 main。
 *
 * 两节的目录页与用例页都是同目录下的文件，所以相对路径只取决于「哪一节」，
 * 不取决于「哪个文件」——顶栏只在这里生成一次，不再往每个 HTML 里抄一遍。
 *
 * 顶栏只回答「我在哪一节」，页内导航交给目录页（用例页有面包屑和上一/下一）。
 * 之前用例页左侧那条列表已经去掉：它和目录页是两张同义的导航，还占掉 216px 的画布宽度。
 */
interface SectionNav {
  name: string;
  href: string;
}

const NAV: Record<SectionKey, SectionNav> = {
  basic: {name: '基础示例', href: './'},
  chart: {name: '图表示例', href: './'},
};

function navOf(section: SectionKey): {links: {key: SectionKey; href: string}[]; editor: string} {
  if (section === 'basic') {
    return {
      links: [
        {key: 'basic', href: './'},
        {key: 'chart', href: '../chart/'},
      ],
      editor: './editor.html',
    };
  }
  return {
    links: [
      {key: 'basic', href: '../basic/'},
      {key: 'chart', href: './'},
    ],
    editor: '../basic/editor.html',
  };
}

function topbarHtml(section: SectionKey): string {
  const {links, editor} = navOf(section);
  const items = links
    .map(link => {
      const current = link.key === section ? ' aria-current="page"' : '';
      return `<a href="${link.href}"${current}>${NAV[link.key].name}</a>`;
    })
    .join('\n        ');
  return `
    <header class="topbar">
      <a class="brand" href="../">Rendx<span class="brand-tag">Playground</span></a>
      <nav class="topnav">
        ${items}
      </nav>
      <div class="topbar-end"><a class="topbar-link" href="${editor}">图编辑器 →</a></div>
    </header>`;
}

export function mountShell(section: SectionKey): HTMLElement {
  const root = document.getElementById('app');
  if (!root) throw new Error('页面缺少 #app');
  root.innerHTML = `${topbarHtml(section)}<main id="main"></main>`;
  // 明暗切换放在顶栏末尾（和 docs 导航栏里的位置一致）。按钮由 theme.ts 生成，图标不在这里再抄一份
  mountThemeToggle(document.querySelector('.topbar-end'));
  // #hint 在 CSS 里靠 data-ready 关掉：脚本没跑起来（file:// 打开、模块 404）时它才会露出来
  document.body.dataset.ready = '1';
  const main = document.getElementById('main');
  if (!main) throw new Error('渲染顶栏后找不到 #main');
  return main;
}
