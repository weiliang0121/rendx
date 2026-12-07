---
'@weiliang0121/rendx-grid-plugin': patch
---

fix(grid-plugin): `resize(w, h)` 之后点阵按新尺寸铺，而不是沿用旧尺寸

`draw()` 原来从 `app.cfg` 取宽高，`resize(w, h)` 只改位图尺寸：直接调用插件时，
`resize(200, 200)` 会把画布位图变成 200×200、点阵仍按旧的 100×100 铺。
经 `App.resize` 走时看不出问题，因为 App 会先改 `cfg` 再通知插件。

现在插件自己记着绘制尺寸（`install` 时取 `cfg`，`resize` 时换成入参），两条路径一致。
顺带删掉 `cfg.width ?? 800` 这类兜底：`AppConfig` 上是必填字段，App 构造时已由
Renderer 的默认值填满，那段分支永远走不到。
