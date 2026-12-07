---
'@weiliang0121/rendx-bounding': minor
---

refactor(bounding): 删掉已废弃的 `in()`

`BoundingBox.in(px, py)` 的注释写着 `@deprecated 使用 containsPoint 代替`，全仓零调用。
两者实现相同，留着只是让「点是否在盒内」有两个名字。
