# rendx-interpolate

插值器集合，支持数值、颜色、向量、矩阵等多种数据类型的平滑过渡。

## 数值与归一化

```typescript
import { lerp, normalize } from '@weiliang0121/rendx-interpolate';

const fn = lerp(0, 100); // (t) => 0..100
const n = normalize(0, 100); // (x) => 0..1
```

## 颜色插值

```typescript
import { interpolateColor } from '@weiliang0121/rendx-interpolate';

const colorFn = interpolateColor('#ff0000', '#0000ff');
colorFn(0.5); // 中间色
```

## 向量 / 矩阵

`decompose()` 返回平移、旋转、缩放和剪切分量。线性部分可写为旋转矩阵乘以 `[[sx, shear], [0, sy]]`，其中有符号的 `sy` 可以表示镜像。`interpolateMat2d()` 在两端之间插值这些分量，旋转按最短路径变化。它复用输出矩阵，需要保存多帧时请逐帧复制。

| 函数                      | 说明            |
| ------------------------- | --------------- |
| `slerp(a, b)`             | 球面线性插值    |
| `interpolateVec2(a, b)`   | 2D 向量插值     |
| `interpolateRotate(a, b)` | 旋转插值        |
| `interpolateMat2d(a, b)`  | 2D 仿射矩阵插值 |
| `decompose(mat2d)`        | 矩阵分解        |

## 通用

`interpolateValue(a, b)` 根据值类型选择插值实现。
