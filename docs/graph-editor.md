# 图编辑器示例

[运行图编辑器](https://weiliang0121.github.io/rendx/playground/basic/editor.html)，拖动「数据采集」卡片，查看连线如何跟随。点工具栏的「撤销」恢复位置。要在自己的应用中实现这套交互，见[图编辑器教程](/guide/interactive-editor)。

## 连接并移动两张卡片

1. 从左侧面板把「处理」和「条件」拖到画布空白处。点击卡片，左侧会显示 ID 和坐标。
2. 从「处理」右侧的圆形端口拖到「条件」左侧端口。松开后，底部状态栏的边数增加一条。
3. 移动「条件」。第一次撤销恢复位置，第二次撤销移除连线。点击「重做」恢复连线。
4. 从空白处拖出选框，框住两张卡片。按 Delete 或 Backspace，节点和关联边一起删除。

滚动滚轮平移，按住 Ctrl 或 ⌘ 滚动缩放。也可以按住空格或鼠标中键拖动画布。右下角的小地图显示当前视口，按 Ctrl 或 ⌘ 加 0 重置视图。

## 八个插件如何配合

| 操作         | 插件与应用的分工                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 创建节点     | 应用用 `app.scene.position()` 把落点换算为场景坐标，再把类型、ID 和位置交给 [Graph](/packages/graph-plugin)。                                     |
| 选择节点或边 | [Selection](/packages/selection-plugin) 通过 `hitDelegate` 找到所属元素。应用用 `renderOverlay` 加粗选中的边。                                    |
| 拖动卡片     | [Drag](/packages/drag-plugin) 跳过端口，移动卡片。Graph 更新关联边。                                                                              |
| 连接端口     | [Connect](/packages/connect-plugin) 预览路径并吸附端口。边定义提供贝塞尔路径、箭头和命中区域。                                                    |
| 撤销或重做   | [History](/packages/history-plugin) 记录移动前后的位置，或恢复编辑前的快照。                                                                      |
| 浏览画布     | [Zoom](/packages/zoom-plugin) 更新场景矩阵，应用刷新 [Minimap](/packages/minimap-plugin) 和缩放读数。[Grid](/packages/grid-plugin) 单独绘制背景。 |

可在 [Playground 的插件示例](/playground#图编辑器与插件)中分别修改拖动、连线或框选逻辑。

## 何时记录历史

- **拖动**结束且位置变化时，用 `history.record()` 记录节点 ID 和起止坐标。恢复快照会重建节点，回放时要按 ID 重新查找。
- **连线**开始时用 `history.begin()` 暂存快照。成功后调用返回对象的 `commit()`，取消时调用 `cancel()`。
- **增删节点或清空画布**前，用 `history.push()` 保存快照。

快捷键打断手势时，应用先调用 `drag.cancel()` 和 `connect.cancel()`，回滚临时位移并丢弃未提交的连线快照，再执行编辑。详见[历史插件指南](/guide/plugins/history)。
