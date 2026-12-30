---
'@weiliang0121/rendx-connect-plugin': patch
'@weiliang0121/rendx-drag-plugin': patch
'@weiliang0121/rendx-selection-plugin': patch
'@weiliang0121/rendx-zoom-plugin': patch
'@weiliang0121/rendx-grid-plugin': patch
---

修复缩放和快照恢复后的普通连线，清场、恢复和指针中断时结束旧手势。空格和中键平移独占指针操作，避免同时拖动节点。网格拒绝无效间距，并在过密时限制单帧绘制量。
