import { defineConfig } from 'vitepress';

const readingGroup = {
  text: '引擎入门',
  items: [
    { text: '选择绘制入口', link: '/guide/why-rendx' },
    { text: '快速开始', link: '/guide/getting-started' },
    { text: '场景图、坐标与帧', link: '/guide/concepts' },
    { text: '表格行内图', link: '/packages/mini-chart' },
    { text: 'Mermaid 配图', link: '/guide/mermaid' },
  ],
};
const pluginGroup = {
  text: '交互图编辑器',
  items: [
    { text: '插件总览', link: '/guide/plugins/' },
    { text: '构建交互图编辑器', link: '/guide/interactive-editor' },
    { text: 'Graph：元素与依赖', link: '/guide/plugins/graph' },
    { text: 'Selection：选中与框选', link: '/guide/plugins/selection' },
    { text: 'Drag：移动与约束', link: '/guide/plugins/drag' },
    { text: 'Connect：端口连线', link: '/guide/plugins/connect' },
    { text: 'Grid：点阵背景', link: '/guide/plugins/grid' },
    { text: 'History：撤销与重做', link: '/guide/plugins/history' },
    { text: 'Minimap：场景缩略图', link: '/guide/plugins/minimap' },
    { text: 'Zoom：缩放与平移', link: '/guide/plugins/zoom' },
    { text: '覆盖层节点的复用', link: '/guide/overlay-nodes' },
  ],
};
const engineeringGroup = {
  text: '开发与维护',
  items: [
    { text: '本地开发', link: '/guide/development' },
    { text: '合并前检查', link: '/guide/quality' },
    { text: 'npm 发布', link: '/guide/publishing' },
    { text: '性能基准', link: '/benchmarks' },
    { text: '路线图', link: '/roadmap' },
    { text: 'Agent 可视化调研', link: '/agent/overview' },
  ],
};
const agentGroup = {
  text: 'Agent 可视化研究',
  items: [
    { text: '技术选型与评估', link: '/agent/overview' },
    { text: '读表分析报告', link: '/agent/analysis' },
    { text: '宿主与多轮更新', link: '/agent/runtime' },
    { text: '图表状态与视图管理 API', link: '/packages/runtime' },
    { text: '追问实验与成本', link: '/agent/experiments' },
    { text: '评测与失败归因', link: '/agent/eval' },
  ],
};
const exampleGroup = {
  text: '示例',
  items: [
    { text: 'Playground', link: '/playground' },
    { text: '图编辑器', link: '/graph-editor' },
  ],
};
const apiGroup = {
  text: 'API 参考',
  items: [
    { text: '参考索引', link: '/reference' },
    { text: 'App', link: '/api/engine' },
    { text: 'Scene、Layer 与 Node', link: '/api/scene' },
    { text: '形状与样式', link: '/api/shapes' },
    { text: '变换与动画', link: '/api/transforms' },
    { text: '事件与命中', link: '/api/events' },
    { text: 'InteractionManager', link: '/api/interaction' },
    { text: '序列化与恢复', link: '/api/serialization' },
    { text: '插件接口', link: '/api/plugin' },
  ],
};
const packagesGroup = {
  text: '包参考',
  items: [
    { text: '@weiliang0121/rendx-diagram', link: '/packages/diagram' },
    { text: '@weiliang0121/rendx-mini-chart', link: '/packages/mini-chart' },
    { text: '@weiliang0121/rendx-runtime', link: '/packages/runtime' },
    { text: '@weiliang0121/rendx-core', link: '/packages/core' },
    { text: '@weiliang0121/rendx-bounding', link: '/packages/bounding' },
    { text: '@weiliang0121/rendx-path', link: '/packages/path' },
    { text: '@weiliang0121/rendx-shape', link: '/packages/shape' },
    { text: '@weiliang0121/rendx-ease', link: '/packages/ease' },
    { text: '@weiliang0121/rendx-curve', link: '/packages/curve' },
    { text: '@weiliang0121/rendx-interpolate', link: '/packages/interpolate' },
    { text: '@weiliang0121/rendx-canvas', link: '/packages/canvas' },
    { text: '@weiliang0121/rendx-svg', link: '/packages/svg' },
    { text: '@weiliang0121/rendx-gradient', link: '/packages/gradient' },
    { text: '@weiliang0121/rendx-dom', link: '/packages/dom' },
  ],
};
const pluginPackagesGroup = {
  text: '插件包',
  items: [
    { text: '@weiliang0121/rendx-graph-plugin', link: '/packages/graph-plugin' },
    { text: '@weiliang0121/rendx-grid-plugin', link: '/packages/grid-plugin' },
    { text: '@weiliang0121/rendx-history-plugin', link: '/packages/history-plugin' },
    { text: '@weiliang0121/rendx-minimap-plugin', link: '/packages/minimap-plugin' },
    { text: '@weiliang0121/rendx-selection-plugin', link: '/packages/selection-plugin' },
    { text: '@weiliang0121/rendx-drag-plugin', link: '/packages/drag-plugin' },
    { text: '@weiliang0121/rendx-connect-plugin', link: '/packages/connect-plugin' },
    { text: '@weiliang0121/rendx-zoom-plugin', link: '/packages/zoom-plugin' },
  ],
};
const chartGroup = {
  text: '图表',
  items: [
    { text: '快速开始', link: '/chart/getting-started' },
    { text: '图表配置', link: '/chart/configuration' },
    { text: '数据变换', link: '/chart/transforms' },
    { text: 'Agent 接入与导出', link: '/chart/agent-harness' },
    { text: 'Agent 流式绘图', link: '/chart/streaming' },
    { text: '表格行内图', link: '/packages/mini-chart' },
    { text: '自定义 mark 与 guide', link: '/chart/custom' },
    { text: '图表架构', link: '/chart/architecture' },
    { text: '插件协作与持久化', link: '/chart/boundaries' },
    { text: '色卡与配色', link: '/chart/palette' },
  ],
};

// 站点默认发布在 GitHub Pages 的 /rendx/ 下；本地预览可用 RENDX_DOCS_BASE=/ 覆盖。
const base = (process.env.RENDX_DOCS_BASE ?? '/rendx/').replace(/\/?$/, '/');

export default defineConfig({
  title: 'Rendx',
  description: '面向浏览器的 2D 场景图引擎，支持 Canvas 2D、SVG、图编辑器插件与交互式图表。',
  lang: 'zh-CN',
  appearance: 'dark',
  base,

  // 侧栏常同时可见二十多个链接，等读者跳转时再下载目标页。
  router: { prefetchLinks: false },
  ignoreDeadLinks: false,

  themeConfig: {
    nav: [
      { text: '指南', link: '/guide/why-rendx' },
      { text: '图编辑器', link: '/guide/interactive-editor' },
      { text: '图表', link: '/chart/getting-started' },
      { text: '参考', link: '/reference' },
      {
        text: '示例',
        items: [
          { text: 'Agent 绘图', link: '/chart/agent-harness' },
          { text: '表格小图', link: '/packages/mini-chart' },
          { text: 'Mermaid 配图', link: '/guide/mermaid' },
          { text: 'Playground', link: '/playground' },
          { text: '图编辑器', link: '/graph-editor' },
        ],
      },
      { text: '开发', link: '/guide/development' },
    ],

    sidebar: {
      '/guide/': [readingGroup, pluginGroup, engineeringGroup],
      '/reference': [apiGroup, packagesGroup, pluginPackagesGroup],
      '/api/': [apiGroup],
      '/packages/': [packagesGroup, pluginPackagesGroup],
      '/chart/': [chartGroup, engineeringGroup],
      '/agent/': [agentGroup, chartGroup],
      '/benchmarks': [engineeringGroup],
      '/roadmap': [engineeringGroup],
      '/playground': [exampleGroup, engineeringGroup],
      '/graph-editor': [exampleGroup, engineeringGroup],
    },

    socialLinks: [{ icon: 'github', link: 'https://github.com/weiliang0121/rendx' }],

    search: { provider: 'local' },
    outline: { level: [2, 3], label: '本页目录' },
    docFooter: { prev: '上一篇', next: '下一篇' },
    sidebarMenuLabel: '目录',
    returnToTopLabel: '返回顶部',
    darkModeSwitchLabel: '切换主题',
    lightModeSwitchTitle: '切换浅色',
    darkModeSwitchTitle: '切换深色',
  },

  markdown: {
    theme: { light: 'github-light', dark: 'github-dark-default' },
    codeCopyButtonTitle: '复制代码',
    config(md) {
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
