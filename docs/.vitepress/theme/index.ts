import { h } from 'vue';
import { withBase } from 'vitepress';
import DocBar from './DocBar.vue';
import DocCopy from './DocCopy.vue';
import DefaultTheme from 'vitepress/theme-without-fonts';
import RendxDiagram from './RendxDiagram.vue';

import type { Theme } from 'vitepress';
import './style.css';

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'doc-before': () => h(DocBar),
      'sidebar-nav-after': () => h('a', { class: 'agent-index', href: withBase('/llms.txt'), target: '_blank', rel: 'noopener' }, 'llms.txt ↗'),
    });
  },
  enhanceApp({ app }) {
    app.component('RendxDiagram', RendxDiagram);
    app.component('DocCopy', DocCopy);
  },
} satisfies Theme;
