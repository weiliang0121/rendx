---
'@weiliang0121/rendx-engine': patch
'@weiliang0121/rendx-svg': patch
---

清场时释放渲染队列中的旧节点，清场和恢复快照后停止向旧节点派发悬停事件。无图层的 Scene 可直接拾取最新节点。合并大图层队列时避免超出函数参数个数上限。

直接使用 SvgRenderer 时，`clear()` 会重置绘制属性，避免继续引用上一帧的渐变和裁剪。每帧请在 `clear()` 后重新调用 `setAttributes()`。
