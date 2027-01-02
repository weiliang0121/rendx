---
pageClass: task-index
aside: false
---

# 从任务开始

先选要交付的结果。每条路径都从可运行的示例开始，代码可以直接交给 Agent。

- [**让 Agent 绘图** 根据数据和问题，生成可核对的图。](./agent)
- [**绘制数据图表** 把一张表变成可交互的柱状图。](/chart/getting-started)
- [**生成 Mermaid 配图** 用文本描述流程、架构或调用时序。](./mermaid)
- [**绘制图形与动画** 创建节点，响应点击，逐帧更新画面。](./getting-started)
- [**在表格里嵌入小图** 用一行数字展示趋势、进度和分布。](/packages/mini-chart)
- [**搭建图编辑器** 拖动节点、连接端口并撤销操作。](./interactive-editor)

## 选择运行环境

**浏览器页面**可以挂载 `App`，用 Canvas 2D 或 SVG 绘制交互场景。给文章插图用 [`renderDiagram()`](./mermaid)，给表格添加小图用 [`createMiniChart()`](/packages/mini-chart)，两者都需要 DOM。

**Node.js 服务**可以把图表请求交给 [`renderChartSVG()`](/chart/agent-harness#导出图片)，直接得到 SVG 字符串。处理 Mermaid 时，[`createDiagram()`](/packages/diagram) 返回排好位置的节点组和尺寸。生成 SVG 元素仍需浏览器。

## 需要保存哪些状态

- **图表**保留数据、字段和配置，重新计算标度和坐标轴。连续追问时用 [Runtime](/packages/runtime) 记录图号、焦点和版本。悬停与刷选的处理见[交互状态](/chart/boundaries)。
- **图编辑器**保存节点、连线和视口。[编辑器示例](/graph-editor)按 ID 记录移动，用场景快照记录结构变化。[恢复场景](/api/serialization)后，按稳定 ID 找回节点并重新绑定监听器。

## 何时启用优化

- 空层很多时，[按需创建渲染器](/api/engine#按需创建渲染器)可以减少初始化工作，代价是该层首次绘制时需要创建渲染器。
- 静态元素频繁命中时考虑空间索引。只有少量图形移动时考虑 Canvas 局部重绘。两项设置都能[按层开启](/api/scene#大图层的拾取与重绘)。
- 密集折线或面积图可以[按像素列采样](/chart/configuration#密集折线与面积图)，保留极值并用原始行计算命中。
