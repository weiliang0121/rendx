---
'@weiliang0121/rendx-selection-plugin': patch
---

`deserialize()` 不再清空整个 `selection` 层：只摘自己的三个覆盖层节点，并新增 `clear()`

这一层与 `connect-plugin` 共用。`restoreFromJSON()` 保留插件层之后，`deserialize()` 里的
`layer.removeChildren()` 会把同层别人的常驻节点一起删掉——连线预览线就是受害者，它只在
`install()` 时挂一次，于是「撤销一次之后再连线看不到预览线」。

- `deserialize()`：只移除 `__sel_boxes__` / `__sel_hover__` / 框选矩形，再重建容器与池
- `clear()`：`app.clear()` 清空各层之后调用，重建容器并清掉选中集（广播一次 `selection:change`）
