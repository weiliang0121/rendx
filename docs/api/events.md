# Events（事件系统）

## 概述

Rendx 模拟 DOM 事件流的三阶段模型：Capture → Target → Bubble。

## 事件类型

| 事件           | 触发方式            |
| -------------- | ------------------- |
| `click`        | 原生事件直传        |
| `pointerdown`  | 原生事件直传        |
| `pointerup`    | 原生事件直传        |
| `pointermove`  | 原生事件直传        |
| `pointerenter` | dispatcher 模拟合成 |
| `pointerleave` | dispatcher 模拟合成 |
| `pointerover`  | dispatcher 模拟合成 |
| `pointerout`   | dispatcher 模拟合成 |
| `wheel`        | 原生事件直传        |

## 使用方式

```typescript
const node = Node.create('rect', {fill: '#0066ff'});
node.shape.from(100, 100, 200, 150);

// 冒泡阶段监听
node.on('click', e => {
  console.log('clicked', e.worldX, e.worldY);
});

// 捕获阶段监听
node.on(
  'pointerdown',
  e => {
    console.log('capture pointerdown');
  },
  {capture: true},
);

// 一次性监听
node.on(
  'pointerup',
  e => {
    console.log('only once');
  },
  {once: true},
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

引擎事件对象：

| 属性                | 类型       | 说明         |
| ------------------- | ---------- | ------------ |
| `type`              | `string`   | 事件类型     |
| `target`            | `Graphics` | 目标节点     |
| `currentTarget`     | `Graphics` | 当前处理节点 |
| `offsetX / offsetY` | `number`   | 画布坐标     |
| `worldX / worldY`   | `number`   | 场景坐标     |

| 方法                 | 说明                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `composedPath()`     | target → root 路径（缓存）                                                                 |
| `stopPropagation()`  | 停止传播：本节点其余监听器照常执行，之后的节点不再收到（捕获阶段叫停，目标与冒泡也不触发） |
| `propagationStopped` | 传播是否已被叫停                                                                           |
| `copy()`             | 浅拷贝                                                                                     |

## EventTarget

基于 eventemitter3 的事件目标（惰性创建 emitter）：

- `on(type, fn, options?)` — 监听事件（`options` 支持 `once` / `capture`）
- `off(event, listener, options?)` — 移除监听。capture 监听在 emitter 里存成 `capture-<type>`，移除时必须同样带上 `{capture: true}`，否则名字对不上、静默失败
- `eventTypes()` — 返回已注册事件类型（`capture-` 前缀会被去掉）

## 特性开关

`app.observer.feats` 决定监听哪几类原生事件，默认三个都开：

```typescript
app.observer.feats = {move: true, click: true, wheel: false}; // 不监听滚轮
```

`move → pointermove`、`click → pointerdown/pointerup/click`、`wheel → wheel`；
`pointerenter` / `leave` / `over` / `out` 由 dispatcher 从 `pointermove` 合成，没有单独的开关。

**要在 `mount()` 之前设**：`bindEvents()` 是幂等的，挂载之后再改 `feats` 不会补绑或解绑，
原生监听器只在第一次 `mount()` 时按当时的配置注册一次。
