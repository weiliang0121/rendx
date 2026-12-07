---
'@weiliang0121/rendx-engine': minor
---

feat(engine): `Plugin.clear` 生命周期、`Scene.viewMatrix` 只读 getter，修掉重名失败后的半挂节点

- **新增 `Plugin.clear?()`**：`app.clear()` 清完全部层之后逐个调用。层里的节点已经被摘掉，
  插件持有的常驻节点（选框 / 提示框 / 预览线这类池化对象）引用随之失效；不通知的话，
  插件会继续往一个离层的组里加东西——不报错，也永远画不出来。
  `app.dispose()` 不再经过 `clear()`：插件马上就要被释放，没必要先重建一遍。
- **新增 `Scene.viewMatrix`**：只读副本，是 App 在 `mount()` / `resize()` 时按 renderer 的
  `viewport` 写进 `setMatrix()` 的那一层。`viewport` 不是默认值时 1 个场景单位对应多个像素，
  按屏幕像素表达位移的代码要先用它除回场景单位。
- **修 `add()` / `unshift()` 重名抛错**：名字检查从「插入之后」提到「插入之前」。此前抛错会留下
  一个已挂上、却没进名称索引的节点——调用方以为没加成，画面上却多了一个，`find(name)` 又仍指向旧节点。
