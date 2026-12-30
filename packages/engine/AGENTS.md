# rendx-engine 维护指南

组织场景图、渲染层、帧调度、事件、插件和快照。

## 源码地图

| 入口                                                                                                             | 职责                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| [`app.ts`](./src/app.ts)、[`plugin.ts`](./src/plugin.ts)、[`scheduler.ts`](./src/scheduler.ts)                   | 应用生命周期、帧钩子、插件状态和通知。 |
| [`core/`](./src/core/)、[`scene/`](./src/scene/)、[`shapes/`](./src/shapes/)、[`transforms/`](./src/transforms/) | 节点、几何、可见性、矩阵与动画。       |
| [`renderers/`](./src/renderers/)、[`events/`](./src/events/)、[`interaction.ts`](./src/interaction.ts)           | 渲染派发、事件传播、命中与通道锁。     |
| [`serialization.ts`](./src/serialization.ts)                                                                     | 场景快照、几何参数映射和恢复。         |

## 修改约束

- `App.render()` 同步绘制脏层。`App.advance(time)` 依次推进动画、通知自然完成、执行帧钩子并绘制。等待中的动画通过 `frame.pending` 保持调度，帧钩子返回 `true` 也能请求下一帧。修改后运行 `frame-contract.test.ts` 和 `pixel/render-contract.pixel.test.ts`。
- 自然完成回调在 `scene.tick()` 遍历后执行，允许回调摘除节点。`finish()` 同步提交终值，`cancel()` 保持当前值，暂停期间不请求帧。
- 文本布局按需开启。`TextShape.layout` 的逐行基线和范围由绘制、包围盒与拾取共用。快照只存原文和排版选项。
- 事件层保留多指指针事件，单指插件用 `isSecondaryTouch()` 过滤入口、`matchesPointer()` 过滤移动、`bindPointerEnd()` 处理结束与取消。派生悬停事件沿用本次移动的坐标和时间戳，传播状态各自独立。
- 视口矩阵写入 Scene 一次，调整尺寸时保留已有平移、旋转与缩放。独立变换层按自己的坐标工作。图元变更通过 shape.from() / options() 刷新包围盒与路径缓存。
- 坐标转换使用 `localToWorld()` 和 `worldToLocal()`。矩阵不可逆时，`worldToLocal()` 与 `Scene.position()` 返回 `null`，命中与事件派发应跳过此次输入。
- `visible`、`pointerEvents` 允许子级覆盖。`display=false` 跳过整棵子树的动画、几何更新、绘制与拾取，恢复显示时处理积累的更新。渲染和命中修改同时验证相同几何与坐标。
- `lazyLayers` 仅推迟非事件层的渲染器分配。检查空层用 `hasRenderer`，读取 `renderer` 会分配。验证尺寸、DOM 顺序、快照与卸载时运行 `lazy-layers.test.ts`、`pixel/lazy-layers.pixel.test.ts` 和 `pnpm bench:real chart-layers`。
- `Scene.layers` 按层级升序维护，同级层按注册顺序排列。`App.acquireLayer()` 在有序层表中查找空位，修改时核对重复层级和卸载后的空位。
- `DirtyRegion` 最多为四个变化节点分别保留旧范围。所有区域合并、扩张和检查完成后再清除像素。改动分区时核对跨帧复用、重叠、透明度和不同像素比。
- `Layer.spatialIndex` 和 `Layer.dirtyRect` 默认关闭。世界包围盒更新前先通知层，结构变化时释放索引和待重绘节点。改动范围计算、绘制顺序或后端时，对照 `pick-index.test.ts`、`dirty-rect.test.ts` 和 `pixel/dirty-rect.pixel.test.ts`，运行 `pnpm bench:real pick-index dirty-rect`。
- 恢复快照保留匹配的层和插件声明层，重建普通节点。基准矩阵与平移、旋转、缩放分开保存。旧快照缺少 `LayerJSON.transform` 时，保留已有层的变换。
- 安装失败时撤销本次安装创建的资源，保留共享层和其他订阅。插件的 `dispose()` 需要能处理未完成初始化的情况。
- `app:mount` 在挂载完成后通知提前安装的插件。销毁时跳过插件的 `clear()`，即使某个插件清理抛错也要继续释放资源。帧内清场或销毁后，旧帧不能重新调度。

## 验证

从仓库根目录运行 `pnpm test packages/engine/tests`。涉及真实渲染行为时运行 `pnpm test:pixel`。

| 测试                                                                                                                                                                                                 | 覆盖内容                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| [`animation-control.test.ts`](./tests/animation-control.test.ts)、[`pixel/animation-control.pixel.test.ts`](../../pixel/animation-control.pixel.test.ts)                                             | 动画中断、完成和回调时序。           |
| [`text-layout.test.ts`](./tests/text-layout.test.ts)、[`pixel/text-layout.pixel.test.ts`](../../pixel/text-layout.pixel.test.ts)                                                                     | 多行测量、绘制、拾取与快照。         |
| [`touch.test.ts`](./tests/touch.test.ts)、[`drag-plugin/tests/touch.test.ts`](../drag-plugin/tests/touch.test.ts)、[`pixel/touch.pixel.test.ts`](../../pixel/touch.pixel.test.ts)                    | 单指手势、系统取消和页面滚动。       |
| [`lifecycle-contract.test.ts`](./tests/lifecycle-contract.test.ts)、[`frame.test.ts`](./tests/frame.test.ts)、[`invalidation.test.ts`](./tests/invalidation.test.ts)                                 | 生命周期、帧推进与脏标记。           |
| [`graphics.test.ts`](./tests/graphics.test.ts)、[`events.test.ts`](./tests/events.test.ts)、[`canvas-hit.test.ts`](./tests/canvas-hit.test.ts)、[`interaction.test.ts`](./tests/interaction.test.ts) | 继承、事件、命中与通道锁。           |
| [`serialization.test.ts`](./tests/serialization.test.ts)、[`attributes-serialization.test.ts`](./tests/attributes-serialization.test.ts)                                                             | 快照数据、可见性和恢复。             |
| [`pixel/`](../../pixel/)                                                                                                                                                                             | 真实后端的渲染、裁剪、包围盒和命中。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/api/engine.md) · [版本记录](./CHANGELOG.md)
