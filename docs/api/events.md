# 事件

Rendx 将原生指针事件转换为场景图事件，并沿命中目标的祖先链派发捕获、目标和冒泡阶段。

## 事件类型

| 事件            | 触发方式       |
| --------------- | -------------- |
| `click`         | 从原生事件派发 |
| `pointerdown`   | 从原生事件派发 |
| `pointerup`     | 从原生事件派发 |
| `pointercancel` | 从原生事件派发 |
| `pointermove`   | 从原生事件派发 |
| `pointerenter`  | 从指针移动合成 |
| `pointerleave`  | 从指针移动合成 |
| `pointerover`   | 从指针移动合成 |
| `pointerout`    | 从指针移动合成 |
| `wheel`         | 从原生事件派发 |

## 使用方式

捕获阶段沿祖先链向下派发，在父组、图层或场景上注册捕获监听。目标节点使用普通监听。若事件允许冒泡，随后沿祖先链向上派发。

```typescript
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 480, height: 320 });
app.mount(document.getElementById('container')!);
const node = Node.create('rect', { fill: '#0066ff' });
node.shape.from(100, 100, 200, 150);
app.scene.add(node);
app.render();

// 监听目标节点
node.on('click', (e) => {
  console.log('clicked', e.worldX, e.worldY);
});

// 捕获阶段监听
app.scene.on(
  'pointerdown',
  (e) => {
    console.log('capture pointerdown', e.target);
  },
  { capture: true },
);

// 一次性监听
node.on(
  'pointerup',
  () => {
    console.log('only once');
  },
  { once: true },
);

// 移入/移出
node.on('pointerenter', () => {
  node.attrs.set('fill', '#ff0000');
  app.render();
});
node.on('pointerleave', () => {
  node.attrs.set('fill', '#0066ff');
  app.render();
});
```

## 触屏输入

默认情况下，Rendx 保留浏览器和宿主页面的滚动与缩放设置。若浏览器接管滑动，场景会收到 `pointercancel`。内置插件会放弃尚未提交的手势，例如拖拽中的节点会回到起点，刷选会保留上次确认的选区。

横向刷选的图表可以保留页面纵向滚动和双指缩放。

```typescript
import { App } from '@weiliang0121/rendx-engine';

const app = new App({ width: 360, height: 240, touchAction: 'pan-y pinch-zoom' });
app.mount(document.getElementById('chart')!);
```

`touchAction` 在挂载时写入 `app.container`，宿主元素的样式保持不变。需要在任意方向拖拽的编辑区可以使用 `'none'`，这会限制从该区域开始的页面滚动和缩放。

使用 `isSecondaryTouch(event.nativeEvent)` 可以在自定义单指手势入口忽略次触点。自定义监听器可通过 `event.nativeEvent` 读取各触点的 `pointerId` 和 `isPrimary`。次触点仍会派发按下、移动、松手和取消事件，但不会改变主指针的悬停目标。内置插件只用主触点启动单指手势，结束规则见[指针手势](./interaction#指针手势)。

## SimulatedEvent

鼠标或主触点移动到新目标时，旧目标先收到 `pointerout` 和 `pointerleave`，新目标再收到 `pointerover` 和 `pointerenter`，最后派发 `pointermove`。首次移入时没有旧目标。`pointerenter` 和 `pointerleave` 只通知目标节点。四个派生事件都沿用本次移动的坐标、时间戳和原生事件，传播状态相互独立。

| 属性                | 类型       | 说明                                            |
| ------------------- | ---------- | ----------------------------------------------- |
| `type`              | `string`   | 事件类型                                        |
| `target`            | `Graphics` | 目标节点                                        |
| `currentTarget`     | `Graphics` | 当前处理节点                                    |
| `nativeEvent`       | `Event`    | 派发所对应的浏览器事件                          |
| `bubbles`           | `boolean`  | 是否进入冒泡阶段                                |
| `eventPhase`        | `number`   | 捕获为 1，目标为 2，冒泡为 3                    |
| `truth`             | `boolean`  | 对应原生事件时为 `true`，从移动派生时为 `false` |
| `offsetX / offsetY` | `number`   | 画布坐标                                        |
| `worldX / worldY`   | `number`   | 场景坐标                                        |

| 方法                 | 说明                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `composedPath()`     | 返回从目标到根节点的路径                                                                   |
| `stopPropagation()`  | 停止传播：本节点其余监听器照常执行，之后的节点不再收到（捕获阶段叫停，目标与冒泡也不触发） |
| `propagationStopped` | 传播是否已被叫停                                                                           |
| `copy()`             | 复制事件公开字段，共享传播状态                                                             |

## EventTarget

场景、图层、组和节点都继承 `EventTarget`。

- `on(type, fn, options?)` — 监听事件（`options` 支持 `once` / `capture`）
- `off(event, listener, options?)` — 移除监听。移除捕获监听时也要传入 `{ capture: true }`。
- `eventTypes()` — 返回已注册事件类型（事件名采用公开名称）

## 特性开关

`app.observer.feats` 决定监听哪些原生事件，默认三类都开启。

```typescript
app.observer.feats = { move: true, click: true, wheel: false }; // 不监听滚轮
```

`move → pointermove`、`click → pointerdown/pointerup/pointercancel/click`、`wheel → wheel`。
`pointerenter` / `leave` / `over` / `out` 由 dispatcher 从 `pointermove` 合成，没有单独的开关。

在 `mount()` 前设置特性。原生事件在绑定时按配置注册；已绑定时可用 `observer.unbindEvents()` 和 `observer.bindEvents()` 重新注册。
