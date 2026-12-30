# 动画

Transform 将几何或属性从当前值插值到目标值，由 App 的帧循环推进。

场景静止后，配置动画并调用一次 `app.requestRender()` 即可。动画在 `delay` 期间继续计时，未变化的图层不会因此重绘。自定义形状可以在 `tick(time, frame)` 中将 `frame.pending` 设为 `true` 来请求下一帧。手动调用 `tick(time)` 时省略的 `frame` 为 `undefined`。

## BaseTransform

节点、分组、属性、裁剪框、弧线和扇形上的动画都继承 `BaseTransform`。以下方法返回动画实例，可链式调用。

| 方法                        | 行为                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `duration(ms)`、`delay(ms)` | 设置每轮的插值时长和启动延迟，单位为毫秒。                                                                            |
| `easing(name)`              | 设置缓动函数。                                                                                                        |
| `repeat(bool)`              | 设置是否循环。运行中调用 `repeat(false)` 会让当前轮播完。                                                             |
| `pause()`                   | 停在上次推进的位置，包括尚未走完的延迟。暂停时 `paused` 为 `true`，`active` 为 `false`，动画不请求下一帧。            |
| `resume()`                  | 下一次推进从暂停位置重新计时。浏览器帧循环已停止时，调用一次 `app.requestRender()`。                                  |
| `cancel()`                  | 保留当前值并结束本段，丢弃完成回调。裁剪框保留当前范围，可用 `attrs.unclip()` 解除。                                  |
| `finish()`                  | 跳过剩余延迟与循环，同步写入终值或解除裁剪，然后触发完成回调。需要马上更新画面时调用 `app.render()`。                 |
| `onComplete(fn)`            | 为本段设置一次性回调，重复设置会替换原回调，传入 `undefined` 可移除。自然结束或 `finish()` 时调用，循环换轮时不调用。 |

完成和取消都会进入 `end`，此后再调用 `finish()`、`cancel()` 或 `resume()` 都不会重播。重新设置目标可以复用实例，时长、延迟、缓动和循环配置会保留。首帧前可连续配置多个目标属性。推进后中途改目标会取消旧段，从当前值开始新段，旧段的其他属性保持原位。

由 `app.advance()` 推进时，所有节点完成本帧插值后，按遍历顺序执行自然结束的回调，然后执行 `app.onFrame()` 钩子。回调可以移除已完成的节点，后面的节点仍收到这一帧。`finish()` 会同步调用完成回调。如果回调启动其他节点上的新动画，请调用 `app.requestRender()` 请求下一帧。

以下示例手动推进时间。完成回调执行时，动画已写入终值并清理本段，可以直接配置下一段。

```typescript
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ renderer: 'svg', width: 200, height: 100 });
const node = Node.create('rect', { fill: 'red' });
node.shape.from(0, 0, 20, 20);
app.scene.add(node);
const move = node.useTransform().transform!;
move
  .translate(100, 0)
  .duration(100)
  .onComplete(() => {
    move.translate(0, 0);
  });

app.advance(0);
app.advance(40); // x = 40
move.pause();
app.advance(500); // 仍为 40
move.resume();
app.advance(600); // 从 40 继续
move.finish(); // x = 100，回调已配置返程
app.advance(700);
app.advance(750); // x = 50
move.cancel(); // 停在 50
app.dispose();
```

## 状态机

几何、属性、弧线和扇形动画达到 `delay` 后进入 `running`，超过 `delay + duration` 时写入最终值并进入 `last`。下一次推进时，非循环动画进入 `end` 并通知完成，循环动画直接开始下一轮。暂停期间保留原有 `status`。

```mermaid
flowchart LR
accTitle: BaseTransform 动画状态机
accDescr: 有延迟时先等待，达到延迟后进入运行。超过延迟与持续时间之和时绘制最终值，下一次推进按 repeat 设置决定结束或重开一轮。
  Start([start]) --> Wait[waiting] --> Run[running]
  Start --> Run
  Run --> Last[last] --> End([end])
  Last -. repeat .-> Start
```

`ClipBoxTransform` 需要先调用 `box()`。有延迟时，首帧进入 `init` 并写入进度为 0 的裁剪路径。超过 `delay + duration + 16` 毫秒后进入 `clear` 并移除裁剪。即使时间戳直接跳过了整个运行区间，也会执行清理。下一帧进入 `end`，或在循环时重新挂载裁剪并开始下一轮。

## GraphicsTransform

几何变换动画（translate / rotate / scale）。逐帧推进和 `finish()` 都会把插值结果写回节点的 translate/rotate/scale。

`useTransform()` 返回节点或分组本身，使用其 `transform` 字段配置动画。直接调用节点上的 `translate()`、`rotate()` 和 `scale()` 会立即设置变换。

```typescript
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 800, height: 400 });
app.mount(document.getElementById('container')!);
const node = Node.create('rect', { fill: '#ff6600' });
node.shape.from(-30, -15, 60, 30);
node.translate(100, 200);

node.useTransform(); // 创建 GraphicsTransform，挂在 node.transform
node
  .transform!.translate(500, 200) // 目标偏移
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

调用 `attrs.useTransform()` 后，通过 `attrs.transform` 的 `attr(key, value)` 指定目标。起点取调用时的属性值，缺失时直接使用目标值。支持 `opacity`、`fill`、`fillOpacity`、`stroke`、`strokeOpacity` 五个键。

```typescript
const rect = Node.create('rect', { fill: '#ff0000', opacity: 1 });
rect.shape.from(100, 100, 200, 100);

rect.attrs.useTransform(); // 创建 AttributeTransform，挂在 rect.attrs.transform
rect.attrs
  .transform!.attr('opacity', 0) // 淡出
  .attr('fill', '#0000ff') // 颜色过渡
  .duration(1500)
  .easing('inOutSine');
app.scene.add(rect);
app.requestRender();
```

## ClipBoxTransform

裁剪框动画支持四个方向。

- `lr` — 从左到右
- `rl` — 从右到左
- `tb` — 从上到下
- `bt` — 从下到上

`attrs.useClipBoxTransform()` 首次调用时设置空裁剪路径。用 `attrs.clipBoxTransform` 的 `box()` 指定本地范围，`direction()` 指定方向。省略 `box()` 时不推进裁剪动画。

```typescript
app.render(); // 先更新节点的本地包围盒
node.attrs.useClipBoxTransform();
node.attrs.clipBoxTransform!.box(node.shape.boundingBox).direction('lr').duration(1000).easing('outCubic');
app.requestRender();
```

## 弧线与扇形动画

| 类                | 用途                 |
| ----------------- | -------------------- |
| `ArcTransform`    | 弧线动画（角度插值） |
| `SectorTransform` | 扇形动画             |

对 `arc` 和 `sector` 调用 `node.shape.useTransform()`，通过 `node.shape.transform` 设置 `startAngle()`、`endAngle()`。扇形还支持 `innerRadius()` 和 `outerRadius()`。

## 缓动函数

内置 31 种缓动函数，来自 `@weiliang0121/rendx-ease` 的 `easeMap`。

`linear`, `inQuad/outQuad/inOutQuad`, `inCubic/outCubic/inOutCubic`, `inQuart/outQuart/inOutQuart`, `inQuint/outQuint/inOutQuint`, `inSine/outSine/inOutSine`, `inExp/outExp/inOutExp`, `inCirc/outCirc/inOutCirc`, `inBack/outBack/inOutBack`, `inElastic/outElastic/inOutElastic`, `inBounce/outBounce/inOutBounce`

传给 `easing()` 的键使用方向前缀，例如 `inQuad`。未知名称回退到 `linear`。
