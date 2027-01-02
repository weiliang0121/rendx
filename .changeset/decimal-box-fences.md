---
'@weiliang0121/rendx-chart-plugin': patch
---

修复 `boxStats()` 在小数恰好落于 1.5 倍四分位距边界时误报离群点的问题。箱须保留边界上的实际观测。
