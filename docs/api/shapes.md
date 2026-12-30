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
import { Node } from '@weiliang0121/rendx-engine';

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

所有形状都继承 `Shape`。绘制时由节点调用 `build()` 更新几何。

| 方法             | 说明                                         |
| ---------------- | -------------------------------------------- |
| `from(...args)`  | 设置形状参数                                 |
| `build()`        | 在需要更新时构建形状所需的几何数据           |
| `path()`         | 返回路径字符串，部分形状直接绘制，不生成路径 |
| `path2d()`       | 将路径数据转换为 Path2D 并缓存               |
| `hit(point)`     | 命中检测                                     |
| `useTransform()` | 形状动画入口                                 |
| `boundingBox`    | 形状包围盒                                   |
| `dispose()`      | 释放资源                                     |

`shape.hit(point)` 接收本地坐标 `[x, y]`。需要考虑世界变换、裁剪或路径的填充和描边时，使用 [`node.hit(point)`](./scene#命中检测) 并传入画布像素坐标。

`useTransform()` 在形状基类是空实现（返回 `this`）；只有 `sector` 与 `arc` 覆写了它，用来创建 `SectorTransform` / `ArcTransform`，动画实例落在 `shape.transform`。

## 文本换行与拾取

`text` 默认把原文交给后端绘制一次。调用 `shape.options({})` 后按 `\n`、`\r\n` 或 `\r` 换行，连续换行保留空行。传入 `maxWidth` 可继续按行宽折行。每次调用都替换整组选项，调用 `shape.options()` 恢复单行。

```typescript
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 280, height: 160, renderer: 'svg' });
app.mount(document.body);
const label = Node.create('text', { fill: '#333', fontSize: 18, textAnchor: 'middle' });
label.shape.from('本月销售额\n华东和华南地区合计', 140, 32);
label.shape.options({ maxWidth: 110, lineHeight: 26 });
app.scene.add(label);
app.render();

const lines = label.shape.layout?.lines;
const first = lines?.[0]?.box;
if (first) console.log(app.scene.pick(label.localToWorld([first.cx, first.cy])) === label);
```

| `TextLayoutOptions` | 含义                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxWidth`          | 本地坐标系中的可用行宽。优先在词间空白处断行。中文或超长单词按字素拆开，缺少 `Intl.Segmenter` 时按 Unicode 码点拆开。单个超宽字素独占一行。 |
| `lineHeight`        | 相邻两行的基线间距，默认字号的 1.2 倍。多行模式的缺省字体是 10px sans-serif。                                                               |

两项都可省略，传入时必须是有限正数。第一行使用 `from(text, x, y)` 的锚点和基线，后续各行沿本地 y 轴依次下移。`textAnchor` 可取 `start`、`middle` 或 `end`。多行模式把 `dominantBaseline: 'middle'` 和 `'central'` 都按居中处理。

绘制后，`shape.layout.lines` 保存每行的文本、基线位置 `y` 和本地包围盒 `box`。`shape.boundingBox` 包含所有可见行，拾取逐行检查，因此行间、空行和短行末尾的留白不会命中。文字、样式、排版选项或实例测量函数变化后，下一次绘制会重新排版。

测量优先使用 `shape.measure`，其次是 `TextShape.defaultMeasure`。注入函数接收文本和节点属性，返回含宽高的 `BoundingBox` 或 `null`。未注入时，单行模式默认不测量，多行模式使用 `OffscreenCanvas`。无法测量时仍绘制显式分行的原文，无法测量的行没有拾取范围，整段也不参与视口裁剪。快照保留原文和排版选项，恢复后按当前环境重新测量，实例测量函数需要重新指定。

## Attributes

`node.attrs` 保存节点的视觉属性。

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
node.attrs.from({ fill: '#ff0000', opacity: 0.5 }); // 替换全部属性
node.attrs.merge({ stroke: '#000' }); // 合并
```

`Node.create()` 与 `attrs.from()` 对传入的属性对象做浅拷贝。多个节点可以复用同一份初始样式。使用 `set()`、`merge()` 或 `from()` 更新指定节点，嵌套数组等值仍共享引用，修改时请传入新值。

Canvas、SVG 与图表静态 SVG 都按先填充、后描边的顺序绘制。省略 `fill` 或设为 `'none'` 会留空，需要黑色填充时请显式设置 `fill: '#000'`。三个不透明度参数的取值范围都是 0 到 1，默认值为 1。填充使用 `opacity × fillOpacity`，描边使用 `opacity × strokeOpacity`。两者颜色都不透明、`opacity` 为 0.5 时，透明背景上重叠区域的不透明度约为 0.75。
