---
'@weiliang0121/rendx-engine': minor
'@weiliang0121/rendx-svg': patch
---

统一场景与图层的坐标换算，修复调整尺寸后缩放丢失、裁剪区拦截点击和渐变区域未随图形更新的问题。同页的 SVG 实例分别管理渐变与裁剪定义。

Graphics 新增 `localToWorld()` 和 `worldToLocal()`。场景变换不可逆时，`Scene.position()` 返回 `null`，直接解构返回值的调用方需先判空。快照保留普通层、组和节点的基准矩阵与独立变换设置。新增 `bindPointerEnd()` 和 `matchesPointer()` 以统一指针手势的结束与取消。插件可通过 `beforeRestore()` 和 `afterRestore()` 结束旧手势并重绑引用，安装失败后可以重试。
