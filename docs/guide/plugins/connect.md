# Connect：端口连线

Connect 在 Graph 元素之间处理连线手势。先注册图的节点类型，再设置端口和边的表现。包含完整导入、注册与操作步骤的代码见[编辑器教程](/guide/interactive-editor#连线并更新边)。

## 定义端点

插件在指针按下时从命中节点沿父链寻找元素，根据 `connectable` 判定端点；移动时从图元素收集吸附候选。拖动端口时显示预览线，释放指针时使用吸附到的目标。Escape 或在无目标处释放会取消操作。

| `connectable` 值        | 行为                                       |
| ----------------------- | ------------------------------------------ |
| `true`                  | 元素整体可连接，默认使用包围盒中心作为锚点 |
| `false`                 | 元素不参与连线                             |
| `(group) => Graphics[]` | 连接到函数返回的具体端口                   |

节点默认可连，边默认禁用连线。若还需拖动卡片，建议只让端口参与连线，把卡片主体留给 Drag。具体端口由元素的渲染函数创建，并由 trait 解析。

## 完成连接

| 配置            | 完成时的行为                                                         |
| --------------- | -------------------------------------------------------------------- |
| 有 `edgeType`   | Graph 用已注册的边定义创建元素。默认数据包含两端 id 和适用的端口数据 |
| 未设 `edgeType` | 插件添加普通 `line` 节点。两端移动后由应用调用 `syncConnections()`   |

两种模式均依赖 Graph 提供端点。可通过 `canConnect` 限制连线，通过 `anchor` 和 `previewPath` 控制预览，通过 `edgeFactory` 返回传给 `graph.add()` 的完整边数据。

## 与其他插件协作

Connect 使用 `pointer-exclusive`，优先级为 15。Selection 和 Drag 共用这个通道，端口按下开始连线时，锁可避免同一手势触发框选或拖拽。接入 [History](./history) 时，在 `connect:start` 暂存快照，在 `connect:complete` 提交。取消或跳过重复边时，收到 `connect:cancel` 后丢弃暂存。

完整选项、事件负载与连接记录见 [Connect 包参考](/packages/connect-plugin)。
