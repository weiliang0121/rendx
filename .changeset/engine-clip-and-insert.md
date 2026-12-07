---
'@weiliang0121/rendx-engine': minor
---

feat(engine): 新增解除裁剪与子节点插入位置；导出与命中行为对齐

## 新增

- `Attributes.unclip()`：与 `clip()` 配对。裁剪是「节点额外带一份引用」，解除时必须把引用与 `values.clipPath` 一起清掉；只删值会留下悬空字段，下一帧被别的路径认领。
- `Graphics.add(child, index)`：可指定插入位置。绘制顺序就是 `children` 顺序，晚到的节点插回自己那一段；越界或负数按追加处理（算错位置时，「放最上层」比抛错更好查）。

## 行为变化（升级前请核对）

- `App.toCanvas()` 只支持 canvas 后端。遇到 SVG 后端的层直接抛错并指出层名——SVG 是矢量 DOM，同步合成需要先把它光栅化，静默返回一张缺层的图更难查。
- `App.toJSON()` 不再包含插件的层。这些层是插件状态的投影，由各插件的 `serialize()` 负责重建；存进快照会在恢复时与插件重建的内容重叠，并把插件持有的层换掉。
- view 矩阵只挂在 `Scene` 上：`App` 把事件层的 `viewMatrix` 写进 `scene.setMatrix()`，所有非独立变换层共享它。`Scene` 覆写 `setMatrix()` / `updateMatrix()` 时清掉逆矩阵缓存，所以逐层再设一次不再必要。
- `Node.hit()` 跳过不可见节点（`renderable()` 为假，即 `visible` 或 `display` 为 false）。`visible=false` 的语义就是「没画出来」，能命中一个看不见的东西只会让调用方困惑。
