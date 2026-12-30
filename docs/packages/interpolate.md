# rendx-interpolate

插值器集合，支持数值、颜色、向量、矩阵等多种数据类型的平滑过渡。

## 数值与归一化

```typescript
import { lerp, normalize } from '@weiliang0121/rendx-interpolate';

const fn = lerp(0, 100);
fn(0.25); // 25
const n = normalize(0, 100);
n(150); // 1.5
```

两个函数均允许外推。上下界相同时，`normalize()` 返回的函数始终给出 `0.5`。

## 颜色插值

使用六位十六进制色值或 `rgb(r, g, b)` 整数字符串，结果为六位十六进制色值。

```typescript
import { interpolateColor } from '@weiliang0121/rendx-interpolate';

const colorFn = interpolateColor('#ff0000', '#0000ff');
colorFn(0.5); // 中间色
```

## 向量 / 矩阵

`decompose()` 返回平移、旋转、缩放和剪切分量。线性部分可写为旋转矩阵乘以 `[[sx, shear], [0, sy]]`，其中有符号的 `sy` 可以表示镜像。`interpolateMat2d()` 在两端之间插值这些分量，旋转按最短路径变化。它复用输出矩阵，需要保存多帧时请逐帧复制。

| 函数                      | 说明                         |
| ------------------------- | ---------------------------- |
| `slerp(a, b)`             | 单位向量的球面插值，复用结果 |
| `interpolateVec2(a, b)`   | 二维向量插值，复用结果       |
| `interpolateRotate(a, b)` | 旋转插值                     |
| `interpolateMat2d(a, b)`  | 2D 仿射矩阵插值              |
| `decompose(mat2d)`        | 矩阵分解                     |

## 通用

`interpolateValue(a, b)` 对两个数值使用 `lerp()`，对两个字符串使用 `interpolateColor()`。两端类型不同时，返回的函数始终给出起始值。
