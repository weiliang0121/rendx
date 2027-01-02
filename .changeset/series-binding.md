---
'@weiliang0121/rendx-runtime': minor
---

新增 `readDatasetSchema()` 和 `createSeriesDataset()`。宿主可为已有结果表声明字段和版本，按字段 ID 绑定同单位系列。绑定保留原始行序，拒绝过期版本、未声明的字段及额外的数据操作。
