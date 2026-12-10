# rendx-curve

将离散数据点通过直线、阶梯、样条等方式连接成路径。各曲线函数向调用方提供的 Path 追加命令。

## 类型

```typescript
type Curve = (path: Path, points: [number, number][], start?: boolean) => void;
```

## 曲线函数

| 函数                | 说明             |
| ------------------- | ---------------- |
| `linear`            | 线性连接         |
| `step`              | 阶梯             |
| `stepBefore`        | 前置阶梯         |
| `stepAfter`         | 后置阶梯         |
| `bumpX`             | X 方向凸起       |
| `bumpY`             | Y 方向凸起       |
| `natural`           | 自然样条         |
| `monotoneX`         | X 单调三次       |
| `monotoneY`         | Y 单调三次       |
| `basis`             | B 样条           |
| `cardinal(tension)` | Cardinal 样条    |
| `catmullRom(alpha)` | Catmull-Rom 样条 |

## 按名称选择曲线

```typescript
import { curveMap } from '@weiliang0121/rendx-curve';
import { Path } from '@weiliang0121/rendx-path';

const path = new Path();
curveMap.natural(path, [
  [0, 0],
  [24, 40],
  [48, 16],
]);
```
