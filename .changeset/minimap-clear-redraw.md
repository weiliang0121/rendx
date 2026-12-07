---
'@weiliang0121/rendx-minimap-plugin': patch
---

`MinimapPlugin` 补上 `clear()`：`app.clear()` 之后缩略图不再停在旧内容

小地图画在自己的 canvas 上，那些像素不会因为场景层被清空而消失。`draw()` 只在
`install` / `resize` / `update` 时调用，所以清空场景后缩略图会一直显示清空前的那一张，
直到有人手动 `draw()` 或触发 resize。

- 新增 `clear()`：重画一次。场景已空时 `draw()` 只画视口指示器，成本可以忽略
