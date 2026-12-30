---
'@weiliang0121/rendx-history-plugin': minor
'@weiliang0121/rendx-connect-plugin': patch
'@weiliang0121/rendx-selection-plugin': patch
---

History 新增 `begin()` 和 `HistoryStep`，支持暂存操作前的快照，成功后提交，取消时保留重做记录。Connect 跳过重复边时会发出 `connect:cancel`。Selection 卸载时移除自己的覆盖层节点，支持与 Connect 共用图层时反复重装。
