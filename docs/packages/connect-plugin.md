# rendx-connect-plugin

处理 Graph 元素的连线手势、端口吸附与预览。使用流程见[连线指南](/guide/plugins/connect)。

## 安装

```bash
npm install @weiliang0121/rendx-engine @weiliang0121/rendx-graph-plugin @weiliang0121/rendx-connect-plugin
```

通过 `connectPlugin(options?)` 创建实例，再传给 `app.use()`。连线的源与目标由 Graph 的 `connectable` trait 提供。注册边类型并传入 `edgeType` 时创建 Graph 边；省略时创建普通线节点。

## ConnectPluginOptions

| 选项                                   | 类型                                                              | 默认值与行为                                |
| -------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------- |
| `canConnect`                           | `(source: Graphics, target: Graphics) => boolean`                 | 可选的端点校验                              |
| `allowSelfLoop`                        | `boolean`                                                         | `false`，控制同一元素内的连接（含不同端口） |
| `anchor`                               | `(target: Graphics) => Point`                                     | 返回画布坐标中的锚点，默认根据图形范围计算  |
| `edgeType`                             | `string \| null`                                                  | `null`，配置后按 Graph 的已注册类型建边     |
| `edgeFactory`                          | `(source: Graphics, target: Graphics) => Record<string, unknown>` | 默认生成 id、两端元素 id 和适用的端口数据   |
| `lineStyle`                            | `{stroke?: string; strokeWidth?: number}`                         | `'#999'` / 2，仅用于普通连线                |
| `previewStroke` / `previewStrokeWidth` | `string` / `number`                                               | `'#1890ff'` / 2                             |
| `previewDash`                          | `number[]`                                                        | `[6, 4]`                                    |
| `previewPath`                          | `(source: Point, target: Point) => string`                        | 自定义预览的 SVG 路径，默认直线             |
| `snapRadius`                           | `number`                                                          | 20，使用画布像素                            |
| `cursor`                               | `string`                                                          | `'crosshair'`                               |

插件从端口沿父链查询元素 id。吸附只考虑可见的候选端点，选择距指针小于 `snapRadius` 的最近候选。Graph 模式的重复连接检测按方向比较两端，使用具体端口时还比较端口数据。重复连接会触发 `connect:cancel`，不会新增边或触发 `connect:complete`。

未设置 `edgeType` 时，预览线使用画布像素，普通线的端点会换算到所属层的本地坐标。移动节点后，先调用 `app.render()` 或 `app.advance(time)` 更新世界矩阵，再调用 `syncConnections()`。插件会请求重绘。

使用历史记录时，普通线通过连接 ID、元素 ID 和端口标识重新绑定。建议为可重排的端口设置稳定的名称或 `data.id`。匿名端口的数据相同时按出现顺序区分。旧快照如果只记录了运行时 UID，恢复后会保留静态线条，无法重建端点绑定。

## ConnectPlugin

| 方法                   | 返回或行为                                                              |
| ---------------------- | ----------------------------------------------------------------------- |
| `isConnecting()`       | 是否正在连接                                                            |
| `getSource()`          | 起点 Graphics 或 `null`                                                 |
| `cancel()`             | 取消当前连接                                                            |
| `getConnections()`     | 普通连线的 `ConnectionRecord` 列表，每项为 `{id, line, source, target}` |
| `removeConnection(id)` | 移除普通连线                                                            |
| `syncConnections()`    | 用当前端点位置更新普通连线                                              |

## 事件与状态

| 事件                   | 负载                                     |
| ---------------------- | ---------------------------------------- |
| `connect:start`        | `{source, origin}`                       |
| `connect:move`         | `{source, cursor, snapTarget}`           |
| `connect:complete`     | `{source, target}`                       |
| `connect:cancel`       | `{source}`                               |
| `connect:edge-created` | `{id, source, target}`，创建普通线时发出 |

`origin` 和 `cursor` 使用场景坐标（`worldX / worldY`）。`anchor` 的返回值和 `previewPath` 的输入使用画布像素。`snapTarget` 为吸附到的 Graphics 或 `null`。`connect:connecting` 和 `connect:source` 可通过 App 状态读取。发出 `connect:complete` 或 `connect:cancel` 前已清空手势状态并释放锁，回调可从事件负载读取端点。连线预览使用共享的 `selection` 层。

[交互协调 API](/api/interaction)说明 `pointer-exclusive` 的获取与释放。
