---
'@weiliang0121/rendx-core': minor
---

feat(core): `IGraphicsRenderer.path()` 可带 Path2D 来源，新增可选的 `flush()`

- `path(path, source?)`：`source` 是 `PathSource`（`{path2d(): Path2D}`）。持有路径的一方自己缓存、自己失效，Canvas 后端直接取，不必每帧把字符串重新解析。SVG 后端忽略它。
- `flush?()`：一帧画完时调用。保留模式的后端在这里回收上一帧多出来的元素；立即模式的后端不需要实现。

两处都是可选的，现有的自定义渲染器不需要改。
