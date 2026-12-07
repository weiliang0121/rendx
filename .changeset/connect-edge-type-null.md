---
'@weiliang0121/rendx-connect-plugin': patch
---

`edgeType` 允许显式传 `null`

内部一直是 `edgeType: string | null`（`options.edgeType ?? null`），但公开的选项类型只写了
`string`，于是「这里就是不要边类型」只能靠省略这个键来表达，写 `null` 会过不了类型检查。
类型跟着内部实际语义走：`edgeType?: string | null`。行为没变。
