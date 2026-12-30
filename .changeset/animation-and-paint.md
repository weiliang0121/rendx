---
'@weiliang0121/rendx-engine': patch
'@weiliang0121/rendx-canvas': patch
'@weiliang0121/rendx-core': minor
'@weiliang0121/rendx-svg': patch
'@weiliang0121/rendx-chart-plugin': patch
---

修复静止场景中的延迟动画、裁剪收尾、弧线和扇形动画的零值终点。文本属性变化后刷新测量与拾取范围。复用初始样式的节点独立保存顶层属性。

Canvas 在低像素比下完整清屏。SVG 与图表静态 SVG 省略填充时留空，原先依靠默认黑色填充的图形请显式设置 `fill`。新增 `svgPaintAttributes()`，将填充与描边的重叠透明度对齐 Canvas。
