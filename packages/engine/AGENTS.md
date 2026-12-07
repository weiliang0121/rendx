# rendx-engine

## 概述

场景图引擎，Rendx 的顶层包（Layer 4）。整合下层包，提供 2D 场景管理、多层渲染、交互事件、动画和序列化。

## 依赖

`rendx-bounding`, `rendx-canvas`, `rendx-ease`, `rendx-interpolate`, `rendx-path`, `rendx-shape`, `rendx-svg`, `rendx-core` + `gl-matrix` + `eventemitter3`

## 架构概览

```
App
 ├── Scene (type=1，场景图根节点)
 │    ├── Layer (type=4，分层渲染节点，每层持有独立 Renderer)
 │    │    ├── Group (type=2，分组容器)
 │    │    │    └── Node (type=3，叶子节点)
 │    │    │         ├── Shape (几何形状)
 │    │    │         └── Attributes (视觉属性)
 │    │    ├── getQueue() → z 排序渲染队列（缓存）
 │    │    ├── draw() → update + 视口裁剪 + renderer.draw
 │    │    └── Renderer (IGraphicsRenderer 封装)
 │    ├── layers: Layer[] — 多层管理
 │    ├── registerLayer / getLayer / removeLayer
 │    ├── pick(point) → 跨层命中检测
 │    └── position(point) → 逆矩阵坐标映射
 ├── EventObserver → EventDispatcher (事件系统)
 ├── Plugin 系统 (app.use)
 └── Serialization (toJSON / fromJSON)
```

**内置层**：App 构造时自动创建 `__event__`（透明事件层，z=99999）和 `default`（默认渲染层，z=0）。

## 导出模块

```typescript
// main.ts
export * from './core'; // Graphics, Shape, Attributes, isHit, imageLoader
export * from './scene'; // Scene, Group, Node, Layer
export * from './renderers'; // Renderer
export * from './shapes'; // 14 个 Shape 子类 + createShape
export * from './events'; // EventTarget, SimulatedEvent, EventDispatcher, EventObserver
export * from './app'; // App, AppConfig
export * from './transforms'; // BaseTransform, GraphicsTransform, AttributeTransform, ClipBoxTransform, ArcTransform, SectorTransform
export * from './serialization'; // serialize, deserialize, RendxJSON 等类型
export * from './plugin'; // Plugin 接口
export * from './interaction'; // InteractionManager, InteractionRegistration, TraitProvider, ElementTraits
```

## 核心模块

### core/ — 基础类

#### Graphics (`core/graphics.ts`)

场景图所有节点的基类，继承 `EventTarget`。

**类型编号**：

| type | 节点类型      |
| ---- | ------------- |
| 0    | Graphics 基类 |
| 1    | Scene         |
| 2    | Group         |
| 3    | Node          |
| 4    | Layer         |

**树操作**：`add`, `remove`, `removeChildren`, `unshift`, `find(name)`, `query(path)`, `traverse(fn)`, `path()`, `root`, `has(name, deep?)`, `source(target)`

**标识**：`setName`, `setClassName`, `addClassName`, `hasClassName`, `equals(target)`

**可见性**：`setVisible(v | null)`, `setDisplay(d)`, `setPointerEvents(pe | null)`。读到的 `visible` / `display` / `pointerEvents` 是**沿父链求出来的有效值**，不是父级写进来的副本：

- `visible` / `pointerEvents`：`null` = 跟随父级；布尔值 = 显式覆盖（与 CSS `visibility` / `pointer-events` 一致，子级可在隐藏的父级下单独显示）
- `display`：任何一级为 `false`，整棵子树不 tick / update / 画 / 命中（子级覆盖不了）
- `ownVisible` / `ownDisplay` / `ownPointerEvents`：自己这一层的值（序列化存的是它）
- `renderable()`：有效 display 与有效 visible 同时为 true

节点换父级后自动跟新父级走——没有副本，也就没有同步问题。这三个字段是 TS `private`（不是 `#`）：构建目标 ES2020 下 `#x` 是 WeakMap 查找，而它们在每节点每帧的遍历里都要读。

**变换**：

- 设置变换（覆盖）：`translate(tx,ty)`, `rotate(r)`, `scale(sx,sy)`；增量平移：`translateXY(dx,dy)`（zoom 平移靠它）
- 矩阵设置：`setMatrix(mat2d)`（作为 TRS 的基准，之后的 `translate`/`scale` 在它之上叠加），`setWorldMatrix(mat2d)`
- 只读 getter：`translation`, `rotation`, `scaling`

**Z 排序**：`setZ(z)`, `getZIndex()` — setZ 会标脏，队列（按 `ez` 排序、带缓存）下次取时会重排

**世界矩阵**：`update()` 递归计算 `localMatrix × parentWorldMatrix`；`updateMatrix()` 只算自己一级，返回「这一级是否变了」，子层的传播由调用方（`App.render` / `advance`）决定

**脏标记**：`dirty`（结构变化，向上传播）, `needUpdate`（局部矩阵变化）, `worldMatrixNeedUpdate`

**动画**：`tick(time)` 驱动 Transform 插值

**生命周期**：`renderable()`, `sign()`, `update()`, `clear()`, `dispose()`

#### Shape (`core/shape.ts`)

图形形状基类。

- `ShapeCommand = 'text' | 'circle' | 'rect' | 'line' | 'path' | 'image' | ''`
- `command` — 渲染命令类型，对应 Renderer 的 DRAW_MAP
- `boundingBox: BoundingBox` — 形状包围盒
- `from(...args)` — 子类覆盖，设置形状参数。**必须自己置 `needUpdate`**（`if (this.autoNeedUpdate) this.needUpdate = true`）：`build()` 只靠它决定要不要重算路径与包围盒
- `build()` → `box()` → 计算包围盒
- `path()` → SVG 路径字符串 / `path2d()` → Path2D（缓存）
- `getProps(keys)` — 序列化用
- `setAttrs(attrs)` — 接收节点属性（TextShape 用于文本测量）
- `options()` — 子类扩展配置
- `useTransform()` — 启用形状动画
- `hit(point, attrs)` — 命中检测
- `clear()` / `dispose()`

#### Attributes (`core/attributes.ts`)

视觉属性容器（fill, stroke, opacity 等）。

- `set/get/from/merge` — 属性 CRUD
- `gradient(options)` — 关联渐变
- `clip(clipPath)` — 关联裁剪
- `useTransform()` → `AttributeTransform`
- `useClipBoxTransform()` → `ClipBoxTransform`

#### canvas-hit (`core/canvas-hit.ts`)

- `isHit(point, node)` — OffscreenCanvas 精确命中检测
- `setCanvasRenderingContext2StrokeAttrs(ctx, attrs)` — 设置 stroke 属性

#### image-loader (`core/image-loader.ts`)

- `imageLoader` — 进程级单例 ImageLoader，异步加载和缓存图片（缓存按地址共享）
- `load(src)` / `get(src)` / `has(src)` / `failed(src)` / `delete(src)` / `clear()`
- `subscribe(fn)` — 订阅「有图片加载完成」，返回取消函数。一对多：每个 App 各订一份（构造时订、`dispose()` 时退），页面上有多个 App 时各自重画
- 加载失败会 `console.warn` 一次并放掉等待的回调；失败的条目留在缓存里（同一个坏地址不重复请求），要重试先 `delete(src)`

### scene/ — 场景层级

#### Scene (`scene/scene.ts`, type=1)

场景根节点，管理多个 Layer。

- `layers: Layer[]` — 所有注册的层
- `registerLayer(layer)` — 注册层
- `getLayer(name)` — 按名称获取
- `removeLayer(name)` — 移除层
- `override add(child)` — 默认添加到 `default` 层
- `getQueue()` — 从所有层收集渲染队列
- `pick(point)` — 跨层命中检测（从高 layerIndex 向下搜索）
- `position(point)` — 逆矩阵坐标映射（缓存逆矩阵）
- `setMatrix()` — 重写以清除逆矩阵缓存

#### Layer (`scene/layer.ts`, type=4)

分层渲染节点，继承 Group。每个 Layer 持有独立 Renderer。

- `layerName` / `layerIndex` — 层名称和层级序号
- `renderer: Renderer` — 独立渲染器
- `isEventLayer` — 是否为事件层（不渲染）
- `culling` — 是否启用视口裁剪（默认 true）
- `getQueue()` — 本层渲染队列（type=3 节点，按 ez 排序）。缓存是否过期由独立的标记管，**不读也不清 `dirty`**：命中检测、小地图、缩放适配都会来取队列，它们不该影响重画
- `sign()` — 是否需要重绘（事件层始终 false）
- `draw()` — `update() → getQueue() → 视口裁剪（`node.inViewport()`）→ renderer.draw()`
- `resize(size)` — 更新渲染器尺寸

#### Node (`scene/node.ts`, type=3)

叶子节点，持有 Shape + Attributes。

- `Node.create(type, attrs?)` — 静态工厂方法。`type` 是 `ShapeType`（`keyof ShapeMap`），返回 `Node<ShapeMap[type]>`：形状名拼错、`shape.from()` 参数个数或类型不对都过不了编译。类型名来自运行时数据时先收窄成 `ShapeType`
- `hit(point)` — 命中检测。先用缓存的世界包围盒预筛（点不在盒内直接返回），再求逆、做精确判断
- `inViewport(width, height)` — 视口裁剪用；没有可用包围盒的节点一律算「在」
- 世界包围盒缓存：本地包围盒按描边留余量后经 worldMatrix 变换，只在形状 / 属性 / `worldMatrixVersion` 变了才重算。与 `getWorldBBox()`（几何本身的盒子，给视觉对齐用）不是一回事

#### Group (`scene/group.ts`, type=2)

纯容器节点。

### shapes/ — Shape 子类

| 类              | command    | from() 参数                  | 注册名       |
| --------------- | ---------- | ---------------------------- | ------------ |
| TextShape       | `'text'`   | `(x, y, text)`               | `text`       |
| CircleShape     | `'circle'` | `(cx, cy, r)`                | `circle`     |
| RectShape       | `'rect'`   | `(x, y, width, height)`      | `rect`       |
| LineShape       | `'line'`   | `(x1, y1, x2, y2)`           | `line`       |
| ImageShape      | `'image'`  | `(src, x, y, width, height)` | `image`      |
| PathShape       | `'path'`   | `(d: string)` SVG 路径字符串 | `path`       |
| CurveShape      | `'path'`   | 曲线路径                     | `curve`      |
| AreaShape       | `'path'`   | 面积路径                     | `area`       |
| PolygonShape    | `'path'`   | 多边形                       | `polygon`    |
| SectorShape     | `'path'`   | 扇形                         | `sector`     |
| ArcShape        | `'path'`   | 弧线                         | `arc`        |
| SymbolShape     | `'path'`   | 符号标记                     | `symbol`     |
| RoundShape      | `'path'`   | 圆角矩形                     | `round`      |
| RectBufferShape | `'path'`   | 批量矩形（性能优化）         | `rectBuffer` |

`createShape(command)` — 工厂函数，按注册名创建 Shape 实例。

### transforms/ — 动画系统

#### BaseTransform (`transforms/base.ts`)

动画时间状态机基类。

**TransformStatus**: `'start' | 'init' | 'waiting' | 'running' | 'last' | 'clear' | 'end'`

**状态流转**：`start → init → waiting →[elapsed≥delay]→ running →[elapsed>delay+duration]→ last`（repeat=true 时 last → start 循环，否则 → end）。`init`/`clear` 为 ClipBoxTransform 专用。

**API**：`duration(ms)`, `delay(ms)`, `easing(name)`, `repeat(bool)`

**核心方法**：`interpolate(time)` — 状态机驱动，计算归一化 t 值后调用子类 `apply(t)`

#### 子类

| 类                 | 用途                            | 所在目录                     |
| ------------------ | ------------------------------- | ---------------------------- |
| GraphicsTransform  | translate/rotate/scale 几何动画 | `transforms/graphics.ts`     |
| AttributeTransform | opacity/fill/stroke 属性动画    | `transforms/attributes.ts`   |
| ClipBoxTransform   | 裁剪框动画（lr/rl/tb/bt 方向）  | `transforms/clip.ts`         |
| ArcTransform       | 弧线专用动画                    | `transforms/shape/arc.ts`    |
| SectorTransform    | 扇形专用动画                    | `transforms/shape/sector.ts` |

### events/ — 事件系统

#### EventTarget (`events/target.ts`)

基于 eventemitter3 的事件目标。**惰性创建 emitter**。

- `on(type, fn, {capture?, once?})` — capture 注册为 `capture-${type}`
- `eventTypes()` — 返回去重事件类型

#### SimulatedEvent (`events/event.ts`)

引擎事件对象：`type`, `target`, `currentTarget`, `offsetX/Y`, `worldX/Y`

- `composedPath()` — target → root 路径（缓存）
- `stopPropagation()` — 停止传播：当前节点的其余监听器照常执行，之后的节点（捕获 / 目标 / 冒泡三段里排在后面的）不再收到。状态在派发副本之间共享，所以在监听器里调是生效的
- `propagationStopped` — 传播是否已被叫停
- `bubbles` — 这类事件本身冒不冒泡（enter / leave 为 false），与 `stopPropagation()` 是两回事
- `copy()` — 浅拷贝

#### EventDispatcher (`events/dispatcher.ts`)

三阶段事件流：`capture` → `target` → `bubble`

**模拟事件**：`process()` 调用 simulate 方法，各方法内部检查 `type === 'pointermove'` 后模拟 `pointerenter/leave/over/out`。

事件映射包含：`click`, `pointerenter`, `pointerleave`, `pointerover`, `pointerout`, `pointerdown`, `pointerup`, `pointercancel`。

#### EventObserver (`events/observer.ts`)

DOM → SimulatedEvent 桥接。3 组原生事件（去重绑定）：

- `move` → `['pointermove']` — enter/leave/over/out 由 dispatcher 模拟
- `click` → `['pointerdown', 'pointerup', 'click']`
- `wheel` → `['wheel']`

幂等绑定（`#bound` 标志），pointermove/wheel 使用 `{passive: true}`。

### renderers/ — 渲染管线

**Renderer** 类 (`renderers/renderer.ts`)：

- `constructor(cfg)` — 创建 IGraphicsRenderer，计算 viewMatrix。`cfg.renderer` 是 `'canvas'` / `'svg'` 或**工厂函数** `(size) => IGraphicsRenderer`；传实例会抛错（每个层都要自己的后端，共用一个只会互相清掉）
- `draw(queue)` — 逐节点派发，路径类节点把 Shape 作为 `PathSource` 一并交给后端（复用缓存的 `Path2D`）；画完调 `flush?.()`
- `viewMatrix` — 视口变换矩阵
- `position(point)` — clientX/Y → 画布局部坐标
- `resize(size)` — 更新尺寸并重算 viewMatrix
- `draw(queue)` — 遍历 Node 队列渲染

**DRAW_MAP**（6 个静态绘制函数）：`text`, `circle`, `rect`, `line`, `path`, `image`

### app.ts — 应用入口

**App** 类：

| 方法                          | 说明                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `constructor(cfg: AppConfig)` | 创建 Scene + 事件层 + 默认层 + EventObserver                                                                                                     |
| `mount(container)`            | 挂载 DOM、堆叠各层 Canvas、绑定事件                                                                                                              |
| `render()`                    | 同步渲染一帧（仅重绘脏层）                                                                                                                       |
| `requestRender()`             | rAF 异步渲染循环                                                                                                                                 |
| `resize(w, h)`                | 更新所有层、容器和视口矩阵，标脏并请求重绘                                                                                                       |
| `setCursor(cursor)`           | 设置容器鼠标光标样式（CSS cursor 值）                                                                                                            |
| `resetCursor()`               | 重置鼠标光标为默认值                                                                                                                             |
| `addLayer(name, index)`       | 动态添加渲染层                                                                                                                                   |
| `getLayer(name)`              | 获取层                                                                                                                                           |
| `use(plugin)`                 | 注册插件（同名不重复）                                                                                                                           |
| `getPlugin(name)`             | 获取已注册插件                                                                                                                                   |
| `toCanvas()`                  | 合成所有渲染层到单个 Canvas（仅 canvas 后端；按位图尺寸导出，含 devicePixelRatio）                                                               |
| `toJSON()`                    | 序列化场景图为 RendxJSON（跳过插件声明过的层）                                                                                                   |
| `App.fromJSON(json, cfg?)`    | 静态工厂：从 JSON 创建 App                                                                                                                       |
| `restoreFromJSON(json)`       | 就地恢复场景（保留挂载和插件；不拆插件层）。名字与层级对得上的层**对象保留**、只换内容；节点是新建的，监听器与动画需重新绑定；版本不认识直接抛错 |
| `container` / `mounted`       | getter                                                                                                                                           |
| `clear()`                     | 清空各层，然后逐个调 `plugin.clear?.()`（层里的节点没了，插件手里的池要重置）                                                                    |
| `dispose()`                   | 清理和销毁（不经过 `clear`：插件马上就释放，没必要先重建 ）                                                                                      |

**AppConfig** 扩展 `RendererConfig`，新增 `layers?: string[]` 和 `autoResize?: boolean`。

### plugin.ts — 插件接口

```typescript
interface Plugin {
  name: string;
  install(app: App): void;
  resize?(width: number, height: number): void;
  serialize?(): Record<string, unknown>;
  deserialize?(data: Record<string, unknown>): void;
  clear?(): void; // app.clear() 清完各层之后调：丢掉已离层的常驻节点
  dispose?(): void;
}
```

`clear` 与 `dispose` 的区别是「之后还活不活」：`clear()` 之后插件继续用，所以要把
选框 / 提示框 / 预览线这类常驻节点丢掉再按需重建；`App.dispose()` 不经过 `clear`，
直接拆层——否则拆的过程里插件会先把节点重建一通。

### interaction.ts — 交互协调管理器

`InteractionManager` 是插件间交互协调的核心基础设施，通过 `app.interaction` 访问。

#### 核心概念

- **通道锁（Channel Lock）**：命名互斥通道（如 `pointer-exclusive`），同一时刻只有一个插件可持有锁
- **优先级抢占**：高优先级插件可抢占低优先级插件持有的锁，同时触发 `interaction:preempted` 事件
- **Trait 提供者**：插件通过注册 `TraitProvider` 回调，让其他插件查询任意 Graphics 的能力特征（如 `draggable`、`selectable`、`connectable`）

#### API

```typescript
interface InteractionRegistration {
  channels?: string[]; // 参与的通道列表
  priority?: number; // 优先级（数值越大越高，默认 0）
}

// 能力特征表：键名自由，约定的是 draggable / selectable / connectable / deletable / positionDerived
type ElementTraits = Record<string, unknown>;

// 返回 null 表示「这个 target 不是我的元素」，不是「没有特征」
type TraitProvider = (target: unknown) => ElementTraits | null;

class InteractionManager {
  // ── 插件注册 ──
  register(pluginName: string, options?: InteractionRegistration): void;
  unregister(pluginName: string): void;
  setPriority(pluginName: string, priority: number): void;
  getPriority(pluginName: string): number;

  // ── 通道锁 ──
  acquire(channel: string, pluginName: string): boolean; // 获取锁，成功返回 true
  release(channel: string, pluginName: string): void; // 释放锁
  releaseAll(pluginName: string): void; // 释放该插件持有的全部通道（dispose 用）
  isLocked(channel: string): boolean; // 通道是否被锁定
  isLockedByOther(channel: string, pluginName: string): boolean; // 被其他插件锁定？
  getOwner(channel: string): string | null; // 当前锁持有者

  // ── Trait 查询 ──
  registerTraitProvider(pluginName: string, provider: TraitProvider): void;
  queryTraits(target: unknown): ElementTraits; // 聚合所有 provider 的结果
  queryTrait<T = unknown>(target: unknown, traitName: string): T | undefined; // 查单个 trait

  // ── 事件（通过 EventEmitter3） ──
  // 'interaction:acquired'  — { channel, owner }
  // 'interaction:released'  — { channel, owner }
  // 'interaction:preempted' — { channel, preempted, by }

  dispose(): void;
}
```

#### 插件优先级约定

| 插件      | 优先级 | 说明                             |
| --------- | ------ | -------------------------------- |
| connect   | 15     | 最高，连线操作不可被打断         |
| drag      | 10     | 中等，拖拽可被连线抢占           |
| selection | 5      | 最低，被动退让给 drag 和 connect |

#### 使用模式

```typescript
// 1. 插件 install 时注册
install(app: App) {
  app.interaction.register('drag', {
    channels: ['pointer-exclusive'],
    priority: 10,
  });
}

// 2. 事件入口检查通道锁
#onPointerDown = (e) => {
  if (app.interaction.isLockedByOther('pointer-exclusive', 'drag')) return;
  // ...
  app.interaction.acquire('pointer-exclusive', 'drag');
};

// 3. 操作结束释放锁
#cleanup() {
  app.interaction.release('pointer-exclusive', 'drag');
}

// 4. 查询元素 traits（替代硬编码 filter）
const traits = app.interaction.queryTraits(target);
if (traits.draggable === false) return null;

// 5. dispose 时注销
dispose() {
  app.interaction.unregister('drag');
}
```

### serialization.ts — 序列化

**类型**：`RendxJSON`, `LayerJSON`, `NodeJSON`, `GroupJSON`, `GraphicsJSON`, `ChildJSON`

**函数**：

- `serialize(layers, width, height)` → `RendxJSON`
- `deserialize(json, cfg)` → `Layer[]`
- `serializeLayer(layer)` → `LayerJSON`

## 渲染管线流程

```
requestRender() / render()
   ↓
#tick(time)
   ├── scene.tick(time)          → 递归更新 Transform 动画
   ↓
   └── for each layer:
        ├── layer.sign()          → 检查脏标记
        └── layer.draw()
             ├── layer.update()   → 递归更新矩阵树
             ├── layer.getQueue() → 收集 type=3 节点 → ez 排序（缓存）
             ├── #cullViewport()  → 视口裁剪（AABB vs 画布范围）
             └── renderer.draw(culledQueue)
                  └── for each node:
                       save → gradient? → clipPath? → setTransform → setAttributes → DRAW_MAP[command] → restore
```

## 事件管线流程

```
DOM Event (pointermove/click/wheel)
   ↓
EventObserver
   ├── renderer.position(clientXY) → 画布坐标
   ├── scene.position(offset)      → 场景坐标
   ├── scene.pick(offset)          → 跨层命中（从高 layerIndex 向下）
   └── EventDispatcher.process(event)
        ├── simulate out/leave/over/enter (仅 pointermove)
        └── flow(event)
             ├── capture: path 倒序 → emit capture-{type}
             ├── target: emit {type}
             └── bubble: path 正序 → emit {type}
```

## 测试覆盖

| 测试文件              | 覆盖范围                                                          |
| --------------------- | ----------------------------------------------------------------- |
| graphics.test.ts      | 树操作、脏标记、矩阵变换、sign、可见性、z-index、className        |
| scene.test.ts         | getQueue 排序缓存、pick 命中、position 映射、Node/Group           |
| layer.test.ts         | 分层渲染、Layer 队列、视口裁剪                                    |
| transforms.test.ts    | 状态机、delay/repeat/easing、GraphicsTransform/AttributeTransform |
| events.test.ts        | 惰性 emitter、composedPath 缓存、三阶段事件流、模拟 enter/leave   |
| renderer.test.ts      | IGraphicsRenderer 注入、viewMatrix、draw 管线                     |
| serialization.test.ts | toJSON/fromJSON 往返序列化                                        |
| plugin.test.ts        | 插件注册/去重/dispose                                             |
| image.test.ts         | ImageShape + imageLoader                                          |
| path-shape.test.ts    | PathShape.box() 包围盒计算、getWorldBBox 集成                     |
| culling.test.ts       | 视口裁剪逻辑                                                      |
| history.test.ts       | 历史记录插件集成                                                  |
| text-measure.test.ts  | 文本测量                                                          |
| benchmark.test.ts     | 性能基准测试                                                      |
