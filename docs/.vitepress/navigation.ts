import type { PageData } from 'vitepress';

// 路径承载已有链接，章节决定阅读顺序。每页只归属一个章节。
const start = {
  text: '概览',
  items: [
    { text: '从任务开始', link: '/guide/why-rendx' },
    { text: '示例库', link: '/playground' },
    { text: 'API 速查', link: '/reference' },
  ],
};
const agent = {
  text: 'Agent',
  items: [
    { text: '把任务交给 Agent', link: '/guide/agent' },
    { text: '接收请求与导出图表', link: '/chart/agent-harness' },
    { text: '流式更新', link: '/chart/streaming' },
    { text: '多图追问与回放', link: '/packages/runtime' },
  ],
};
const charts = {
  text: '数据图表',
  collapsed: true,
  items: [
    { text: '第一张柱状图', link: '/chart/getting-started' },
    { text: '图表配置', link: '/chart/configuration' },
    { text: '数据变换', link: '/chart/transforms' },
    { text: '色卡与配色', link: '/chart/palette' },
    { text: '表格行内图', link: '/packages/mini-chart' },
    { text: '自定义 mark 与 guide', link: '/chart/custom' },
    { text: '图表架构', link: '/chart/architecture' },
    { text: '插件协作与持久化', link: '/chart/boundaries' },
  ],
};
const diagrams = {
  text: 'Mermaid 图解',
  collapsed: true,
  items: [
    { text: '从源码绘制 SVG', link: '/guide/mermaid' },
    { text: '图型与主题', link: '/packages/diagram' },
  ],
};
const engine = {
  text: '图形与动画',
  collapsed: true,
  items: [
    { text: '画一个可点击的圆', link: '/guide/getting-started' },
    { text: '场景图、坐标与帧', link: '/guide/concepts' },
    { text: '形状与样式', link: '/api/shapes' },
    { text: '变换与动画', link: '/api/transforms' },
    { text: '事件与命中', link: '/api/events' },
  ],
};
const editor = {
  text: '交互图编辑器',
  collapsed: true,
  items: [
    { text: '从节点到连线', link: '/guide/interactive-editor' },
    { text: '完整编辑器示例', link: '/graph-editor' },
    { text: '插件协作', link: '/guide/plugins/' },
    { text: '图元素与依赖', link: '/guide/plugins/graph' },
    { text: '选中与框选', link: '/guide/plugins/selection' },
    { text: '移动与约束', link: '/guide/plugins/drag' },
    { text: '端口连线', link: '/guide/plugins/connect' },
    { text: '撤销与重做', link: '/guide/plugins/history' },
    { text: '点阵背景', link: '/guide/plugins/grid' },
    { text: '缩略图', link: '/guide/plugins/minimap' },
    { text: '缩放与平移', link: '/guide/plugins/zoom' },
    { text: '复用覆盖层节点', link: '/guide/overlay-nodes' },
  ],
};
const api = {
  text: '引擎 API',
  collapsed: true,
  items: [
    { text: 'App 与帧循环', link: '/api/engine' },
    { text: 'Scene、Layer 与 Node', link: '/api/scene' },
    { text: 'InteractionManager', link: '/api/interaction' },
    { text: '序列化与恢复', link: '/api/serialization' },
    { text: '插件接口', link: '/api/plugin' },
  ],
};
const modules = {
  text: '基础包',
  collapsed: true,
  items: [
    { text: 'Core · 共享类型', link: '/packages/core' },
    { text: 'Bounding · 包围盒', link: '/packages/bounding' },
    { text: 'Path · 路径', link: '/packages/path' },
    { text: 'Shape · 几何形状', link: '/packages/shape' },
    { text: 'Curve · 曲线', link: '/packages/curve' },
    { text: 'Interpolate · 插值', link: '/packages/interpolate' },
    { text: 'Ease · 缓动', link: '/packages/ease' },
    { text: 'Canvas · 位图渲染', link: '/packages/canvas' },
    { text: 'SVG · 矢量渲染', link: '/packages/svg' },
    { text: 'Gradient · 渐变', link: '/packages/gradient' },
    { text: 'DOM · 浏览器工具', link: '/packages/dom' },
  ],
};
const plugins = {
  text: '编辑器插件包',
  collapsed: true,
  items: [
    { text: 'Graph', link: '/packages/graph-plugin' },
    { text: 'Selection', link: '/packages/selection-plugin' },
    { text: 'Drag', link: '/packages/drag-plugin' },
    { text: 'Connect', link: '/packages/connect-plugin' },
    { text: 'History', link: '/packages/history-plugin' },
    { text: 'Grid', link: '/packages/grid-plugin' },
    { text: 'Minimap', link: '/packages/minimap-plugin' },
    { text: 'Zoom', link: '/packages/zoom-plugin' },
  ],
};

export const sidebar = [start, agent, charts, diagrams, engine, editor, api, modules, plugins];

export const nav = [
  { text: '指南', link: '/guide/why-rendx', activeMatch: '^/(guide/(?!agent)|chart/(?!agent-harness|streaming)|packages/(mini-chart|diagram))' },
  { text: 'Agent', link: '/guide/agent', activeMatch: '^/(guide/agent|chart/(agent-harness|streaming)|packages/runtime)' },
  { text: '示例', link: '/playground', activeMatch: '^/(playground|graph-editor)' },
  { text: 'API 参考', link: '/reference', activeMatch: '^/(reference|api/|packages/(?!mini-chart|diagram|runtime))' },
];

export function groupPage({ relativePath, frontmatter }: PageData) {
  const path = '/' + relativePath.replace(/\.md$/, '').replace(/\/index$/, '/');
  const section = sidebar.find((group) => group.items.some(({ link }) => link === path));
  if (!section) return;
  const index = section.items.findIndex(({ link }) => link === path);
  frontmatter.chapter = section.text;
  // 目录和查阅页通过正文链接跳转。连续教程只在本章内翻页。
  const sequence = [agent, charts, diagrams, engine, editor].includes(section);
  if (!sequence || index === 0) frontmatter.prev = false;
  if (!sequence || index === section.items.length - 1) frontmatter.next = false;
}
