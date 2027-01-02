# 场景图、坐标与帧

掌握[快速开始](./getting-started)中的 `App` 和 `Node` 后，可以用场景图管理多个图形的绘制顺序、变换和交互。

## 场景结构

```mermaid architecture
flowchart LR
accTitle: 场景图的对象层级
accDescr: App 持有 Scene，Scene 组织多个 Layer。Layer 可以持有 Group 和 Node，Group 的子节点可以继续嵌套。
  App --> Scene --> Layer
  Layer --> Group --> Child[子节点]
  Layer --> Node
```

| 对象    | 职责                                           |
| ------- | ---------------------------------------------- |
| `App`   | 管理渲染帧、挂载容器和插件                     |
| `Scene` | 持有渲染层，跨层收集绘制节点和查找命中目标     |
| `Layer` | 独立管理绘制队列与渲染器，按层级叠放和调度绘制 |
| `Group` | 持有子节点，向后代传播变换和状态               |
| `Node`  | 持有形状与样式，提供单个绘制单元               |

引擎创建 `default` 和透明事件层 `__event__`。`scene.add(child)` 追加到 `default`。使用 `layer.add(child, index)` 或 `group.add(child, index)` 指定子节点位置。同层还可用 `setZ()` 控制绘制顺序。

使用 `new App({ lazyLayers: true })` 时，事件层立即分配渲染器，其他层可以[按需创建渲染器](/api/engine#按需创建渲染器)。检查图层是否已分配时读取 `layer.hasRenderer`，直接读取 `layer.renderer` 会触发分配。

默认按层扫描命中、按层重绘。节点很多且经常查询时，可开启 `layer.spatialIndex`。Canvas 层每帧只有少量图形移动时，可以试用 `layer.dirtyRect`。两者的适用条件见[大图层的拾取与重绘](/api/scene#大图层的拾取与重绘)。

## 坐标与事件

节点的几何写在本地坐标中。渲染时，场景、层、组与节点的矩阵沿树向下组合。逻辑视口由 `viewport: [x, y, width, height]` 指定，视口映射在 `mount()` 和 `resize()` 时写入场景矩阵。独立变换的层可用于覆盖层或按像素布局的图表。

指针先到达透明事件层。`offsetX/Y` 是相对事件层的画布坐标，`worldX/Y` 经场景逆矩阵换算。引擎从上至下查找命中节点，再沿节点的祖先链派发捕获、目标和冒泡事件。详见[事件 API](/api/events)。

## 更新与绘制

1. `shape.from()` 或 `shape.options()` 更新几何，`attrs.set()` 等方法更新样式。
2. 层检查节点与变换的更新标记，刷新绘制队列和需要更新的几何。
3. 渲染器使用世界矩阵，并按形状的绘制命令执行 Canvas 2D 或 SVG 绘制。

`app.render()` 同步绘制脏层，不推进动画。`app.requestRender()` 安排下一次浏览器帧。动画等待延迟时会继续请求帧，静止的图层无需重绘。需要手动控制播放进度时，向 `app.advance(time)` 传入毫秒时间戳来推进一帧。详见 [App API](/api/engine#帧循环) 与[动画 API](/api/transforms)。

```mermaid
sequenceDiagram
accTitle: 浏览器帧内的调用顺序
accDescr: App 接到浏览器帧回调后推进场景动画，执行帧回调，更新场景矩阵，再绘制待更新的层。
  participant Browser as 浏览器
  participant App
  participant Scene
  participant Layer
  Browser->>+App: 帧回调
  App->>Scene: tick(time)
  App->>App: 执行动画自然完成回调
  App->>App: 执行帧回调
  App->>Scene: updateMatrix()
  App->>Layer: 绘制待更新的层
  App->>-Browser: 按需预约下一帧
```

## 可见性与命中

`visible` 和 `pointerEvents` 默认继承父级，显式布尔值可覆盖继承。`display: false` 会让整棵子树退出 tick、更新、绘制和命中。对于随交互频繁显隐的临时节点，可参考[覆盖层节点的复用](/guide/overlay-nodes)。

通过 `node.attrs.clip()` 裁剪节点后，`scene.pick()` 会在节点的局部坐标中检查裁剪路径。点击被裁掉的部分可以选中下层节点。`node.attrs.unclip()` 会解除裁剪。如果运行环境缺少 `Path2D` 或 `OffscreenCanvas` 的 2D 上下文，引擎会跳过非空裁剪路径的检查，矩形等图形仍按自身几何命中，此时裁剪区域外也可能选中该节点。

下一步可以通过[插件总览](./plugins/)选择所需交互，或者查阅[场景图 API](/api/scene)。
