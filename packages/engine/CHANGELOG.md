# @vis/engine

## 0.7.1

### Patch Changes

- [#17](https://github.com/weiliang0121/rendx/pull/17) [`f2a70f3`](https://github.com/weiliang0121/rendx/commit/f2a70f390f2e43af07ead104477a140e7abc35f6) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 开启 `Layer.dirtyRect` 后，内置 Canvas 后端可分区重绘最多四个同时变化的节点，清除范围接近时自动合并。大量节点同时变化时沿用单区或整层绘制，默认设置不变。

  多图挂载按已有层级查找空位并插入图层，减少中间集合和重复排序，保持同级图层的注册顺序。创建图层时传入非有限索引会抛出 `RangeError`。

## 0.7.0

### Minor Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 动画支持暂停、恢复、取消、直接完成和一次性完成回调。文字形状可按换行符或指定宽度分行，Canvas 与 SVG 共用逐行布局、测量与拾取范围，场景快照保留排版选项。

  `TextShape.options` 原先继承了接受任意参数的空实现。现在只接受一个可选的排版对象。请移除原先传入的占位参数，使用 `options({ maxWidth: 120, lineHeight: 20 })` 设置排版，使用 `options()` 恢复单行。

  App 新增 touchAction 和 app:mount 挂载通知。指针工具可识别次触点，并在捕获丢失、页面隐藏或窗口失焦时清理手势。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 图层新增可选的拾取网格索引 `spatialIndex` 与 Canvas 局部重绘 `dirtyRect`，默认关闭。快照保留两项设置。修复分组改变层级后提前拾取导致下一帧绘制顺序过期的问题。

  CanvasRenderer 新增 `pixelRatio` 和 `drawRegion()`。局部绘制按设备像素对齐边界，保留相交节点的绘制顺序。无法可靠限定区域时引擎回退到整层绘制。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增 `AppConfig.lazyLayers` 和 `Layer.hasRenderer`。按需模式推迟创建空层的渲染器，保留图层顺序、拾取和快照行为。默认分配方式不变。图表静态导出在内部启用按需模式，跳过空层。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 统一场景与图层的坐标换算，修复调整尺寸后缩放丢失、裁剪区拦截点击和渐变区域未随图形更新的问题。同页的 SVG 实例分别管理渐变与裁剪定义。

  Graphics 新增 `localToWorld()` 和 `worldToLocal()`。场景变换不可逆时，`Scene.position()` 返回 `null`，直接解构返回值的调用方需先判空。快照保留普通层、组和节点的基准矩阵与独立变换设置。新增 `bindPointerEnd()` 和 `matchesPointer()` 以统一指针手势的结束与取消。插件可通过 `beforeRestore()` 和 `afterRestore()` 结束旧手势并重绑引用，安装失败后可以重试。

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复静止场景中的延迟动画、裁剪收尾、弧线和扇形动画的零值终点。文本属性变化后刷新测量与拾取范围。复用初始样式的节点独立保存顶层属性。

  Canvas 在低像素比下完整清屏。SVG 与图表静态 SVG 省略填充时留空，原先依靠默认黑色填充的图形请显式设置 `fill`。新增 `svgPaintAttributes()`，将填充与描边的重叠透明度对齐 Canvas。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 清场时释放渲染队列中的旧节点，清场和恢复快照后停止向旧节点派发悬停事件。无图层的 Scene 可直接拾取最新节点。合并大图层队列时避免超出函数参数个数上限。

  直接使用 SvgRenderer 时，`clear()` 会重置绘制属性，避免继续引用上一帧的渐变和裁剪。每帧请在 `clear()` 后重新调用 `setAttributes()`。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复指针移入和移出事件丢失坐标、时间戳和派生标记的问题。`display: false` 的叶节点延后处理几何和样式更新，恢复显示后再测量与绘制。

  帧回调中清场或销毁应用后，旧帧不再继续调度。销毁会重置 `mounted`，插件清理抛错时仍释放其余资源，再抛出首个异常。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增 `App.unuse(plugin)`，可按实例卸载插件并回收安装期间登记的资源。卸载时保留用户预建层与仍被其他插件声明的图层。插件可通过 `validateInstall(app)` 在资源分配前检查安装条件。
- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-canvas@0.3.0
  - @weiliang0121/rendx-core@0.3.0
  - @weiliang0121/rendx-svg@0.2.2
  - @weiliang0121/rendx-path@0.2.3
  - @weiliang0121/rendx-interpolate@0.1.4
  - @weiliang0121/rendx-ease@0.1.4
  - @weiliang0121/rendx-shape@0.1.5

## 0.6.1

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复 Node TypeScript 项目在严格检查发布声明时遇到的 EventEmitter 类型错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-bounding@0.2.1
  - @weiliang0121/rendx-canvas@0.2.1
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-ease@0.1.3
  - @weiliang0121/rendx-interpolate@0.1.3
  - @weiliang0121/rendx-path@0.2.2
  - @weiliang0121/rendx-shape@0.1.4
  - @weiliang0121/rendx-svg@0.2.1

## 0.6.0

### Minor Changes

- [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40) - feat(engine): `Plugin.clear` 生命周期、`Scene.viewMatrix` 只读 getter，修掉重名失败后的半挂节点

  - **新增 `Plugin.clear?()`**：`app.clear()` 清完全部层之后逐个调用。层里的节点已经被摘掉，
    插件持有的常驻节点（选框 / 提示框 / 预览线这类池化对象）引用随之失效；不通知的话，
    插件会继续往一个离层的组里加东西——不报错，也永远画不出来。
    `app.dispose()` 不再经过 `clear()`：插件马上就要被释放，没必要先重建一遍。
  - **新增 `Scene.viewMatrix`**：只读副本，是 App 在 `mount()` / `resize()` 时按 renderer 的
    `viewport` 写进 `setMatrix()` 的那一层。`viewport` 不是默认值时 1 个场景单位对应多个像素，
    按屏幕像素表达位移的代码要先用它除回场景单位。
  - **修 `add()` / `unshift()` 重名抛错**：名字检查从「插入之后」提到「插入之前」。此前抛错会留下
    一个已挂上、却没进名称索引的节点——调用方以为没加成，画面上却多了一个，`find(name)` 又仍指向旧节点。

- [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617) - feat(engine): 新增解除裁剪与子节点插入位置；导出与命中行为对齐

  ## 新增
  - `Attributes.unclip()`：与 `clip()` 配对。裁剪是「节点额外带一份引用」，解除时必须把引用与 `values.clipPath` 一起清掉；只删值会留下悬空字段，下一帧被别的路径认领。
  - `Graphics.add(child, index)`：可指定插入位置。绘制顺序就是 `children` 顺序，晚到的节点插回自己那一段；越界或负数按追加处理（算错位置时，「放最上层」比抛错更好查）。

  ## 行为变化（升级前请核对）
  - `App.toCanvas()` 只支持 canvas 后端。遇到 SVG 后端的层直接抛错并指出层名——SVG 是矢量 DOM，同步合成需要先把它光栅化，静默返回一张缺层的图更难查。
  - `App.toJSON()` 不再包含插件的层。这些层是插件状态的投影，由各插件的 `serialize()` 负责重建；存进快照会在恢复时与插件重建的内容重叠，并把插件持有的层换掉。
  - view 矩阵只挂在 `Scene` 上：`App` 把事件层的 `viewMatrix` 写进 `scene.setMatrix()`，所有非独立变换层共享它。`Scene` 覆写 `setMatrix()` / `updateMatrix()` 时清掉逆矩阵缓存，所以逐层再设一次不再必要。
  - `Node.hit()` 跳过不可见节点（`renderable()` 为假，即 `visible` 或 `display` 为 false）。`visible=false` 的语义就是「没画出来」，能命中一个看不见的东西只会让调用方困惑。

- [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568) - feat(engine): 可见性改为沿父链求值；修复删节点后的残影与 stopPropagation 失效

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

- [`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98) - refactor(engine): 删掉零调用的便利方法与死兜底

  这些方法在全仓（含测试、playground、bench、文档）零调用，也不在文档的变换一节里，
  留着只是让「哪个才是设置变换」这个问题多六个可选答案：

  - `Graphics.is(name)`：`name` 本来就是可选字段，判断类型用 `shapeType` / `type`；
    同一类的 `equals(target)` 有内部调用，保留
  - `Graphics.translateX` / `translateY` / `rotateZ` / `scaleX` / `scaleY` / `scaleXY`：
    都是「在当前值上累加」的变体。真正被用的增量入口只有 `translateXY`（zoom 拖拽平移），
    保留它；其余六个从未被调用过，也没有文档

### Patch Changes

- [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03) - `BoundingBox.fromPoints()` 的端点顺序不再影响结果

  它接受的是「两个对角点」，但实现直接算 `x2 - x1`，传进来的点若是反序就得到负宽高。
  负宽度下 `right < x`，而 `containsPoint` 判的是 `x <= px <= right`，于是这样的盒子
  永远不包含任何点——从右往左画的线（`LineShape.from(10, 20, -5, 40)`）命中不到，
  包围盒裁剪也会把它当空盒丢掉。

  现在按 min/max 归一化，宽高恒为非负。已按 min/max 显式传参的调用方（弧、扇形、
  曲线、多边形、面积）结果不变。

- [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03) - 三处「失败被当成别的错误」的修正

  - `rendx-dom` 删掉静态字体表兜底：`getTextBoundingBoxByStatic()` 与 `fonts/` 下三张表
    只有键名、没有字形数据，任何真实文本走进去都只能抛错。`getTextBoundingBox()` 现在在
    没有 `OffscreenCanvas` 的环境（Node / SSR）直接返回 `null`；`omitText()` / `splitText()`
    量不出宽度就原样返回，不截断也不折行。
  - `createSVGGradient()`：渐变 DSL 里颜色写成 `'#000'`，解析时把引号一起留进了
    `stop-color`。带引号的值浏览器当无效色，DSL 写法的渐变每个色标都退回默认黑。
    现在去掉首尾单引号。
  - `ClipBoxTransform.interpolate()`：没调过 `box()` 时 `#generatePath()` 会提前返回，
    紧接着却去读还空着的内部 Path，抛 `Cannot read properties of null`。现在没有包围盒就直接返回。

- [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5) - chore: 包名迁到 `@weiliang0121` scope

  所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

  ## 升级

  把依赖与 import 里的包名换成带 scope 的：

  ```diff
  - import {App} from 'rendx-engine';
  + import {App} from '@weiliang0121/rendx-engine';
  ```

  不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。

- Updated dependencies [[`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568)]:
  - @weiliang0121/rendx-bounding@0.2.0
  - @weiliang0121/rendx-canvas@0.2.0
  - @weiliang0121/rendx-core@0.2.0
  - @weiliang0121/rendx-ease@0.1.2
  - @weiliang0121/rendx-interpolate@0.1.2
  - @weiliang0121/rendx-path@0.2.1
  - @weiliang0121/rendx-shape@0.1.3
  - @weiliang0121/rendx-svg@0.2.0

## 0.5.0

### Minor Changes

- [`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa) - 新增 InteractionManager 交互管理器
  - `app.interaction` 提供结构化的插件协调机制
  - 通道锁（Channel Lock）：`pointer-exclusive` 通道，同一时刻仅允许一个插件持有锁
  - 优先级抢占：按注册优先级决定锁的获取顺序（connect=15 > drag=10 > selection=5）
  - Element Traits 查询：`registerTraitProvider` / `queryTraits` 支持声明式元素能力查询
  - 插件注册/注销/锁获取/释放完整生命周期管理

## 0.4.1

### Patch Changes

- [`f7a3d1b`](https://github.com/weiliang0121/rendx/commit/f7a3d1ba29eb94cf4dc2b825b0e04d0a74f1eb7f) - fix: 修复渲染管线脏标记相关的三个 bug
  - Graphics.remove() 未清除 child.parent，导致子节点仍持有旧父引用
  - pick() 调用 getQueue() 时会清除子树的渲染脏标记，导致后续渲染帧跳过重绘
  - sign() 中 display 检查优先于 dirty 检查，导致 setDisplay(false) 后层级无法感知变更

## 0.4.0

### Minor Changes

- [`f1cb892`](https://github.com/weiliang0121/rendx/commit/f1cb892ad9f30e7760b804e886718f15bbdff51f) - feat(engine): PathShape 新增 box() 包围盒计算；App 新增光标管理 API

  ### PathShape.box()
  - PathShape 通过 `pathBBox()` 解析 d 字符串计算包围盒
  - `from(d)` 现在正确设置 `needUpdate` 标记触发包围盒重算
  - `getWorldBBox()` 对 path 类型节点不再返回 null

  ### App 光标 API
  - `app.setCursor(cursor: string)` — 设置容器鼠标光标样式
  - `app.resetCursor()` — 重置光标为默认值

  新增 path-shape.test.ts 测试（5 个用例）

### Patch Changes

- Updated dependencies [[`f1cb892`](https://github.com/weiliang0121/rendx/commit/f1cb892ad9f30e7760b804e886718f15bbdff51f)]:
  - rendx-path@0.2.0
  - rendx-canvas@0.1.1
  - rendx-shape@0.1.2
  - rendx-svg@0.1.1

## 0.3.0

### Minor Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 增强插件系统与引擎核心能力：
  - App 类新增集中状态管理、事件总线（bus）、`acquireLayer` 插件层分配、全局序列化协议
  - 插件接口重构，支持 zIndex 全局排序与冲突解决
  - 新增 `Scheduler` 调度器模块
  - 序列化协议微调
  - 新增插件系统、调度器、序列化与历史记录基准测试

### Patch Changes

- Updated dependencies [[`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62)]:
  - rendx-bounding@0.1.1
  - rendx-canvas@0.1.1
  - rendx-core@0.1.1
  - rendx-ease@0.1.1
  - rendx-interpolate@0.1.1
  - rendx-path@0.1.1
  - rendx-shape@0.1.1
  - rendx-svg@0.1.1

## 0.2.0

### Minor Changes

- [`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c) - 发布第一个正式版本

### Patch Changes

- Updated dependencies [[`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c)]:
  - rendx-interpolate@0.1.0
  - rendx-bounding@0.1.0
  - rendx-canvas@0.1.0
  - rendx-shape@0.1.0
  - rendx-core@0.1.0
  - rendx-ease@0.1.0
  - rendx-path@0.1.0
  - rendx-svg@0.1.0

## 0.1.0

### Minor Changes

- 03f0d74: 发布准备：
  - 所有包添加 license、description、repository、homepage、keywords 元数据
  - 添加 MIT LICENSE 文件
  - 更新 README.md（完整架构图、快速上手、徽章）
  - 添加 GitHub Actions CI/CD 及 GitHub Pages 部署工作流

### Patch Changes

- 03f0d74: 修复多个引擎 bug：
  - RoundShape 的 ry 参数现在可选，默认与 rx 相同（符合 SVG 规范）
  - 图片加载完成后自动触发重新渲染（imageLoader.onChange）
  - 修复 repeat 动画在重复周期后停止的问题
  - Attributes.useTransform() 改为实际创建 AttributeTransform 实例
- Updated dependencies [03f0d74]
  - @dye/core@0.0.1
  - @dye/bounding@0.0.1
  - @dye/path@0.0.1
  - @dye/ease@0.0.1
  - @dye/interpolate@0.0.1
  - @dye/shape@0.0.1
  - @dye/canvas@0.0.1
  - @dye/svg@0.0.1

## 1.0.17

### Patch Changes

- Updated dependencies
  - @vis/shape@1.0.7
  - @vis/canvas@1.0.7
  - @vis/svg@1.0.1

## 1.0.16

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.8
  - @vis/canvas@1.0.7
  - @vis/interpolate@1.0.6
  - @vis/shape@1.0.6
  - @vis/svg@1.0.1

## 1.0.15

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.7
  - @vis/canvas@1.0.6
  - @vis/interpolate@1.0.5
  - @vis/shape@1.0.5
  - @vis/svg@1.0.1

## 1.0.14

### Patch Changes

- 增加动画的重复机制
- Updated dependencies
  - @vis/ease@0.0.4

## 1.0.13

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.6
  - @vis/canvas@1.0.5
  - @vis/interpolate@1.0.4
  - @vis/shape@1.0.4
  - @vis/svg@1.0.1

## 1.0.12

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.5
  - @vis/canvas@1.0.4
  - @vis/interpolate@1.0.3
  - @vis/shape@1.0.3
  - @vis/svg@1.0.1

## 1.0.11

### Patch Changes

- 添加resize方法
- Updated dependencies
  - @vis/canvas@1.0.3
  - @vis/renderer@1.0.1
  - @vis/svg@1.0.1

## 1.0.10

### Patch Changes

- Updated dependencies
  - @vis/shape@1.0.2
  - @vis/util@1.0.4
  - @vis/canvas@1.0.2
  - @vis/svg@1.0.0
  - @vis/interpolate@1.0.2

## 1.0.9

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.3
  - @vis/canvas@1.0.1
  - @vis/interpolate@1.0.1
  - @vis/shape@1.0.1
  - @vis/svg@1.0.0

## 0.4.0

### Minor Changes

- adb78c3: 1.新增路径几何体；

## 0.3.1

### Patch Changes

- Updated dependencies [7204be8]
- Updated dependencies [7204be8]
- Updated dependencies [7204be8]
  - @vis/util@0.2.0
  - @vis/shape@0.2.0
  - @vis/canvas@0.1.6

## 0.3.0

### Minor Changes

- c68b9de: 1.变更渲染引擎-全局事件注册机制

### Patch Changes

- Updated dependencies [449bf49]
  - @vis/util@0.1.0
  - @vis/canvas@0.1.5
  - @vis/shape@0.1.1

## 0.2.1

### Patch Changes

- c72663a: 1.修复场景图父节点 needUpdate 时，子节点没有自动设置为 needUpdate 的问题；

## 0.2.0

### Minor Changes

- ad67c79: 1.增加多边形几何体

## 0.1.1

### Patch Changes

- Updated dependencies [75c4088]
  - @vis/canvas@0.1.4

## 0.1.0

### Minor Changes

- 6bf0cc6: 1.line gometry 增加 closed 属性，允许线条闭合;

### Patch Changes

- Updated dependencies [6bf0cc6]
- Updated dependencies [6bf0cc6]
  - @vis/shape@0.1.0
  - @vis/canvas@0.1.3

## 0.0.6

### Patch Changes

- 2003f75: 1.修复 node 结点没有计算 zIndex 的问题

  2.更改 PolarLineGeometry 命名为 ArcLineGeometry

## 0.0.5

### Patch Changes

- Updated dependencies [33f11b2]
  - @vis/shape@0.0.4

## 0.0.4

### Patch Changes

- 1.更新工作流程后的一次工程更新
- Updated dependencies
  - @vis/bounding@0.0.3
  - @vis/canvas@0.1.2
  - @vis/gradient@0.0.3
  - @vis/path@0.0.3
  - @vis/renderer@0.0.3
  - @vis/shape@0.0.3
  - @vis/style@0.0.3
  - @vis/svg@0.0.3
  - @vis/util@0.0.3

## 0.0.3

### Patch Changes

- 更新package.json配置项
- Updated dependencies
  - @vis/bounding@0.0.2
  - @vis/gradient@0.0.2
  - @vis/renderer@0.0.2
  - @vis/canvas@0.1.1
  - @vis/shape@0.0.2
  - @vis/style@0.0.2
  - @vis/path@0.0.2
  - @vis/util@0.0.2
  - @vis/svg@0.0.2

## 0.0.2

### Patch Changes

- Updated dependencies
  - @vis/canvas@0.1.0
