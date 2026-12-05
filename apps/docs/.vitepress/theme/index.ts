import {h} from 'vue';
import DefaultTheme from 'vitepress/theme';
import HomeScene from './HomeScene.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'home-hero-info-before': () => h('p', {class: 'home-eyebrow'}, 'SCENE GRAPH · TWO BACKENDS · PLUGINS'),
      // 示意图占据英雄区容器里的右格：VitePress 用 home-hero-image 槽位渲染它。
      'home-hero-image': () => h(HomeScene),
    });
  },
};
