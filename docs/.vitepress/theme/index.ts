import { h } from 'vue';
// style.css 指定了系统字体，省去默认主题的 Inter 字体文件和首屏预载。
import DefaultTheme from 'vitepress/theme-without-fonts';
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
