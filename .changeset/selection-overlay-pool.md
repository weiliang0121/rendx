---
'@weiliang0121/rendx-selection-plugin': patch
---

覆盖层节点改为池化：选中框 / 悬停框的默认矩形按需扩池，多出来的用 `display = false` 隐藏，
不再每次 `refreshOverlay()` 都 `removeChildren()` + 重建（拖动时每帧都会刷新）。`renderOverlay`
返回的自定义节点仍按需挂/摘。读 `getLayer('selection')` 的组时注意：组内会保留已隐藏的池节点，
判断显隐看 `display`，不要用 `children.length`。
