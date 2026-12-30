# 图编辑器示例

Playground 中的图编辑器是同一个 App 组合八个插件的完整应用。可以创建与移动节点、从端口连线、框选、复制粘贴、撤销与重做，并通过缩放和小地图查看视图范围。

[在线运行图编辑器](https://weiliang0121.github.io/rendx/playground/basic/editor.html)

## 本地运行

```bash
pnpm install
pnpm --filter rendx-playground dev
```

打开开发服务器的 `/basic/editor.html`。想从最小应用开始，先完成[交互图编辑器教程](/guide/interactive-editor)。

## 按一次操作阅读源码

| 操作       | 实现                                                                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 创建卡片   | 应用生成业务 id，将类型和初始坐标传给 Graph。卡片的背景、标题和端口由[节点定义](https://github.com/weiliang0121/rendx/blob/main/playground/basic/src/editor/nodes.ts)绘制                    |
| 点击与框选 | Selection 通过 `hitDelegate` 将叶子命中解析到元素。边的高亮形状由 `renderOverlay` 提供                                                                                                       |
| 拖动卡片   | Drag 更新元素坐标，Graph 沿依赖索引重绘关联边                                                                                                                                                |
| 从端口连线 | Connect 解析端口并显示预览，成功时添加边。路径、箭头和命中区域由[边定义](https://github.com/weiliang0121/rendx/blob/main/playground/basic/src/editor/edges.ts)生成                           |
| 撤销或重做 | 拖拽结束后用 `history.record()` 记录节点 ID 和起止坐标。连线用 `history.begin()` 暂存快照，成功后才提交。创建、删除与清空前调用 `history.push()`。回放移动时按 ID 查找当前节点，兼容快照重建 |
| 导航       | Zoom 更新场景矩阵；应用通过回调刷新 Minimap 并更新缩放显示。Grid 使用独立背景画布                                                                                                            |

完整的插件配置、事件接线、快捷键与工具栏代码在[应用入口](https://github.com/weiliang0121/rendx/blob/main/playground/basic/src/editor/main.ts)。

## 应用与引擎的分工

编辑器在快捷键触发撤销、重做或其他编辑前调用 `drag.cancel()` 和 `connect.cancel()`。这样可以先回滚临时位移、丢弃未提交的连线快照，再执行下一步。空格加拖拽或鼠标中键平移视口，小地图只显示范围。

Graph 管理节点和边的生命周期，选择与连线插件消费元素 trait。编辑器给每类节点定义可连接端口，给边定义贝塞尔路径。工具栏、剪贴板、快捷键、撤销时机和缩略图刷新属于应用接线。

独立插件的选项和事件见[插件总览](/guide/plugins/)。需要按相同结构建立自己的节点类型，参照[Graph 包参考](/packages/graph-plugin)。
