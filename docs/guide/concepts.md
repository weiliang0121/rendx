# 核心概念：一次操作的路径

这一页只回答一个问题：指针落下以后，到下一帧画出来之前，中间发生了什么。把这条路径看清，插件的代码就不需要逐行读——它们都在这条路径上。

```text
pointerdown（原生事件）
  └─ 事件层：唯一接收指针的画布
      └─ clientX/Y → offsetX/Y（画布像素）→ worldX/Y（场景坐标）
          └─ Scene.pick()：最高层 → 队列末尾 → Node.hit()
              └─ 插件回调：改数据、改 translate、写 state
                  └─ Layer.sign() → getQueue() → 视口裁剪 → Renderer.draw()
```

## 结构：五个概念

`App` 是顶层控制器，持有 `Scene`、插件、事件观察器和一张 state 表。`Scene` 是场景根节点，本身也是 `Graphics`，它的子节点是所有 `Layer`。`Layer` 继承 `Group`，每个层有自己的 `Renderer` 和一张画布。`Group` 只做变换与子节点管理。`Node` 持有一个 `Shape` 和一组 `Attributes`，是唯一会被绘制的东西（`type === 3`）。

层的顺序由 `layerIndex` 决定，`Scene.layers` 始终按它排序。`App` 构造时建两个内置层：`default`（index 0）与透明的事件层 `__event__`（index 99999，排在最后）。构造入参 `layers` 里声明的层依次排在 default 之上；插件用 `acquireLayer()` 申请的层会按 `zIndex` 意图分配，遇到同名层直接复用，遇到冲突值往上挪一格。

`scene.add(node)` 是一个方便写法：它把节点转交给 `default` 层，而不是直接塞进场景根。想让节点出现在别的层，就对那一层调用 `add()`。

## 脏标记：谁决定重画

三个布尔值分管三件事。`dirty` 表示结构或渲染队列变了，需要重新遍历子树；`needUpdate` 表示自身的局部矩阵或形状/属性变了；`worldMatrixNeedUpdate` 表示世界矩阵需要重算。`Graphics.sign()` 把三者与子树合并成一个“这层要不要重画”的答案。

`Layer.sign()` 只是跳过了事件层。`App.render()` 先刷新场景矩阵（缩放插件会在外部改 `scene.translate/scale`，必须在这里同步），再逐层 `sign()`，脏的那层才 `draw()`。`draw()` 里 `update()` 递归刷新矩阵，`getQueue()` 在 `dirty` 时重排——遍历整棵树收集 `Node`，按 `ez`（父级 `ez` 加自身 `z`）排序——最后清脏标记并交给渲染器。

`requestRender()` 是异步版本：标脏、申请下一帧。`#frame()` 里先清标记再渲染，渲染完如果还有脏层，或者渲染期间又有人请求，才继续下一帧；否则彻底停掉。所以静态页面不会空转，动画结束也不需要手动停。

## 绘制：一次 draw 做什么

渲染器先在队列上做视口裁剪：用节点的 `worldMatrix` 变换本地包围盒的四个角，得到世界空间 AABB，与视口 `[0, 0, width, height]` 相交才保留。没有有效包围盒的节点（例如还没注入测量函数的文本）不会被裁掉，会一直画。

然后逐个节点：`save()`，有渐变或裁剪路径就先设，`setTransform(worldMatrix)`，`setAttributes(attrs.values)`，再按 `shape.command` 派发。派发表里只有 `text`、`circle`、`rect`、`line`、`path`、`image` 六项；圆角矩形、曲线、面积、多边形、扇形、弧、符号都返回 `path`，`rectBuffer` 也是 `path`。这就是“十几种形状、六条绘制命令”的由来。

属性为 `none` 或未定义时不填充也不描边，与 Canvas 默认的黑色填充不同。文本的可见性完全依赖 `fill`；包围盒取决于有没有注入测量函数（`TextShape.defaultMeasure`，通常接 `rendx-dom` 的 `getTextBoundingBox`，它走 OffscreenCanvas 的 `measureText`），不注入时文本既不可点、也不参与裁剪，但仍会被绘制。

## 事件：从原生指针到模拟事件

只有事件层接收原生事件。它是一张透明的画布，`pointer-events` 保持默认，其余层都是 `none`。`EventObserver` 绑定的原生事件很少：`pointermove`、`pointerdown`、`pointerup`、`click`、`wheel`；`pointerenter` / `leave` / `over` / `out` 是 `EventDispatcher` 从 `pointermove` 推导出来的。

每次事件都重新做一遍坐标与命中：`clientX/Y` 减去画布位置得到 `offsetX/Y`，再用 `Scene.position()` 的逆世界矩阵换成 `worldX/Y`；`Scene.pick(offset)` 从最高层往下，每层队列从后往前，`Node.hit()` 用逆矩阵换到节点本地坐标，`path` / `line` 用 `Path2D` 精确判定，其余形状用几何方法。

命中之后走三阶段：capture（从根到目标的父链倒序）、target、bubble。`eventPhase` 是模拟出来的，`composedPath()` 来自父子链，不来自 DOM。所以在节点上写 `on('click')` 会拿到三种坐标：`clientX/Y`、`offsetX/Y`、`worldX/Y`。

## 交互协调：一条指针流，多个插件

拖拽、连线、框选都要用 pointerdown 到 pointerup 这一段，不能同时生效。`app.interaction` 用一条命名通道解决：插件在安装时 `register` 自己参与的通道与优先级，操作开始时 `acquire`，结束时 `release`。

规则很短：通道空闲就拿到；自己已经持有就幂等返回；别人持有且自己优先级更高就抢占，被抢占方收到 `interaction:preempted`；否则失败。内置优先级是 chart 25（只在配了刷选时注册）、connect 15、drag 10、selection 5，所以从端口开始连线时不会被拖拽抢走，而刷选一旦开始，拖拽与连线都要让路。

除了锁，还有特征查询。`queryTraits(target)` 依次问每个 `TraitProvider`；图插件提供的那一个只按 `target.name` 查元素表（元素分组以 id 命名），命中后返回角色默认值与类型声明合并的结果——它不遍历父链，沿 parent 上溯到元素分组是插件自己做的事（`connect-plugin` 的 `#resolveConnectable` 就是如此）。节点默认可拖、可选、可连，边默认不可拖、位置由两端派生。选择和拖拽因此在不知道图插件存在的前提下，也能尊重“这条边不可拖”这样的声明。

## 坐标与独立变换

`Scene` 的世界矩阵承载缩放平移（缩放插件改的就是 `scene.translate/scale`），层默认继承它。`selection` 层是例外：`independentTransform = true`，世界矩阵直接用自己的，不乘父级；同时 `culling = false`、不接收指针。选框与悬停框因此可以按世界包围盒换算成屏幕坐标来画，缩放画布时线宽不会跟着变粗。连线插件的预览线挂在同一层，也享受这个性质。

`Renderer.viewMatrix` 是另一件事：它把逻辑视口 `[x, y, w, h]` 映射到画布像素。**它只挂在 `Scene` 上**——`App` 在 `mount()` / `resize()` 时把事件层的 `viewMatrix` 写进 `scene.setMatrix()`，层不再各自挂一份（节点世界矩阵是 `scene × layer × node`，层再挂一次就会把视口乘两遍，`viewport` 一旦不是默认值图形就会被放大两次）。改 `viewport` 等于改这块映射，不会影响节点的世界坐标。

## 状态、插件与快照

`app.setState()` 只能写插件在 `state` 数组里声明过的 key，未声明直接抛错；`use()` 时同名 key 由两个插件声明也会抛错。写入是同步的，通知是异步批量的，每个 key 对应一个 `state:<key>` 事件。这样插件之间不必互相引用，只需要约定 key 名。

`use()` 还做两件事：同名插件跳过并 `console.warn`，`layers` 声明自动创建或复用。插件的生命周期只有 `install`、`resize`、`serialize` / `deserialize`、`clear`、`dispose` 几个钩子，没有更细的调度。其中 `clear` 是 `app.clear()` 清完各层之后的通知：层里的节点已经没了，插件要把手里那些常驻节点（选框、提示框、预览线）的引用丢掉，下次按需重建。

序列化是整图快照：`toJSON()` 输出 `version: 1`、尺寸、每层的 `name/index/culling` 与子树、以及各插件的 `serialize()` 结果。插件声明过的层（`Plugin.layers`）不进快照——它们的内容是插件状态的投影，恢复时由插件自己重建。`restoreFromJSON()` 重建层、反序列化静态子树，再让每个插件的 `deserialize()` 接管。静态子树里没有渲染函数，图的元素只能靠注册表重建——这就是恢复前必须 `register()` 的原因。

## 包的分层

```text
Layer 0  零依赖
rendx-core        类型、数组与数学工具、IGraphicsRenderer 接口
rendx-bounding    包围盒
rendx-path        SVG 路径构建与解析
rendx-ease        缓动函数

Layer 1  只依赖 Layer 0
rendx-dom         DOM / SVG 元素与文本测量
rendx-curve       曲线插值

Layer 2  形状与插值
rendx-interpolate 数值 / 颜色 / 向量 / 矩阵插值
rendx-shape       形状生成（不绑定渲染器）
rendx-gradient    渐变解析

Layer 3  渲染实现
rendx-canvas      Canvas2D 渲染器
rendx-svg         SVG 渲染器

Layer 4  引擎
rendx-engine      场景图、事件、动画、序列化、插件协议
```

插件包之间没有 import，只通过 `getPlugin()`、`app.bus` 和 `interaction` 通信；依赖方向都是向下的引擎与底层包——多数只依赖 `rendx-engine`，`connect` / `drag` 还依赖 `rendx-core`，`selection` 还依赖 `rendx-core` 和 `rendx-bounding`，`chart` 还依赖 `rendx-core` 和 `rendx-ease`。这条规则让任何一个插件都可以不装，但也意味着契约是隐式的：插件改名，软感知就会静默失效。

## 下一步

想动手，读[教程](./getting-started)；想查精确签名与默认值，进 [API 参考](/api/engine)；想看八个插件同时在场的样子，读[图编辑器](/graph-editor)。
