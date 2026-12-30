# App

`App` 是 Rendx 引擎的顶层控制器，负责场景、渲染层、事件和插件的统一管理。

## 创建 App

```typescript
import { App } from '@weiliang0121/rendx-engine';

const app = new App({
  width: 800,
  height: 600,
  layers: ['background', 'foreground'],
  autoResize: false,
});
```

### AppConfig

`AppConfig` 继承 `LayerConfig`。构造函数接收 `Partial<AppConfig>`，省略的尺寸和后端使用下表中的默认值。

| 属性          | 类型                                               | 说明                                                         |
| ------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| `width`       | `number`                                           | 画布宽度（默认 800）                                         |
| `height`      | `number`                                           | 画布高度（默认 600）                                         |
| `renderer`    | `'canvas' \| 'svg' \| (size) => IGraphicsRenderer` | 默认使用 Canvas。自定义工厂在每个层分配渲染器时调用一次      |
| `lazyLayers`  | `boolean`                                          | 按需分配非事件层的渲染器，默认 `false`                       |
| `viewport`    | `[number, number, number, number]`                 | 映射到画布的逻辑区域，默认 `[0, 0, width, height]`           |
| `layers`      | `string[]`                                         | 额外渲染层名称                                               |
| `autoResize`  | `boolean`                                          | 使用 ResizeObserver 跟随容器尺寸，默认 `false`               |
| `touchAction` | `string`                                           | [内部容器的 CSS touch-action](./events#触屏输入)，默认不设置 |

### 切换渲染后端

```typescript
// Canvas2D（默认）
const app = new App({ width: 800, height: 600 });

// SVG：每一层是一个 <svg>，绘制结果是真实 DOM 元素
const svgApp = new App({ width: 800, height: 600, renderer: 'svg' });

// MyRenderer 是调用方实现的 IGraphicsRenderer，每个层创建一个实例
const customApp = new App({ width: 800, height: 600, renderer: (size) => new MyRenderer(size) });
```

## 生命周期

| 方法                | 说明                                             |
| ------------------- | ------------------------------------------------ |
| `mount(container)`  | 挂载已分配的渲染元素，设置视口映射并绑定事件     |
| `render()`          | 同步绘制脏层，不推进动画或执行帧回调             |
| `requestRender()`   | 请求一次浏览器帧，同帧多次调用会合并             |
| `resize(w, h)`      | 调整画布尺寸，更新所有层尺寸与视口映射           |
| `setCursor(cursor)` | 设置容器鼠标光标样式（CSS cursor 值）            |
| `resetCursor()`     | 重置鼠标光标为默认值                             |
| `clear()`           | 取消 rAF，清空各层，并通知插件（`Plugin.clear`） |
| `dispose()`         | 释放 App、渲染层和已安装插件                     |

`clear()` 清空各层并释放场景队列、图层队列和裁剪队列中的节点引用。随后调用插件的 `clear()`，插件可重建容器或释放失效引用。清场和恢复快照都会忘记上一次指针命中的目标，下一次移动不会向旧节点派发离开事件。

`dispose()` 结束 App 生命周期，移除内部容器并将 `mounted` 重置为 `false`。插件清理失败时会先释放其余资源，详见[插件生命周期](./plugin#生命周期与错误)。

### 帧循环

挂载前也可以调用 `render()`、`advance()` 或 `requestRender()`。其中 `requestRender()` 依赖浏览器的 `requestAnimationFrame`。需要自定义视口映射时，先调用 `mount()` 或 `resize()`。

- `onFrame(hook: (time: number) => boolean | void): () => void` 注册帧回调，返回取消函数。重复注册同一个函数时，每帧只执行一次，各次订阅可分别取消。注册后调用 `requestRender()` 启动帧循环，回调返回 `true` 可请求下一帧。
- `advance(time: number): boolean` 按毫秒时间戳推进动画、通知自然完成、执行帧回调，最后绘制脏层。动画仍在等待或运行、本帧绘制了脏层、帧回调要求继续，或帧内再次调用 `requestRender()` 时返回 `true`。浏览器帧循环据此继续调度。手动推进示例见[动画 API](./transforms#basetransform)。

## 层管理

| 方法                      | 说明                                 |
| ------------------------- | ------------------------------------ |
| `addLayer(name, index)`   | 动态添加渲染层（`index` 必填）       |
| `getLayer(name)`          | 获取指定层，缺失时返回 `undefined`   |
| `scene.removeLayer(name)` | 移除普通图层并释放渲染器，保留事件层 |

`acquireLayer(name, zIndex?)` 复用同名图层，缺失时创建。新层从指定的 `zIndex` 开始向上查找空位，省略时使用当前最高非事件层的索引加一。创建图层时索引必须是有限数值。图层最终的索引可从 `layer.layerIndex` 读取，直接改写这个字段不会同步更新已挂载元素的 CSS 层级。

App 初始化时创建两个基础层。

- `__event__` — 透明事件层（z=99999），不渲染，仅接收事件
- `default` — 默认渲染层（z=0）

### 按需创建渲染器

图层很多、经常留空时，可以启用 `lazyLayers`。所有图层照常注册，事件层立即创建后端，用于绑定指针和计算坐标。其他层在首次绘制可见内容时才创建 Canvas 或 SVG。读取 `layer.renderer` 也会触发创建。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 640, height: 320, layers: ['notes'], lazyLayers: true });
app.mount(document.getElementById('container')!);
const notes = app.getLayer('notes')!;
console.log(notes.hasRenderer); // false
const pin = Node.create('circle', { fill: '#2563eb' });
pin.shape.from(80, 60, 6);
notes.add(pin);
app.render();
console.log(notes.hasRenderer); // true
```

- 只检查状态时读取 `hasRenderer`。挂载、拾取、调整尺寸、保存快照和导出空画面都不会为未使用的层创建画布。恢复时沿用目标 App 的分配策略。
- 渲染器一旦创建就会复用。`clear()` 清除画面，保留画布。移除图层或销毁 App 才会释放它。
- 首次绘制会增加创建渲染器的耗时。对第一次悬停的延迟敏感时，可以提前读取该交互层的 `renderer`，或使用默认配置。多图对比见[性能基准](/benchmarks#多图的图层分配)。

## 插件

| 方法              | 说明                     |
| ----------------- | ------------------------ |
| `use(plugin)`     | 注册插件（同名不重复）   |
| `unuse(plugin)`   | 按实例卸载插件，返回 App |
| `getPlugin(name)` | 获取已注册的插件         |

`app.unuse(plugin)` 只卸载传入的实例。重复卸载或传入另一个同名实例不会影响已安装插件。App 调用该插件的 `dispose()`，撤销安装期间注册的资源，并保留用户预建层和其他插件仍在使用的声明层。详细规则见[插件生命周期](./plugin#生命周期与错误)。

## 状态管理

| 方法                   | 说明                                                                 |
| ---------------------- | -------------------------------------------------------------------- |
| `setState(key, value)` | 写入后立即可读，微任务中按键通知。写入未声明的键会抛错               |
| `getState<T>(key)`     | 读取状态，未声明的键返回 `undefined`                                 |
| `dumpState()`          | 按键列出 `{value, owner, description}`，供调试使用。对象值保留原引用 |

状态声明与通知协议见[插件 API](./plugin)。

## 事件总线

`app.mount()` 完成容器创建、图层挂载和事件绑定后，发出一次 `app:mount`。提前安装的插件可用 `app.bus.once('app:mount', attach)` 注册挂载逻辑，卸载时用 `app.bus.off('app:mount', attach)` 清理。安装时已有 `app.container` 则直接挂载。

| 属性  | 类型           | 说明                                    |
| ----- | -------------- | --------------------------------------- |
| `bus` | `EventEmitter` | 插件间通信总线（`bus.emit` / `bus.on`） |

```typescript
// 发布应用自定义事件
app.bus.emit('editor:ready');

// 其他插件/业务代码订阅
app.bus.on('selection:change', (e) => {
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

| 属性          | 类型                     | 说明                                             |
| ------------- | ------------------------ | ------------------------------------------------ |
| `cfg`         | `AppConfig`              | 引擎持有的配置副本，后端在各自的配置中应用默认值 |
| `scene`       | `Scene`                  | 场景根节点                                       |
| `observer`    | `EventObserver`          | 事件观察器                                       |
| `bus`         | `EventEmitter`           | 插件间信号总线                                   |
| `interaction` | `InteractionManager`     | 通道锁与 trait 查询（见「交互协调」）            |
| `container`   | `HTMLDivElement \| null` | 挂载容器（只读）                                 |
| `mounted`     | `boolean`                | 是否已挂载（只读）                               |
