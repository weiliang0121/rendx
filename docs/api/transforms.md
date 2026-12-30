# 动画

Transform 将几何或属性从当前值插值到目标值，由 App 的帧循环推进。

场景静止后，配置动画并调用一次 `app.requestRender()` 即可。动画在 `delay` 期间继续计时，未变化的图层不会因此重绘。自定义形状可以在 `tick(time, frame)` 中将 `frame.pending` 设为 `true` 来请求下一帧。手动调用 `tick(time)` 时省略的 `frame` 为 `undefined`。

## 状态机

几何、属性、弧线和扇形动画共用 `BaseTransform` 的状态机。达到 `delay` 后进入 `running`，超过 `delay + duration` 时写入最终值并进入 `last`。

```mermaid
flowchart LR
accTitle: BaseTransform 动画状态机
accDescr: 有延迟时先等待，达到延迟后进入运行。超过延迟与持续时间之和时绘制最终值，下一次推进按 repeat 设置决定结束或重开一轮。
  Start([start]) --> Wait[waiting] --> Run[running]
  Start --> Run
  Run --> Last[last] --> End([end])
  Last -. repeat .-> Start
```

`repeat(true)` 时 `last` 直接回 `start`（同一帧就开下一轮，rAF 链不会断），否则进 `end`，之后 `interpolate()` 直接返回。

`ClipBoxTransform` 需要先调用 `box()`。有延迟时，首帧进入 `init` 并写入进度为 0 的裁剪路径。超过 `delay + duration + 16` 毫秒后进入 `clear` 并移除裁剪，下一帧进入 `end`。即使浏览器切到后台，恢复时直接跳过了整个运行区间，也会执行清理。

## BaseTransform

所有动画的基类，提供配置 API：

| 方法           | 说明                 |
| -------------- | -------------------- |
| `duration(ms)` | 动画持续时间（毫秒） |
| `delay(ms)`    | 延迟时间             |
| `easing(name)` | 缓动函数名称         |
| `repeat(bool)` | 是否循环             |

## GraphicsTransform

几何变换动画（translate / rotate / scale）。每帧由 `Graphics.tick` 把插值结果写回节点的 translate/rotate/scale。

`useTransform()` 返回的是 Graphics 本身，动画实例在 `graphics.transform`：配置得走后者。调用节点上的 `translate()`、`rotate()` 和 `scale()` 会立即设置变换。

```typescript
const node = Node.create('circle', { fill: '#ff6600' });
node.shape.from(100, 300, 30);

node.useTransform(); // 创建 GraphicsTransform，挂在 node.transform
node
  .transform!.translate(500, 0) // 目标偏移
  .rotate(Math.PI * 2) // 旋转 360°
  .scale(2, 2) // 放大到 2 倍
  .duration(2000)
  .easing('outElastic')
  .repeat(true);

app.scene.add(node);
app.requestRender(); // 请求浏览器帧推进动画
```

## AttributeTransform

属性动画（opacity / fill / stroke 等）。

这里同样是「入口返回容器、实例在字段上」：`attrs.useTransform()` 之后用 `attrs.transform`，目标值用 `attr(key, value)` 设置（起点取调用那一刻属性里的当前值）。`apply()` 只处理 `opacity`、`fill`、`fillOpacity`、`stroke`、`strokeOpacity` 五个键，其他键写进去不会插值。

```typescript
const rect = Node.create('rect', { fill: '#ff0000', opacity: 1 });
rect.shape.from(100, 100, 200, 100);

rect.attrs.useTransform(); // 创建 AttributeTransform，挂在 rect.attrs.transform
rect.attrs
  .transform!.attr('opacity', 0) // 淡出
  .attr('fill', '#0000ff') // 颜色过渡
  .duration(1500)
  .easing('inOutSine');
```

## ClipBoxTransform

裁剪框动画，支持四个方向：

- `lr` — 从左到右
- `rl` — 从右到左
- `tb` — 从上到下
- `bt` — 从下到上

`useClipBoxTransform()` 也挂在 Attributes 上，`direction()` / `box()` 在 `attrs.clipBoxTransform` 上。
不给 `box()` 就没有可裁的矩形，一帧也不会写路径。

```typescript
node.attrs.useClipBoxTransform(); // 挂上空 clipPath，实例在 node.attrs.clipBoxTransform
node.attrs
  .clipBoxTransform!.box(node.shape.boundingBox) // 裁剪框范围；一般在 render() 之后取，那时包围盒已算好
  .direction('lr')
  .duration(1000)
  .easing('outCubic');
```

## 弧线与扇形动画

| 类                | 用途                 |
| ----------------- | -------------------- |
| `ArcTransform`    | 弧线动画（角度插值） |
| `SectorTransform` | 扇形动画             |

这两个不挂在节点上：`arc` / `sector` 形状自己覆写了 `useTransform()`，实例落在 `shape.transform`。

## 缓动函数

31 种内置缓动函数，来自 `rendx-ease` 的 `easeMap`：

`linear`, `inQuad/outQuad/inOutQuad`, `inCubic/outCubic/inOutCubic`, `inQuart/outQuart/inOutQuart`, `inQuint/outQuint/inOutQuint`, `inSine/outSine/inOutSine`, `inExp/outExp/inOutExp`, `inCirc/outCirc/inOutCirc`, `inBack/outBack/inOutBack`, `inElastic/outElastic/inOutElastic`, `inBounce/outBounce/inOutBounce`

传给 `easing()` 的键使用方向前缀，例如 `inQuad`。未知名称回退到 `linear`。
