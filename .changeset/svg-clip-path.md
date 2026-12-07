---
'@weiliang0121/rendx-svg': minor
---

feat(svg): 渲染 `clipPath` 定义

- `SvgRenderer.clipPath()` 写出 `<clipPath><path>` 并挂进 `defs`，与 canvas 后端的 `ctx.clip()` 对齐，同一份场景在两种后端下裁出同样的范围。
- 按 id 去重：`draw()` 是逐节点调过来的，N 个节点共用一个裁剪框时只留一份定义；否则 defs 会随节点数线性膨胀，而 `url(#id)` 只认第一个。
- `#setup`（清空 defs）时同步重置去重表，否则第二帧起不再写裁剪定义。
