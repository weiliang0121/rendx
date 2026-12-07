---
'@weiliang0121/rendx-graph-plugin': minor
---

`register()` 接受任意数据类型的元素定义，不再需要 `as never`

`ElementDef` 是 `NodeDef<NodeBase> | EdgeDef<EdgeBase>`，而 `render` 的 data 参数在逆变位置，
所以 `createNode<CardData>(...)` 的返回值**不能**赋给 `register(name, def: ElementDef)`——
strictFunctionTypes 下这是个真实的类型错误，之前只能在调用处写 `graph.register('card', Card as never)`。

新增导出 `AnyElementDef = NodeDef<any> | EdgeDef<any>`，`register()` 与内部的类型表都改用它：
注册表本来就是「按名字查、数据由调用方给」的异构容器，类型在入口处已经丢掉。
`ElementDef` 保留原义，想表达「默认数据类型」时仍然用它。这是宽化，调用方无需改动。
