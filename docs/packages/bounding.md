# rendx-bounding

轴对齐包围盒（AABB）的计算与操作，是形状碰撞检测、布局计算的基础。

## 构建 BoundingBox

```typescript
import { BoundingBox } from '@weiliang0121/rendx-bounding';

const box = BoundingBox.fromRect(10, 20, 100, 80);
const same = BoundingBox.fromPoints(110, 100, 10, 20);
const larger = box.expandPoint(140, 110);
larger.toArray(); // [10, 20, 130, 90]
```

`fromRect()` 接收左上角和宽高，`fromPoints()` 接收两个对角点，点的顺序不影响结果。`set()` 会改写原对象，`expandPoint()`、`intersection()`、`union()` 和 `pad()` 返回新对象。

## 坐标与尺寸

| 属性                        | 说明       |
| --------------------------- | ---------- |
| `x`, `y`, `width`, `height` | 基本尺寸   |
| `cx`, `cy`                  | 中心点     |
| `right`, `bottom`           | 右/下边界  |
| `radius`                    | 内切圆半径 |
| `aspect`                    | 宽高比     |
| `area`                      | 面积       |
| `empty`                     | 是否为空   |

## 空间操作

`pad(padding, outward = false)`：`padding` 为 `[top, right, bottom, left]` 四元组，`outward` 默认 `false`（内缩），传 `true` 则外扩。

| 方法                            | 说明         |
| ------------------------------- | ------------ |
| `containsPoint(x, y)`           | 点包含检测   |
| `containsBox(box)`              | 盒包含检测   |
| `intersects(box)`               | 相交检测     |
| `intersection(box)`             | 返回相交区域 |
| `union(box)`                    | 返回并集     |
| `expandPoint(x, y)`             | 扩展包含点   |
| `pad(padding, outward = false)` | 内边距       |
| `vertices()`                    | 四个顶点     |

`containsPoint()` 包含边界。两个正面积矩形仅接触边或角时，`intersects()` 返回 `false`。宽或高小于等于 0 时，`empty` 为 `true`。读取交集尺寸前先检查它，完全分离的矩形可能得到负的交集宽高。
