---
'@weiliang0121/rendx-engine': minor
---

feat(engine): 可见性改为沿父链求值；修复删节点后的残影与 stopPropagation 失效

## 破坏性变更（升级前请核对）

- **可见性不再由父级「推」给子级。** `visible` / `display` / `pointerEvents` 现在是 getter，读到的是沿父链求出来的有效值。
  - `setVisible(v)` / `setPointerEvents(v)` 接受 `null`，表示回到「跟随父级」。
  - `setVisible` / `setDisplay` / `setPointerEvents` 的第二个参数 `bySelf` 删除。
  - `autoVisible` / `autoDisplay` / `autoPointerEvents` 三个字段删除。
  - `display` 是与关系：父级 `display=false` 时，子级自己设成 `true` 也不参与渲染（以前设过 `autoDisplay=false` 的子级可以逃出去）。
  - 新增 `ownVisible` / `ownDisplay` / `ownPointerEvents`，读自己这一层的值。
- **`renderer` 配置只收工厂函数。** `App({renderer: instance})` 现在会抛错，改成 `renderer: size => new MyRenderer(size)`。一个 App 有多个层，共用一个后端实例时后画的层会清掉先画的。
- **`imageLoader.onChange` 删除**，改用 `imageLoader.subscribe(fn)`（返回取消函数）。
- **`SimulatedEvent.stopPropagation()` 不再把 `bubbles` 置为 false。** 传播是否被叫停读 `propagationStopped`；`bubbles` 只表示这类事件本身冒不冒泡。
- **`Node.create()` 的类型名收窄为 `ShapeType`。** 传任意 `string` 不再通过编译；类型名来自运行时数据时先断言成 `ShapeType`。
- **`restoreFromJSON()` 保留层对象。** 名字与层级对得上的层只换内容，不再整层删了重建。
- **快照版本不认识时抛错**（`deserialize` / `restoreFromJSON` / `App.fromJSON`）。

## 修复

- 从层上摘掉节点后，如果下一帧之前发生过命中检测（一次 `pointermove` 就够），这次删除不会重绘，画面上留着已经不存在的节点。原因是 `getQueue()` 被命中与绘制共用，取队列时清了层的 `dirty`；现在队列缓存有自己的过期标记。
- 监听器里调 `stopPropagation()` 无效：每个节点拿到的是事件副本，停掉的只是副本。现在传播状态在副本之间共享，捕获阶段叫停后目标与冒泡阶段也不再触发。
- 页面上有多个 App 时，图片加载完成只有最后创建的那个重绘；App 销毁后回调仍然挂着。
- 节点从隐藏的组移到可见的组后仍然不可见。
- 圆弧、扇形与非线性插值曲线（`natural` / `cardinal` / `catmull-rom` 等）的包围盒比实际图形小，导致图形还看得见就被视口裁剪丢掉、或点在图形上却判成没点中。
- `App` 构造时不再直接持有传进来的配置对象，`resize()` 不会改到调用方手里那一份。

## 新增

- 命中检测先用缓存的世界包围盒预筛（含描边余量），5k 路径节点下单次命中从约 4.6ms 降到约 0.07ms。视口裁剪共用这份缓存。
- `Node.inViewport(width, height)`、`Graphics.worldMatrixVersion`。
- `Node<S>` 带形状类型：`Node.create('circle').shape` 是 `CircleShape`，`from()` 的参数在编译期检查。导出 `ShapeMap` / `ShapeType`。
- 序列化：`pointerEvents` 进快照；`rectBuffer` 可以存取；`data` / `attrs` / 点集深拷贝进出；存不下来的造型被跳过时 `console.warn` 一次。导出 `RENDX_JSON_VERSION`、`assertJSONVersion`、`deserializeLayerInto`。
- `imageLoader.failed(src)` / `delete(src)`；加载失败会报一句并放掉等待的回调。
- 绘制路径时把 Shape 作为 `PathSource` 交给后端，Canvas 后端复用缓存的 `Path2D`。
