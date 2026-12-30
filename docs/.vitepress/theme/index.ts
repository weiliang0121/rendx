import { h } from 'vue';
import DefaultTheme from 'vitepress/theme';
import HomeScene from './HomeScene.vue';
import RendxDiagram from './RendxDiagram.vue';

import type { Theme } from 'vitepress';
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('RendxDiagram', RendxDiagram);
  },
  Layout() {
    return h(DefaultTheme.Layout, null, {
      // 首页保留场景动画，文档中的 Mermaid 围栏由 RendxDiagram 绘制。
      'home-hero-image': () => h(HomeScene),
    });
  },
} satisfies Theme;
