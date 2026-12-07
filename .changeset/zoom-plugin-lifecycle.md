---
'@weiliang0121/rendx-zoom-plugin': patch
---

fix(zoom): dispose 收尾、非有限值防护与 fitView 上下限

- `dispose()` 归位 `#isPanning` / `#spaceDown` / `#middleButtonPanning` 与光标。手势状态属于指针流，监听器拆掉后不会再有 `pointerup` 来收尾，平移途中卸载会让 `isPanning()` 永远停在 true。
- `setZoom(NaN/Infinity)` 直接返回。非有限值会穿过 `Math.min/max` 原样写进 `scene.scale`，之后整张画布的矩阵都是 NaN。
- `fitView` 与 `setZoom` 共用同一把尺子，不再绕过 `minZoom` / `maxZoom`（`maxZoom: 0.5` 时此前仍能回到 1 倍）；「内容小于视口不放大」的上限 1 保留。
