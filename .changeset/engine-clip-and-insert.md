---
'rendx-engine': minor
---

feat(engine): 新增解除裁剪与子节点插入位置

- `Attributes.unclip()`：与 `clip()` 配对。裁剪是「节点额外带一份引用」，解除时必须把引用与 `values.clipPath` 一起清掉；只删值会留下悬空字段，下一帧被别的路径认领。
- `Graphics.add(child, index)`：可指定插入位置。绘制顺序就是 `children` 顺序，晚到的节点插回自己那一段；越界或负数按追加处理（算错位置时，「放最上层」比抛错更好查）。
