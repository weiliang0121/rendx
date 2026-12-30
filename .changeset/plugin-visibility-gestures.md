---
'@weiliang0121/rendx-selection-plugin': patch
'@weiliang0121/rendx-connect-plugin': patch
'@weiliang0121/rendx-minimap-plugin': patch
'@weiliang0121/rendx-zoom-plugin': patch
---

框选、连线吸附、小地图和视口适配跳过隐藏目标。框选也会跳过不响应指针的叶子节点。修复拖拽回滚或历史回放后选框位置滞后、复用自定义覆盖节点时裁剪范围未更新，以及重装 Zoom 后焦点缩放偏移的问题。

Connect 建边抛错时清理预览、端点和交互锁，发送取消事件供宿主丢弃暂存步骤，再抛出原始异常。
