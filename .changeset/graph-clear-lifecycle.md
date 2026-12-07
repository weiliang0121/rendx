---
'@weiliang0121/rendx-graph-plugin': patch
---

`GraphPlugin` 补上 `clear()`：`app.clear()` 之后仍能继续 `add()`

`__graph_nodes__` / `__graph_edges__` 两个分组也住在 `default` 层，`App.clear()` 会把它们
连同别的内容一起摘掉。此前 graph 没有 `clear()`，元素表还留着、分组却已离层，于是之后每一次
`graph.add()` 都往一个不在画上的分组里塞节点：不报错、不显示、`find()` 也查不到。

- 新增 `clear()`：逐元素 `dispose`、清空元素表与依赖追踪，再重建两个分组挂回场景；
  `register()` 的类型定义保留（render fn 属于应用层）
- `clear()` 与 `deserialize()` 共用 `#resetGroups()`：按名字摘掉场上同名的分组再建新的。
  `restoreFromJSON()` 会把分组当普通节点反序列化出来，那条路本来就在做同一件事
- 事件：清掉内容时发一次不带参数的 `graph:removed`，与 `batch()` 收尾一致；
  空图重复清空不发
