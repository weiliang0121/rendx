# 插件总览

插件为同一个场景添加业务行为。先用 [引擎快速开始](/guide/getting-started)创建场景，再选择所需插件；完整接线见[交互图编辑器教程](/guide/interactive-editor)。

## 选择插件

| 插件                            | 职责                         | 底层资源                     |
| ------------------------------- | ---------------------------- | ---------------------------- |
| [Graph](./graph)                | 元素类型、位置、边依赖与恢复 | 默认层上的节点组和边组       |
| [Selection](./selection)        | 点选、多选、框选、悬停       | `selection` 层               |
| [Drag](./drag)                  | 位置写入、约束与多选拖拽     | 指针独占通道                 |
| [Connect](./connect)            | 端口解析、预览与建边         | 指针独占通道、`selection` 层 |
| [History](./history)            | 显式保存快照，撤销与重做     | App 序列化                   |
| [Zoom](./zoom)                  | 缩放、平移与适配视图         | 场景矩阵                     |
| [Grid](./grid)                  | 点阵背景                     | 独立背景 Canvas              |
| [Minimap](./minimap)            | 缩略图与视口导航             | 独立 DOM 容器与 Canvas       |
| [Chart](/chart/getting-started) | 从数据生成图形、坐标轴和提示 | 五个图表层                   |

## 安装与协作

挂载 App 后使用 `app.use(plugin)`。Grid、Minimap 和 Zoom 在安装时需要挂载容器。Selection 和 Connect 都声明 `selection` 层，安装时由 App 获取或创建该层。Graph 的元素类型须在第一次添加或恢复图元素前注册。

- **指针锁**协调同一手势。Chart 刷选、Connect、Drag 和 Selection 的优先级依次为 25、15、10、5。插件生命周期应负责释放锁。详见 [InteractionManager](/api/interaction)。
- **元素特征**描述节点是否可选、可拖或可连。Graph 注册 trait 提供者，交互插件通过 `app.interaction.queryTraits()` 查询。
- **事件和状态**通过 `app.bus` 与 `app.getState()` 暴露给宿主。插件事件的签名在对应包参考中。接入 [History](./history) 时，宿主在 `drag:start` 与 `connect:start` 中调用 `history.begin()` 暂存快照，手势成功后提交，取消时丢弃。

## 清空与释放

`app.clear()` 清空引擎层，再调用插件的 `clear()`。Graph 重建容器并保留类型注册；Selection 清空交互状态并恢复覆盖层容器；Connect 清理进行中的手势和连线节点；Chart 保留数据与配置并重算图表；Minimap 重绘缩略图。History 的栈由插件自行管理，清空操作可在调用前保存快照。

`app.dispose()` 结束 App 生命周期并释放插件。自行实现插件时，在 `dispose()` 中清理注册到浏览器对象上的监听器。完整生命周期见 [Plugin API](/api/plugin)。
