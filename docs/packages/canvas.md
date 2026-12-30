# rendx-canvas

`CanvasRenderer` 用 Canvas 2D 实现 `IGraphicsRenderer` 接口。

## CanvasRenderer

```typescript
import { CanvasRenderer } from '@weiliang0121/rendx-canvas';

const renderer = new CanvasRenderer({ width: 800, height: 600 });
renderer.setAttributes({ fill: '#2563eb' });
renderer.circle(80, 60, 32);
document.body.appendChild(renderer.el);
```

### 生命周期

`getSize()` 返回逻辑尺寸，`pixelRatio` 返回位图像素比。绘制时使用逻辑像素，`clear()` 按实际位图尺寸清屏。像素比小于 1 或调整尺寸后也能清除画布边缘。填充和描边的不透明度分别计算，详见[节点属性](/api/shapes#attributes)。

| 方法           | 说明                         |
| -------------- | ---------------------------- |
| `el`           | Canvas DOM 元素 (getter)     |
| `pixelRatio`   | 创建渲染器时使用的设备像素比 |
| `getSize()`    | 返回当前尺寸                 |
| `resize(size)` | 调整画布大小                 |
| `clear()`      | 清除画布内容                 |
| `dispose()`    | 释放资源                     |

### 渲染

| 方法                                         | 说明         |
| -------------------------------------------- | ------------ |
| `save() / restore()`                         | 状态栈       |
| `setTransform(a,b,c,d,e,f)`                  | 设置变换矩阵 |
| `setAttributes(attrs)`                       | 设置视觉属性 |
| `rect / circle / line / text / path / image` | 绘制命令     |
| `clipPath({id, path})`                       | 裁剪路径     |
| `gradient(options)`                          | 渐变填充     |

### 局部绘制

`drawRegion(left, top, right, bottom, paint)` 使用逻辑像素边界。渲染器向外对齐到设备像素，额外留出一个设备像素，再裁剪并清除该区域。回调 `paint(left, top, right, bottom)` 收到实际清除范围的逻辑坐标，需要按原顺序重放所有与该区域相交的图形。回调结束时恢复上下文。使用引擎时，由 [`layer.dirtyRect`](/api/scene#大图层的拾取与重绘) 管理范围、叠放顺序和整层回退。
