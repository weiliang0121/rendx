---
'@weiliang0121/rendx-runtime': minor
---

首次发布 `@weiliang0121/rendx-runtime`，可在浏览器和 Node.js 中管理多张图、数据和视图，无运行时依赖。

- 用 `createFigureRuntime()` 管理图号、焦点和版本，用 `replayFigures()` 回放修改历史。
- 用 `readDatasetSchema()` 和 `createSeriesDataset()` 按字段和版本绑定宿主提供的结果表。用 `createSeriesReferences()` 引用分类和系列。
- 用 `calculateSeries()` 计算差值、排名和占比。用 `transformSeries()` 筛选、聚合和比较按标签对齐的系列，按日历查找同比与环比的基期。排序和截取保留十进制精度，并列项保持原顺序。
- 用 `mountView()` 通过同步适配器挂载视图、更新数据和主题、调整尺寸并导出 SVG。移除视图或挂载失败时自动释放资源。
