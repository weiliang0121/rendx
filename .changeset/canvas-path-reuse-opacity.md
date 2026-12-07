---
'@weiliang0121/rendx-canvas': minor
---

feat(canvas): 复用 Path2D；透明度与 SVG 对齐；裁剪 / 渐变表按帧回收

## 行为变化（升级前请核对）

- **`opacity` 与 `fillOpacity` / `strokeOpacity` 现在相乘**，与 SVG 的语义一致。之前是「有 `fillOpacity` 就用它，否则用 `opacity`」，同一份属性在两个后端上深浅不一样。同时写了两者的节点在 Canvas 上会比以前更淡。
- `image()` 现在吃 `opacity`（之前沿用上一次绘制留下的 `globalAlpha`）。

## 新增

- `path(d, source?)`：给了 `source`（`{path2d(): Path2D}`）就用它缓存的 `Path2D`，不再每帧解析路径字符串。真实 Chromium 里 5k 路径节点整帧从 6.8ms 降到 4.1ms。
- 裁剪路径的 `Path2D` 解析一次后复用，同一个 id 换了路径才重建。5k 节点共用一个裁剪框时整帧从 9.9ms 降到 5.2ms。

## 修复

- 裁剪与渐变的 id 表只登记不回收，会随出现过的 id 无限增长。现在连续两帧没人登记的 id 会被删掉。
