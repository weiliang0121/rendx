---
'@weiliang0121/rendx-shape': patch
---

`createArea()` 与 `createSector()` 不再改写调用方传进来的数据

两处都是「算对了，但把入参动了」：

- `createArea()` 用 `lowerPoints.reverse()` 让下边界从右往左回描。`reverse()` 是原地操作，
  于是调用方手里的数组被翻了过来；同一个 points 第二次画时方向就反了。引擎的
  `AreaShape` 正是复用同一批 `lowerSegments`，所以它在重绘时下边界会交替翻转。
  现在反转的是副本。
- `createSector()` 为了两边各让 `padAngle / 2`，把结果写回 `options.startAngle / endAngle`。
  调用方复用同一个 spec 时，每画一次角度就再缩一点，缝隙越画越大。现在算在局部变量里。

两次调用的输出与改之前逐字相同（单次调用时），变的只是不再有副作用。
