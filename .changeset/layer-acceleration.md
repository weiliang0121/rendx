---
'@weiliang0121/rendx-engine': minor
'@weiliang0121/rendx-canvas': minor
---

图层新增可选的拾取网格索引 `spatialIndex` 与 Canvas 局部重绘 `dirtyRect`，默认关闭。快照保留两项设置。修复分组改变层级后提前拾取导致下一帧绘制顺序过期的问题。

CanvasRenderer 新增 `pixelRatio` 和 `drawRegion()`。局部绘制按设备像素对齐边界，保留相交节点的绘制顺序。无法可靠限定区域时引擎回退到整层绘制。
