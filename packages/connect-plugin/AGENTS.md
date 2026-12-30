# rendx-connect-plugin 维护指南

解析端口、跟踪指针、绘制预览并完成连线。

## 源码地图

| 入口                             | 职责                               |
| -------------------------------- | ---------------------------------- |
| [`connect.ts`](./src/connect.ts) | 手势状态、命中与吸附、建边与同步。 |
| [`types.ts`](./src/types.ts)     | 选项、连线记录和事件负载。         |

## 修改约束

- 优先读取 connectable trait；函数可从元素分组解析端口。端点依赖 Graph 的元素和 trait。
- 通过 pointer-exclusive 协调连线，优先级为 15。按发起指针跟踪移动和捕获丢失。先清理预览、状态和锁，再发送完成或取消事件，允许回调同步卸载。
- 吸附候选用 `renderable()` 检查有效可见性。事件的 `origin` 和 `cursor` 是场景坐标，`anchor` 和预览端点使用画布像素。
- 图模式按 edgeType 调用 Graph 建边。普通连线在世界矩阵更新后调用 `syncConnections()`，把端口位置转换到连线父节点的坐标系。
- 普通连线通过连接 ID、元素 ID 和端口标识恢复。旧快照只记录运行时 UID 时保留静态线条，避免误绑其他端口。

## 验证

从仓库根目录运行 `pnpm test packages/connect-plugin/tests`。

| 测试                                                       | 覆盖内容                                   |
| ---------------------------------------------------------- | ------------------------------------------ |
| [`connect-plugin.test.ts`](./tests/connect-plugin.test.ts) | 手势、端口解析、去重、自动建边及生命周期。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/connect-plugin.md) · [版本记录](./CHANGELOG.md)
