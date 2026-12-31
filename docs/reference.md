# 参考索引

本页按任务查找方法和包。初次接入时，先按输入和运行环境[选择绘制入口](/guide/why-rendx)。文档对应当前源码，使用 npm 包时可对照相应版本的 README 和类型声明。

## 数据与配图

| 任务                       | 入口                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 从表格数据绘制图表         | [第一张柱状图](/chart/getting-started) · [数据变换](/chart/transforms) · [组合、分面与窗口](/chart/configuration)                                                                                 |
| 按报表问题选择图形         | [分组比较](/chart/configuration#分组柱图) · [二维分布](/chart/configuration#热力图) · [收支与余额](/chart/transforms#用瀑布图拆解门店利润) · [运行示例](/playground#报表图形)                     |
| 将 JSON 请求接入宿主       | [请求、数据集与静态导出](/chart/agent-harness) · [更新已有图表](/chart/agent-harness#更新已有图表) · [流式绘图](/chart/streaming) · [键盘浏览和图表摘要](/chart/agent-harness#键盘浏览和图表摘要) |
| 管理多张图的版本和焦点     | [Runtime 事件与回放](/packages/runtime) · [对话页和报告共用状态](/agent/runtime)                                                                                                                  |
| 在单元格里展示小图         | [Mini Chart](/packages/mini-chart)                                                                                                                                                                |
| 绘制架构图、时序图或流程图 | [Mermaid 语法与示例](/guide/mermaid) · [Diagram 主题和布局](/packages/diagram)                                                                                                                    |

## 引擎 API

| 主题                   | 参考                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| 创建 App、管理图层与帧 | [App](/api/engine)                                                                             |
| 组织场景、分组与节点   | [场景图](/api/scene)                                                                           |
| 选择形状、样式与动画   | [形状与视觉属性](/api/shapes)、[动画](/api/transforms)                                         |
| 大图层优化             | [按需创建渲染器](/api/engine#按需创建渲染器) · [拾取和局部重绘](/api/scene#大图层的拾取与重绘) |
| 命中、事件与交互锁     | [事件](/api/events)、[InteractionManager](/api/interaction)                                    |
| 快照与插件生命周期     | [序列化](/api/serialization)、[插件](/api/plugin)                                              |

## 包参考

| 主题             | 参考                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 基础计算         | [Core](/packages/core)、[Bounding](/packages/bounding)、[Interpolate](/packages/interpolate)、[Ease](/packages/ease)                         |
| 路径与形状       | [Path](/packages/path)、[Curve](/packages/curve)、[Shape](/packages/shape)                                                                   |
| 渲染与浏览器辅助 | [Canvas](/packages/canvas)、[SVG](/packages/svg)、[Gradient](/packages/gradient)、[DOM](/packages/dom)                                       |
| 图元素和指针交互 | [Graph](/packages/graph-plugin)、[Selection](/packages/selection-plugin)、[Drag](/packages/drag-plugin)、[Connect](/packages/connect-plugin) |
| 编辑器视图与操作 | [History](/packages/history-plugin)、[Grid](/packages/grid-plugin)、[Minimap](/packages/minimap-plugin)、[Zoom](/packages/zoom-plugin)       |
| 图表配置与扩展   | [图表配置](/chart/configuration)、[自定义 mark 与 guide](/chart/custom)、[图表架构](/chart/architecture)                                     |
