---
'@weiliang0121/rendx-zoom-plugin': patch
---

`panBy` / `setZoom` 焦点 / `fitView` 按 `viewport` 换算，不再假设「1 场景单位 = 1 像素」

`scene.matrix = viewMatrix × TRS`，而 viewMatrix 里含 `viewport` 缩放：`viewport` 是画布一半时
是 2 倍。此前 `panBy(10)` 在屏幕上走 20 像素，`setZoom` 的焦点与 `fitView` 的居中同样偏掉。
三个入口改成先把屏幕像素（含视口偏移）除回场景单位；`viewport` 默认时数值与行为完全不变。
