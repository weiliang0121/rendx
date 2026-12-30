# rendx-svg

`SvgRenderer` 实现 `IGraphicsRenderer` 接口，用 SVG DOM 元素绘制图形。

## SvgRenderer

```ts
import { SvgRenderer } from '@weiliang0121/rendx-svg';

const renderer = new SvgRenderer({ width: 160, height: 120 });
renderer.clear();
renderer.setAttributes({ fill: '#2563eb' });
renderer.circle(80, 60, 32);
renderer.flush();
document.body.append(renderer.el);
```

图形默认无填充。需要实心图形时，请给 `setAttributes()` 传入 `fill`。填充、描边和透明度的计算规则见[节点属性](/api/shapes#attributes)。

直接使用渲染器时，先调用 `gradient()` 或 `clipPath()` 登记本帧的资源，再用 `url(#id)` 引用它。渲染器会为每个实例分配独立的 DOM 标识，并区分渐变与裁剪。同页多张 SVG 可以复用相同的业务 ID。不要依赖输出 SVG 中的具体 ID 字符串。

每帧按 `clear()`、设置资源和样式、绘制、`flush()` 的顺序调用。`clear()` 会重置绘制属性，下一帧需要重新调用 `setAttributes()`。调用 `app.clear()` 或 `layer.clear()` 时，引擎会同步完成空帧，移除不再使用的图元和资源定义。

| 方法                                         | 说明                                           |
| -------------------------------------------- | ---------------------------------------------- |
| `el`                                         | SVG 根元素 (getter)                            |
| `getSize()`                                  | 返回当前尺寸                                   |
| `resize(size)`                               | 调整画布大小                                   |
| `save(createChild?) / restore()`             | 状态栈                                         |
| `setTransform(a,b,c,d,e,f)`                  | 设置变换                                       |
| `setAttributes(attrs)`                       | 设置样式属性                                   |
| `rect / circle / line / text / path / image` | 绘制                                           |
| `clipPath({id, path})`                       | 裁剪                                           |
| `gradient(options)`                          | 渐变                                           |
| `clear()`                                    | 开始新的一帧（不清 DOM，上一帧的元素留着复用） |
| `flush()`                                    | 结束当前帧，移除未使用的元素与定义             |
| `dispose()`                                  | 释放                                           |
