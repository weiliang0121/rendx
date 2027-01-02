import { defineConfig } from 'vitepress';

import { agentDocsPlugin, agentPages, buildAgentDocs } from './agent.ts';
import { groupPage, nav, sidebar } from './navigation.ts';

// 站点默认发布在 GitHub Pages 的 /rendx/ 下；本地预览可用 RENDX_DOCS_BASE=/ 覆盖。
const base = (process.env.RENDX_DOCS_BASE ?? '/rendx/').replace(/\/?$/, '/');

export default defineConfig({
  title: 'Rendx',
  description: '面向浏览器的 2D 场景图引擎，支持 Canvas 2D、SVG、图编辑器插件与交互式图表。',
  lang: 'zh-CN',
  appearance: 'dark',
  base,
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: base + 'rendx.svg' }]],
  transformPageData(data) {
    groupPage(data);
    // 将备用格式交给页面管理，站内导航时 VitePress 会同步替换旧链接。
    const page = data.relativePath;
    const head = (data.frontmatter.head ??= []);
    if (page === 'index.md') head.push(['link', { rel: 'alternate', type: 'text/plain', title: 'Rendx Agent 文档索引', href: base + 'llms.txt' }]);
    else if (agentPages.has(page.replace(/\.md$/, ''))) head.push(['link', { rel: 'alternate', type: 'text/markdown', href: base + 'markdown/' + page }]);
  },
  transformHead({ head, page }) {
    if (page !== 'index.md') return;
    // 默认只演示粒子。VitePress 会预载本页所有动态组件，切换时再取另两份脚本。
    for (let i = head.length - 1; i >= 0; i--) {
      const [tag, attrs] = head[i];
      if (tag === 'link' && attrs.rel === 'modulepreload' && /\/(OrderChart|OrderFlow)\./.test(attrs.href)) head.splice(i, 1);
    }
  },
  buildEnd: buildAgentDocs,
  vite: { plugins: [agentDocsPlugin()] },

  // 侧栏常同时可见二十多个链接，等读者跳转时再下载目标页。
  router: { prefetchLinks: false },
  ignoreDeadLinks: false,

  themeConfig: {
    logo: '/rendx.svg',
    nav,
    sidebar,

    socialLinks: [{ icon: 'github', link: 'https://github.com/weiliang0121/rendx' }],

    search: { provider: 'local', options: { translations: { button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' } } } },
    outline: { level: 2, label: '本页目录' },
    docFooter: { prev: '上一篇', next: '下一篇' },
    sidebarMenuLabel: '章节',
    returnToTopLabel: '返回顶部',
    darkModeSwitchLabel: '切换主题',
    lightModeSwitchTitle: '切换浅色',
    darkModeSwitchTitle: '切换深色',
  },

  markdown: {
    theme: { light: 'github-light', dark: 'github-dark-default' },
    codeCopyButtonTitle: '复制代码',
    config(md) {
      // 本地搜索依赖标题末尾的锚点。复制按钮放在锚点前，以免整节内容并入上一个标题。
      md.core.ruler.push('rendx-section-copy', (state) => {
        let section = 0;
        for (const [index, token] of state.tokens.entries()) {
          if (token.type !== 'heading_open' || token.tag !== 'h2') continue;
          const children = state.tokens[index + 1]?.children;
          if (!children) continue;
          const anchor = children.findIndex((child) => child.attrGet('class') === 'header-anchor');
          const copy = new state.Token('html_inline', '', 0);
          copy.content = `<DocCopy :section="${section++}" />`;
          children.splice(anchor < 0 ? children.length : anchor, 0, copy);
        }
      });

      const defaultFence = md.renderer.rules.fence!;
      md.renderer.rules.fence = (tokens, index, options, env, renderer) => {
        const token = tokens[index];
        const info = token.info.trim();
        if (info !== 'mermaid' && info !== 'mermaid architecture') return defaultFence(tokens, index, options, env, renderer);

        const source = md.utils.escapeHtml(JSON.stringify(token.content));
        const kind = info === 'mermaid architecture' ? ' kind="architecture"' : '';
        return `<RendxDiagram :source="${source}"${kind} />\n`;
      };
    },
  },
});
