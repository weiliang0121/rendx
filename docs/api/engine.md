# App

`App` 是 Rendx 引擎的顶层控制器，负责场景、渲染层、事件和插件的统一管理。

## 构造

```typescript
import {App} from '@weiliang0121/rendx-engine';

const app = new App({
  width: 800,
  height: 600,
  layers: ['background', 'foreground'],
  autoResize: false,
});
```

### AppConfig

继承 `RendererConfig`，额外配置：

| 属性         | 类型                                               | 说明                                                                |
| ------------ | -------------------------------------------------- | ------------------------------------------------------------------- |
| `width`      | `number`                                           | 画布宽度（默认 800）                                                |
| `height`     | `number`                                           | 画布高度（默认 600）                                                |
| `renderer`   | `'canvas' \| 'svg' \| (size) => IGraphicsRenderer` | 渲染后端（默认 `'canvas'`）；自定义后端传**工厂函数**，每个层调一次 |
| `viewport`   | `[number, number, number, number]`                 | 逻辑视口 `[x, y, w, h]`，默认铺满画布（挂在 Scene 上，只乘一次）    |
| `layers`     | `string[]`                                         | 额外渲染层名称                                                      |
| `autoResize` | `boolean`                                          | 监听容器尺寸变化自动 resize                                         |

### 切换渲染后端

```typescript
// Canvas2D（默认）
const app = new App({width: 800, height: 600});

// SVG：每一层是一个 <svg>，绘制结果是真实 DOM 元素
const svgApp = new App({width: 800, height: 600, renderer: 'svg'});

// 自定义后端：传工厂，不传实例——一个 App 有多个层，每层都要自己的后端
const customApp = new App({width: 800, height: 600, renderer: size => new MyRenderer(size)});
```

## 生命周期

| 方法                | 说明                                             |
| ------------------- | ------------------------------------------------ |
| `mount(container)`  | 挂载到 DOM，创建 Canvas 并绑定事件               |
| `render()`          | 同步渲染一帧（仅重绘脏层）                       |
| `requestRender()`   | rAF 异步渲染循环（有动画时自动继续）             |
| `resize(w, h)`      | 调整画布尺寸，同步更新所有层                     |
| `setCursor(cursor)` | 设置容器鼠标光标样式（CSS cursor 值）            |
| `resetCursor()`     | 重置鼠标光标为默认值                             |
| `clear()`           | 取消 rAF，清空各层，并通知插件（`Plugin.clear`） |
| `dispose()`         | 销毁引擎释放所有资源                             |

> `clear()` 与 `dispose()` 不同：`clear()` 之后插件还活着，所以它会逐个调
> `plugin.clear?.()`，让插件丢掉那些已经离层的常驻节点（选框、提示框、预览线……）；
> `dispose()` 直接拆层，不叫 `clear`——插件马上就要被释放，没必要先重建一遍。
>
> 插件自己建的分组也在层里（比如 `graph` 的 `__graph_nodes__` / `__graph_edges__`），
> 所以 `clear()` 之后新加的东西能不能画出来，取决于该插件的 `clear()` 有没有把分组
> 挂回去。哪些插件实现了 `clear`、各自清到什么程度，见[插件的作用边界](/guide/plugins/)。

帧循环另有两个入口：

- `onFrame(hook: (time: number) => boolean | void): () => void` — 注册逐帧回调，返回取消函数。hook 返回 `true` 表示「还有事没做完」，rAF 链会继续。
- `advance(time: number): boolean` — 同步推进一帧（tick、帧回调、绘制脏层），返回是否还需要下一帧：有脏层，或帧回调要求继续，或这一帧里又有人调了 `requestRender()`。测试可以用它把动画推到确定的时间点。

## 层管理

| 方法                    | 说明                                     |
| ----------------------- | ---------------------------------------- |
| `addLayer(name, index)` | 动态添加渲染层（`index` 必填）           |
| `getLayer(name)`        | 获取指定层，不存在返回 `undefined`       |
| `removeLayer(name)`     | 移除渲染层（事件层不可移除，其余直接摘） |

`acquireLayer(name, zIndex?)` 是给插件用的 get-or-create（`use()` 内部就走它）：有则复用、无则创建；`zIndex` 是全局层级意图（负数在 `default` 之下，正数在之上），与已有层冲突时自动向上偏移，省略则取当前最高非事件层 + 1。

App 初始化时自动创建：

- `__event__` — 透明事件层（z=99999），不渲染，仅接收事件
- `default` — 默认渲染层（z=0）

## 插件

| 方法              | 说明                   |
| ----------------- | ---------------------- |
| `use(plugin)`     | 注册插件（同名不重复） |
| `getPlugin(name)` | 获取已注册的插件       |

## 状态管理

| 方法                   | 说明                                                         |
| ---------------------- | ------------------------------------------------------------ |
| `setState(key, value)` | 写入插件状态：立即可读，变更事件异步发出；key 未声明**抛错** |
| `getState<T>(key)`     | 读取插件状态；key 未声明返回 `undefined`，**不抛错**         |
| `dumpState()`          | 导出完整 state 快照（`{value, owner, description}`），调试用 |

写入严格、读取宽松是刻意的：`setState` 的 key 必须由某个插件在 `state[]` 里声明过，
写错一个字就报错，而不是留下一个谁也读不到的孤儿状态。`getState` 用在「可选插件是否在场」
这类探测上，所以允许读空。

## 事件总线

| 属性  | 类型           | 说明                                    |
| ----- | -------------- | --------------------------------------- |
| `bus` | `EventEmitter` | 插件间通信总线（`bus.emit` / `bus.on`） |

```typescript
// 插件发布信号
app.bus.emit('drag:start', {targets, origin});

// 其他插件/业务代码订阅
app.bus.on('selection:change', e => {
  /* ... */
});
```

## 导出与序列化

| 方法                       | 说明                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `toCanvas()`               | 合成所有渲染层到单个 Canvas（仅 canvas 后端；按位图尺寸导出，含 devicePixelRatio） |
| `toJSON()`                 | 序列化场景图为 RendxJSON（插件声明过的层不进快照）                                 |
| `App.fromJSON(json, cfg?)` | 从 JSON 创建 App（静态工厂）                                                       |
| `restoreFromJSON(json)`    | 就地恢复场景（保留挂载和插件，不拆插件声明的层）                                   |

## 属性

| 属性          | 类型                     | 说明                                  |
| ------------- | ------------------------ | ------------------------------------- |
| `cfg`         | `AppConfig`              | 生效后的配置（默认值已填）            |
| `scene`       | `Scene`                  | 场景根节点                            |
| `observer`    | `EventObserver`          | 事件观察器                            |
| `bus`         | `EventEmitter`           | 插件间信号总线                        |
| `interaction` | `InteractionManager`     | 通道锁与 trait 查询（见「交互协调」） |
| `container`   | `HTMLDivElement \| null` | 挂载容器（只读）                      |
| `mounted`     | `boolean`                | 是否已挂载（只读）                    |
