---
'@weiliang0121/rendx-engine': minor
---

动画支持暂停、恢复、取消、直接完成和一次性完成回调。文字形状可按换行符或指定宽度分行，Canvas 与 SVG 共用逐行布局、测量与拾取范围，场景快照保留排版选项。

`TextShape.options` 原先继承了接受任意参数的空实现。现在只接受一个可选的排版对象。请移除原先传入的占位参数，使用 `options({ maxWidth: 120, lineHeight: 20 })` 设置排版，使用 `options()` 恢复单行。

App 新增 touchAction 和 app:mount 挂载通知。指针工具可识别次触点，并在捕获丢失、页面隐藏或窗口失焦时清理手势。
