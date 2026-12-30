---
'@weiliang0121/rendx-history-plugin': minor
---

新增 `record()` 和 `HistoryOperation`，支持在修改完成后记录同步的撤销和重做回调。高频节点位移可以只保留 ID 和坐标，与创建、删除等操作的场景快照共用历史栈。回调返回 `false` 或抛错时保留原记录，允许修复后重试。
