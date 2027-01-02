import { mountThemeToggle } from '../theme';

import type { SectionKey } from './types';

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
  key: SectionKey;
  name: string;
  /** 目录相对 playground/ 的路径 */
  dir: string;
}

const NAV: readonly SectionNav[] = [
  { key: 'basic', name: '基础示例', dir: 'basic' },
  { key: 'chart', name: '图表示例', dir: 'chart' },
  { key: 'palette', name: '色卡', dir: 'palette' },
];

function navOf(section: SectionKey): { links: { key: SectionKey; href: string }[]; editor: string } {
  return {
    links: NAV.map((item) => ({ key: item.key, href: item.key === section ? './' : `../${item.dir}/` })),
    editor: section === 'basic' ? './editor.html' : '../basic/editor.html',
  };
}

function topbarHtml(section: SectionKey): string {
  const { links, editor } = navOf(section);
  const items = links
    .map((link) => {
      const current = link.key === section ? ' aria-current="page"' : '';
      const name = NAV.find((item) => item.key === link.key)!.name;
      return `<a href="${link.href}"${current}>${name}</a>`;
    })
    .join('\n        ');
  return `
    <header class="topbar">
      <a class="brand" href="../">Rendx<span class="brand-tag">Playground</span></a>
      <nav class="topnav">
        ${items}
        <a href="../agent/">Agent</a>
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
  // 画布底的取色按节分：chart 跟主题走，basic 一直是白纸（见 base.css 的 #canvas-container）
  document.body.dataset.section = section;
  const main = document.getElementById('main');
  if (!main) throw new Error('渲染顶栏后找不到 #main');
  return main;
}
