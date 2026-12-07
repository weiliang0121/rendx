---
'@weiliang0121/rendx-connect-plugin': patch
---

修好 `connectable: true` 模式的重复边检测

判重里「两端都没有端口信息」用的是 `!data` 判断，而 `Graphics.data` 默认就是 `{}`——
`!{}` 恒为假，那条分支从来没进去过。结果是：节点级连接（`connectable: true`）连两次会
建出两条相同的边，而 PortResolver 模式反而正常——文档里写的「节点 ID 相同即为重复」只
在后一种模式下成立。

改为和 `#buildEdgeData` 用同一条判据：`data` 是**非空对象**才算有端口信息。空 `{}` 与
没有 `data` 现在是同一件事（都是「没有端口」），节点 ID 相同即判为重复；两端都带端口时
仍逐个比较端口 data。

纯引擎模式（无 graph-plugin）不受影响：那条路本来就不做重复检测。
