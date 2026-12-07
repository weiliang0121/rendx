---
'@weiliang0121/rendx-bounding': patch
'@weiliang0121/rendx-engine': patch
---

`BoundingBox.fromPoints()` 的端点顺序不再影响结果

它接受的是「两个对角点」，但实现直接算 `x2 - x1`，传进来的点若是反序就得到负宽高。
负宽度下 `right < x`，而 `containsPoint` 判的是 `x <= px <= right`，于是这样的盒子
永远不包含任何点——从右往左画的线（`LineShape.from(10, 20, -5, 40)`）命中不到，
包围盒裁剪也会把它当空盒丢掉。

现在按 min/max 归一化，宽高恒为非负。已按 min/max 显式传参的调用方（弧、扇形、
曲线、多边形、面积）结果不变。
