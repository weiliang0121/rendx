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
      // 示意图占据英雄区容器里的右格：VitePress 用 home-hero-image 槽位渲染它。
      'home-hero-image': () => h(HomeScene),
    });
  },
} satisfies Theme;
