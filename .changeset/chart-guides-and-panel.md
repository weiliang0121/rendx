---
'@weiliang0121/rendx-chart-plugin': patch
---

修复同名坐标轴、网格或自定义 guide 相互覆盖的问题。解析 `ChartRequest` 和 `ChartSpec` 时，若 `tooltip.hit.panel` 指向未配置的分面或非空数据中不存在的面板，错误路径会指明该字段。
