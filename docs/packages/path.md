# rendx-path

构造 SVG 路径字符串并计算边界。基础矩形、圆形等引擎节点也可以直接调用后端的基础绘制方法。

## Path

```typescript
import { Path } from '@weiliang0121/rendx-path';

const p = new Path();
p.M(10, 10).L(100, 10).L(100, 100).Z();
console.log(p.toString()); // "M10 10 L100 10 L100 100 Z "
```

### 绝对命令

| 方法                                 | 说明       |
| ------------------------------------ | ---------- |
| `M(x, y)`                            | 移动到     |
| `L(x, y)`                            | 直线到     |
| `H(x)`                               | 水平线     |
| `V(y)`                               | 垂直线     |
| `C(x1, y1, x2, y2, x, y)`            | 三次贝塞尔 |
| `Q(x1, y1, x, y)`                    | 二次贝塞尔 |
| `A(rx, ry, rot, large, sweep, x, y)` | 弧线       |
| `Z()`                                | 闭合       |

### 相对命令

`l`, `h`, `v`, `c`, `q`, `a` — 参数相同但基于当前位置的相对偏移。

### 工具

| 方法         | 说明                |
| ------------ | ------------------- |
| `toString()` | 输出 SVG 路径字符串 |
| `clear()`    | 清空路径            |

## pathBBox

从 SVG path `d` 字符串中解析轴对齐包围盒 (AABB)。

```typescript
import { pathBBox } from '@weiliang0121/rendx-path';

const bbox = pathBBox('M10 20 L110 20 L110 80 L10 80 Z');
// [10, 20, 110, 80]  →  [minX, minY, maxX, maxY]

pathBBox(''); // null
```

### 签名

`pathBBox(d: string): [number, number, number, number] | null`

`pathBBox()` 能读取 `M/m`、`L/l`、`H/h`、`V/v`、`C/c`、`Q/q`、`S/s`、`T/t`、`A/a` 和 `Z/z`。上面的 `Path` 构建器只提供其中一部分方法，已有的 SVG 字符串可以直接传给解析器。

返回值适合裁剪和命中预筛，范围可能大于实际路径。贝塞尔曲线计入控制点，含平滑曲线的反射控制点。椭圆弧先按端点距离修正半径，再根据旋转后的投影半径扩展范围，大弧还会覆盖椭圆远端。
