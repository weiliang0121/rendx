# 形状与视觉属性

使用 `Node.create(type, attrs)` 创建节点，再通过 `node.shape.from()` 传入几何。需要曲线类型、圆角或符号样式时调用 `shape.options()`。

## 形状一览

| 类型         | from() 参数                                                      | 说明                 |
| ------------ | ---------------------------------------------------------------- | -------------------- |
| `text`       | `(text, x, y)`                                                   | 文本                 |
| `circle`     | `(cx, cy, r)`                                                    | 圆形                 |
| `rect`       | `(x, y, width, height)`                                          | 矩形                 |
| `line`       | `(x1, y1, x2, y2)`                                               | 线段                 |
| `image`      | `(src, x, y, width, height)`                                     | 图片                 |
| `path`       | `(d)`                                                            | 自定义路径           |
| `curve`      | `(segments)`                                                     | 曲线                 |
| `area`       | `(upperSegments, lowerSegments)`                                 | 面积图               |
| `polygon`    | `(points)`                                                       | 多边形               |
| `sector`     | `(r, startAngle, endAngle, innerRadius, outerRadius, padAngle?)` | 扇形                 |
| `arc`        | `(r, startAngle, endAngle, radius)`                              | 弧线                 |
| `symbol`     | `(r)`                                                            | 符号标记             |
| `round`      | `(x, y, width, height)`                                          | 圆角矩形             |
| `rectBuffer` | `(buffer: Float32Array)`                                         | 批量矩形（性能优化） |

`text` 的 `from()` 第一个参数是文本本身。曲线与面积的分段使用 `[number, number][][]`；矩形缓冲区每四项为 x、y、宽和高。极坐标角度使用弧度。

## 使用示例

```typescript
// 圆形
const circle = Node.create('circle', { fill: '#ff0000' });
circle.shape.from(200, 200, 50);

// 矩形
const rect = Node.create('rect', { fill: '#0066ff', opacity: 0.8 });
rect.shape.from(100, 100, 200, 150);

// 文本
const text = Node.create('text', {
  fill: '#333',
  fontSize: 24,
  fontFamily: 'sans-serif',
});
text.shape.from('Hello Rendx!', 100, 50);

// 线段
const line = Node.create('line', { stroke: '#999', strokeWidth: 2 });
line.shape.from(0, 0, 200, 200);

// 图片
const img = Node.create('image');
img.shape.from('/path/to/image.png', 0, 0, 200, 150);
```

## Shape 基类

所有形状的公共基类，核心 API：

| 方法             | 说明                     |
| ---------------- | ------------------------ |
| `from(...args)`  | 设置形状参数             |
| `build()`        | 构建路径并计算包围盒     |
| `path()`         | 返回 SVG 路径字符串      |
| `path2d()`       | 返回 Path2D 对象（缓存） |
| `hit(point)`     | 命中检测                 |
| `useTransform()` | 形状动画入口             |
| `boundingBox`    | 形状包围盒               |
| `dispose()`      | 释放资源                 |

`hit(point)` 接收本地坐标 `[x, y]`，14 个形状都不收 `attrs`。

文本可以通过 `node.shape.measure` 或 `TextShape.defaultMeasure` 注入测量函数。文字或节点属性改变后，下一次绘制会重新测量并更新拾取范围。空文本、缺少测量函数或测量返回 `null` 时，节点没有可命中的文字范围。

`useTransform()` 在形状基类是空实现（返回 `this`）；只有 `sector` 与 `arc` 覆写了它，用来创建 `SectorTransform` / `ArcTransform`，动画实例落在 `shape.transform`。

## Attributes

视觉属性容器，常用属性：

| 属性            | 类型     | 说明                         |
| --------------- | -------- | ---------------------------- |
| `fill`          | `string` | 填充颜色                     |
| `stroke`        | `string` | 描边颜色                     |
| `opacity`       | `number` | 填充与描边共用的不透明度系数 |
| `fillOpacity`   | `number` | 填充不透明度                 |
| `strokeOpacity` | `number` | 描边不透明度                 |
| `strokeWidth`   | `number` | 描边宽度                     |
| `fontSize`      | `number` | 字号                         |
| `fontFamily`    | `string` | 字体                         |

```typescript
// 设置方式
const node = Node.create('rect', { fill: '#ff0000' }); // 创建时
node.attrs.set('fill', '#00ff00'); // 单独设置
node.attrs.from({ fill: '#ff0000', opacity: 0.5 }); // 批量设置
node.attrs.merge({ stroke: '#000' }); // 合并
```

`Node.create()` 与 `attrs.from()` 对传入的属性对象做浅拷贝。多个节点可以复用同一份初始样式。使用 `set()`、`merge()` 或 `from()` 更新指定节点，嵌套数组等值仍共享引用，修改时请传入新值。

Canvas、SVG 与图表静态 SVG 都按先填充、后描边的顺序绘制。省略 `fill` 或设为 `'none'` 会留空，需要黑色填充时请显式设置 `fill: '#000'`。三个不透明度参数的取值范围都是 0 到 1，默认值为 1。填充使用 `opacity × fillOpacity`，描边使用 `opacity × strokeOpacity`。两者颜色都不透明、`opacity` 为 0.5 时，透明背景上重叠区域的不透明度约为 0.75。
