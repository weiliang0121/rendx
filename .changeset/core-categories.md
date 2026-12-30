---
'@weiliang0121/rendx-core': patch
---

修复分类名与对象内置属性重名时的分组错误。在没有 DOM 的运行环境中，`isHTMLElement()` 返回 `false`。
