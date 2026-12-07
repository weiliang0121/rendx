import {defineConfig} from 'vitepress';

// 侧栏分组在多个入口复用：指南、参考和性能页看到的是同一套结构。
const readingGroup = {
  text: '起点',
  items: [
    {text: '为什么是 Rendx', link: '/guide/why-rendx'},
    {text: '教程：从一次拖拽开始', link: '/guide/getting-started'},
    {text: '核心概念：一次操作的路径', link: '/guide/concepts'},
  ],
};
const pluginGroup = {
  text: '插件',
  items: [
    {text: '插件的作用边界', link: '/guide/plugins/'},
    {text: '覆盖层节点：复用与显隐', link: '/guide/overlay-nodes'},
    {text: 'Graph：元素与依赖', link: '/guide/plugins/graph'},
    {text: 'Selection：选中与框选', link: '/guide/plugins/selection'},
    {text: 'Drag：移动与约束', link: '/guide/plugins/drag'},
    {text: 'Connect：端口连线', link: '/guide/plugins/connect'},
    {text: 'Grid：点阵背景', link: '/guide/plugins/grid'},
    {text: 'History：快照撤销', link: '/guide/plugins/history'},
    {text: 'Minimap：缩略导航', link: '/guide/plugins/minimap'},
    {text: 'Zoom：缩放与平移', link: '/guide/plugins/zoom'},
  ],
};
const engineeringGroup = {
  text: '工程',
  items: [
    {text: '本地开发', link: '/guide/development'},
    {text: '性能基准', link: '/benchmarks'},
    {text: '路线图', link: '/roadmap'},
  ],
};
const exampleGroup = {
  text: '示例',
  items: [
    {text: 'Playground', link: '/playground'},
    {text: '图编辑器', link: '/graph-editor'},
  ],
};
const apiGroup = {
  text: 'API 参考',
  items: [
    {text: 'App', link: '/api/engine'},
    {text: 'Scene、Layer 与 Node', link: '/api/scene'},
    {text: 'Shapes', link: '/api/shapes'},
    {text: 'Transforms 与动画', link: '/api/transforms'},
    {text: 'Events', link: '/api/events'},
    {text: 'InteractionManager', link: '/api/interaction'},
    {text: 'Serialization', link: '/api/serialization'},
    {text: 'Plugin', link: '/api/plugin'},
  ],
};
const packagesGroup = {
  text: '包参考',
  items: [
    {text: '@weiliang0121/rendx-core', link: '/packages/core'},
    {text: '@weiliang0121/rendx-bounding', link: '/packages/bounding'},
    {text: '@weiliang0121/rendx-path', link: '/packages/path'},
    {text: '@weiliang0121/rendx-shape', link: '/packages/shape'},
    {text: '@weiliang0121/rendx-ease', link: '/packages/ease'},
    {text: '@weiliang0121/rendx-curve', link: '/packages/curve'},
    {text: '@weiliang0121/rendx-interpolate', link: '/packages/interpolate'},
    {text: '@weiliang0121/rendx-canvas', link: '/packages/canvas'},
    {text: '@weiliang0121/rendx-svg', link: '/packages/svg'},
    {text: '@weiliang0121/rendx-gradient', link: '/packages/gradient'},
    {text: '@weiliang0121/rendx-dom', link: '/packages/dom'},
  ],
};
const pluginPackagesGroup = {
  text: '插件包',
  items: [
    {text: '@weiliang0121/rendx-graph-plugin', link: '/packages/graph-plugin'},
    {text: '@weiliang0121/rendx-grid-plugin', link: '/packages/grid-plugin'},
    {text: '@weiliang0121/rendx-history-plugin', link: '/packages/history-plugin'},
    {text: '@weiliang0121/rendx-minimap-plugin', link: '/packages/minimap-plugin'},
    {text: '@weiliang0121/rendx-selection-plugin', link: '/packages/selection-plugin'},
    {text: '@weiliang0121/rendx-drag-plugin', link: '/packages/drag-plugin'},
    {text: '@weiliang0121/rendx-connect-plugin', link: '/packages/connect-plugin'},
    {text: '@weiliang0121/rendx-zoom-plugin', link: '/packages/zoom-plugin'},
  ],
};
const chartGroup = {
  text: '图表层',
  items: [
    {text: '架构与接口', link: '/chart/architecture'},
    {text: '自定义 mark 与 guide', link: '/chart/custom'},
    {text: '插件边界矩阵', link: '/chart/boundaries'},
    {text: '色卡与配色', link: '/chart/palette'},
  ],
};

// 站点默认发布在 GitHub Pages 的 /rendx/ 下；本地预览可用 RENDX_DOCS_BASE=/ 覆盖。
const base = (process.env.RENDX_DOCS_BASE ?? '/rendx/').replace(/\/?$/, '/');

export default defineConfig({
  title: 'Rendx',
  description: 'Canvas 2D 场景图引擎：可组合的节点、渲染与交互。',
  lang: 'zh-CN',
  appearance: 'dark',
  base,

  ignoreDeadLinks: false,

  themeConfig: {
    nav: [
      {text: '为什么是 Rendx', link: '/guide/why-rendx'},
      {text: '教程', link: '/guide/getting-started'},
      {text: '插件', link: '/guide/plugins/'},
      {text: '参考', link: '/api/engine'},
      {
        text: '示例',
        items: [
          {text: 'Playground', link: '/playground'},
          {text: '图编辑器', link: '/graph-editor'},
          {text: '性能基准', link: '/benchmarks'},
        ],
      },
    ],

    sidebar: {
      '/guide/': [readingGroup, pluginGroup, engineeringGroup],
      '/api/': [apiGroup],
      '/packages/': [packagesGroup, pluginPackagesGroup],
      '/chart/': [chartGroup, engineeringGroup],
      '/benchmarks': [engineeringGroup],
      '/roadmap': [engineeringGroup],
      '/playground': [exampleGroup, engineeringGroup],
      '/graph-editor': [exampleGroup, engineeringGroup],
    },

    socialLinks: [{icon: 'github', link: 'https://github.com/weiliang0121/rendx'}],

    search: {provider: 'local'},
    outline: {level: [2, 3], label: '本页目录'},
    docFooter: {prev: '上一篇', next: '下一篇'},
    sidebarMenuLabel: '目录',
    returnToTopLabel: '返回顶部',
    darkModeSwitchLabel: '切换主题',
    lightModeSwitchTitle: '切换浅色',
    darkModeSwitchTitle: '切换深色',
  },

  markdown: {
    theme: {light: 'github-light', dark: 'github-dark-default'},
    codeCopyButtonTitle: '复制代码',
  },
});
