---
pageClass: api-index
aside: false
outline: false
---

<script setup>
import ReferenceFilter from './.vitepress/theme/ReferenceFilter.vue';
</script>

# API 速查

按方法名、包名或用途查找入口。完整安装命令和参数示例见对应文档。

<ReferenceFilter />

## 数据与配图

- [`ChartRequest` 校验请求、绑定数据集与字段](/chart/agent-harness) · [`safeParseChartRequest()`](/chart/agent-harness#在宿主中解析和绘制)
- [`chartFromSpec()` 创建交互图表](/chart/getting-started) · [配置与分面](/chart/configuration) · [配色](/chart/palette)
- [`transform` 分组、聚合与排名](/chart/transforms) · [瀑布图](/chart/transforms#用瀑布图拆解门店利润) · [热力图](/chart/configuration#热力图)
- [`renderChartSVG()` 导出 SVG](/chart/agent-harness#导出图片) · [`renderChartPNG()`](/chart/agent-harness#导出图片) · [共用布局](/chart/agent-harness#让预览和导出共用布局)
- [`createFigureRuntime()` 管理图号、焦点与版本](/packages/runtime) · [`mountView()`](/packages/runtime#挂载与更新视图)
- [`createMiniChart()` 创建和更新行内图](/packages/mini-chart)
- [`renderDiagram()` 绘制 Mermaid](/guide/mermaid) · [`createDiagram()` 排版与主题](/packages/diagram)

## 引擎 API

- [`App` 挂载、调整尺寸与销毁](/api/engine) · [`onFrame()` 帧循环](/api/engine#生命周期)
- [`Scene` 组织场景](/api/scene) · [`Layer` 图层](/api/scene#layer) · [`Node` 节点](/api/scene#node) · [`Group` 分组](/api/scene#group)
- [`Shape` 修改几何与样式](/api/shapes) · [`Attributes` 视觉属性](/api/shapes#attributes)
- [`BaseTransform` 动画与插值](/api/transforms) · [状态机](/api/transforms#状态机)
- [`EventTarget` 事件与命中](/api/events) · [`InteractionManager` 协调手势](/api/interaction)
- [`RendxJSON` 场景快照与恢复](/api/serialization) · [`Plugin` 生命周期](/api/plugin)
- [`lazyLayers` 按需创建渲染器](/api/engine#按需创建渲染器) · [空间索引与局部重绘](/api/scene#大图层的拾取与重绘)

## 交互图编辑器

- [`graphPlugin()` 注册节点和边](/guide/plugins/graph) · [`connectPlugin()` 端口连线](/guide/plugins/connect)
- [`selectionPlugin()` 点选、框选和多选](/guide/plugins/selection) · [`dragPlugin()` 拖拽与吸附](/guide/plugins/drag)
- [`historyPlugin()` 撤销和重做](/guide/plugins/history) · [`zoomPlugin()` 缩放和平移](/guide/plugins/zoom)
- [`gridPlugin()` 点阵背景](/guide/plugins/grid) · [`minimapPlugin()` 缩略图和视口](/guide/plugins/minimap)

## 包参考

包名以 `@weiliang0121/rendx-` 开头。例如，路径计算使用 `@weiliang0121/rendx-path`。

- **图表与配图**　[chart-plugin](/chart/configuration) · [runtime](/packages/runtime) · [mini-chart](/packages/mini-chart) · [diagram](/packages/diagram)
- **基础计算**　[core](/packages/core) · [bounding](/packages/bounding) · [interpolate](/packages/interpolate) · [ease](/packages/ease)
- **路径与形状**　[path](/packages/path) · [curve](/packages/curve) · [shape](/packages/shape)
- **绘制与浏览器**　[engine](/api/engine) · [canvas](/packages/canvas) · [svg](/packages/svg) · [gradient](/packages/gradient) · [dom](/packages/dom)
- **节点与连线**　[graph-plugin](/packages/graph-plugin) · [selection-plugin](/packages/selection-plugin) · [drag-plugin](/packages/drag-plugin) · [connect-plugin](/packages/connect-plugin)
- **编辑器操作**　[history-plugin](/packages/history-plugin) · [grid-plugin](/packages/grid-plugin) · [minimap-plugin](/packages/minimap-plugin) · [zoom-plugin](/packages/zoom-plugin)

## 更新与扩展

- [更新已有图表](/chart/agent-harness#更新已有图表) · [按 NDJSON 接收请求](/chart/streaming) · [键盘浏览与摘要](/chart/agent-harness#键盘浏览和图表摘要)
- [扩展 mark 与 guide](/chart/custom) · [图表架构](/chart/architecture) · [插件协作与持久化](/chart/boundaries)
- [安装编辑器插件](/guide/plugins/) · [完整编辑器](/graph-editor) · [运行报表示例](/playground#报表图形)
