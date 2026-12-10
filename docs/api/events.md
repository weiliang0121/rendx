# 事件

Rendx 将原生指针事件转换为场景图事件，并沿命中目标的祖先链派发捕获、目标和冒泡阶段。

## 事件类型

| 事件           | 触发方式       |
| -------------- | -------------- |
| `click`        | 从原生事件派发 |
| `pointerdown`  | 从原生事件派发 |
| `pointerup`    | 从原生事件派发 |
| `pointermove`  | 从原生事件派发 |
| `pointerenter` | 从指针移动合成 |
| `pointerleave` | 从指针移动合成 |
| `pointerover`  | 从指针移动合成 |
| `pointerout`   | 从指针移动合成 |
| `wheel`        | 从原生事件派发 |

## 使用方式

```typescript
const node = Node.create('rect', { fill: '#0066ff' });
node.shape.from(100, 100, 200, 150);

// 冒泡阶段监听
node.on('click', (e) => {
  console.log('clicked', e.worldX, e.worldY);
});

// 捕获阶段监听
node.on(
  'pointerdown',
  (e) => {
    console.log('capture pointerdown');
  },
  { capture: true },
);

// 一次性监听
node.on(
  'pointerup',
  (e) => {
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

## SimulatedEvent

事件提供目标、坐标和原生事件。

| 属性                | 类型       | 说明                   |
| ------------------- | ---------- | ---------------------- |
| `type`              | `string`   | 事件类型               |
| `target`            | `Graphics` | 目标节点               |
| `currentTarget`     | `Graphics` | 当前处理节点           |
| `nativeEvent`       | `Event`    | 派发所对应的浏览器事件 |
| `bubbles`           | `boolean`  | 是否进入冒泡阶段       |
| `offsetX / offsetY` | `number`   | 画布坐标               |
| `worldX / worldY`   | `number`   | 场景坐标               |

| 方法                 | 说明                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `composedPath()`     | 返回从目标到根节点的路径                                                                   |
| `stopPropagation()`  | 停止传播：本节点其余监听器照常执行，之后的节点不再收到（捕获阶段叫停，目标与冒泡也不触发） |
| `propagationStopped` | 传播是否已被叫停                                                                           |
| `copy()`             | 复制事件公开字段，共享传播状态                                                             |

## EventTarget

基于 eventemitter3 的事件目标（惰性创建 emitter）：

- `on(type, fn, options?)` — 监听事件（`options` 支持 `once` / `capture`）
- `off(event, listener, options?)` — 移除监听。capture 监听在 emitter 里存成 `capture-<type>`，移除时必须同样带上 `{capture: true}`，否则名字对不上、静默失败
- `eventTypes()` — 返回已注册事件类型（事件名采用公开名称）

## 特性开关

`app.observer.feats` 决定监听哪几类原生事件，默认三个都开：

```typescript
app.observer.feats = { move: true, click: true, wheel: false }; // 不监听滚轮
```

`move → pointermove`、`click → pointerdown/pointerup/click`、`wheel → wheel`；
`pointerenter` / `leave` / `over` / `out` 由 dispatcher 从 `pointermove` 合成，没有单独的开关。

在 `mount()` 前设置特性。原生事件在绑定时按配置注册；已绑定时可用 `observer.unbindEvents()` 和 `observer.bindEvents()` 重新注册。
