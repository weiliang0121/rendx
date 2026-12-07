# rendx-core

类型定义、守卫、数组与数学工具，以及渲染器接口。零依赖，可以被任何包单独引入，也可以脱离 Rendx 使用。

## 类型

```ts
type Point = [number, number];
type Vec2 = [number, number];
type Vec3 = [number, number, number];
type Mat2d = [number, number, number, number, number, number];
type Size = {width: number; height: number};
type RGBA = [number, number, number, number];
type RGB = [number, number, number];
type AO = {[key: string]: any};
type GF = (...args: any[]) => any;
```

矩阵运算不在这个包里。引擎用 `gl-matrix` 做变换，`Mat2d` 只是一个长度 6 的元组，用来在层、节点和渲染器之间传递。

## 守卫

`isNum`、`isArr`、`isStr`、`isBool`、`isObj`、`isFunc`、`isUndef`、`isNull`、`isNil`、`isNone`、`isNaN`、`isEmpty`、`isDateString`、`isDate`、`isHTMLElement`。

`isNum` 排除 `NaN`；`isNil` 是 `undefined` 或 `null`；`isNone` 只判断字符串 `'none'`——渲染器用它决定不填充、不描边，和“值为空”不是同一件事。

## 数组与统计

`count`、`min` / `max`、`minBy` / `maxBy`、`sum`、`mean`、`extent` / `extentBy`、`range`、`uniqueArray`、`ascending` / `descending`、`quantile`、`median`。另外有 `bisector`、`quickselect`（全小写，仿 quickselect 库的命名）、`bin`（直方图分箱）与排序工具。

## 数学与刻度

角度与弧度互换是 `r2d` / `d2r`，还有 `normalizeRadian`、`calcCenter`、`inRange`，以及返回钳位函数的 `clamper`。

刻度相关的是 `ticks`、`tickStep`、`tickIncrement`、`nice`、`niceForce`。`ticks` 生成刻度数组，`nice` 把区间扩到整齐的边界。这些是图表的零件，Rendx 没有把它们组装成图表。

## 对象与函数

`uid()` 生成 UUID v4，`uid8()` 取前 8 位——短、够用，但不保证全局唯一。`compose` 从左到右组合函数（`compose(f, g)(x)` 即 `g(f(x))`），`debounce` / `throttle` 是常规实现，`defaultsDeep(target, sources)` 深合并对象并且只填缺失值，`groupBy(arr, ...keys)` 支持多级分组。

`defaultsDeep` 不合并数组：遇到数组直接赋值。这一点在合并样式配置时要注意。

## 渲染器接口

`IGraphicsRenderer` 是所有后端的共同接口：`el`、`getSize()`、`resize()`、`clear()`、`save()` / `restore()`、`translate` / `rotate` / `scale`、`setTransform`、`setAttributes`、`rect` / `line` / `circle` / `text` / `path` / `image`、`clipPath`、`gradient`、`dispose`。`path(d, source?)` 的第二个参数是可选的 `PathSource`（能给出缓存好的 `Path2D`），可选的 `flush()` 在一帧画完时调用。

引擎只通过这个接口绘制，所以自定义后端不需要改引擎：实现它，传给 `new App({renderer})` 即可。`rendx-canvas` 与 `rendx-svg` 是两个现成实现。

## 依赖与边界

没有依赖。被 `rendx-bounding`、`rendx-path`、`rendx-shape`、`rendx-canvas`、`rendx-svg` 和 `rendx-engine` 使用。

没有颜色解析（颜色字符串原样交给 Canvas 或 SVG）、没有矩阵运算、没有日期格式化、没有 DOM 查询。工具函数面向框架内部编写，不承诺长期稳定的公开 API。

相关包：[rendx-bounding](./bounding)、[rendx-path](./path)、[rendx-canvas](./canvas)。
