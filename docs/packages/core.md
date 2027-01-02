# rendx-core

类型定义、守卫、数组与数学工具，以及渲染器接口。该包没有运行时依赖，可单独使用。

## 类型

```ts
type Point = [number, number];
type Vec2 = [number, number];
type Vec3 = [number, number, number];
type Mat2d = [number, number, number, number, number, number];
type Size = { width: number; height: number };
type RGBA = [number, number, number, number];
type RGB = [number, number, number];
type AO = { [key: string]: any };
type GF = (...args: any[]) => any;
```

矩阵运算不在这个包里。引擎用 `gl-matrix` 做变换，`Mat2d` 只是一个长度 6 的元组，用来在层、节点和渲染器之间传递。

## 守卫

`isNum`、`isArr`、`isStr`、`isBool`、`isObj`、`isFunc`、`isUndef`、`isNull`、`isNil`、`isNone`、`isNaN`、`isEmpty`、`isDateString`、`isDate`、`isHTMLElement`。

`isNum` 排除 `NaN`；`isNil` 是 `undefined` 或 `null`；`isNone` 只判断字符串 `'none'`——渲染器用它决定不填充、不描边，和“值为空”不是同一件事。

## 数组与统计

`count`、`min` / `max`、`minBy` / `maxBy`、`sum`、`mean`、`extent` / `extentBy`、`range`、`uniqueArray`、`ascending` / `descending`、`quantile`、`median`。另外有 `bisector`、`quickselect`、`bin`（直方图分箱）与排序工具。

`count()` 默认跳过 `null` 与 `undefined`，传入 `false` 则计入所有元素。`extent()` 只比较可用数字。没有浏览器 DOM 时，`isHTMLElement()` 返回 `false`。

## 数学与刻度

角度与弧度互换是 `r2d` / `d2r`，还有 `normalizeRadian`、`calcCenter`、`inRange`，以及返回钳位函数的 `clamper`。

刻度相关的是 `ticks`、`tickStep`、`tickIncrement`、`nice`、`niceForce`。`ticks` 生成刻度数组，`nice` 把区间扩到整齐的边界。取整时保留原始数据范围，生成的刻度落在传入的区间内。图表插件在连续和时间标度的配置之上使用刻度工具。

`tickIncrement` 的负返回值表示步长的负倒数，例如 `-10` 表示步长为 0.1。极小区间的倒数可能超出浮点数范围，此时直接返回正步长。例如 `ticks(1e-310, 3e-310, 4)` 会给出从 `1e-310` 到 `3e-310` 的五个刻度，步长为 `5e-311`。只需要带方向的实际步长时，使用 `tickStep`。

在这类极小区间内，如果多个刻度舍入到同一个浮点数，`ticks` 只保留一次。`Bin` 按实际刻度分箱，内部边界上的值归入右侧箱，指定区间的上限归入最后一箱。

## 对象与函数

`uid()` 生成 UUID v4，`uid8()` 取前 8 位——短、够用，但不保证全局唯一。`compose` 从左到右组合函数（`compose(f, g)(x)` 即 `g(f(x))`），`debounce` / `throttle` 是常规实现，`defaultsDeep(target, sources)` 按来源顺序补全默认值，`groupBy(arr, ...keys)` 支持多级分组。

`defaultsDeep()` 直接更新目标。普通值和数组只填入值为 `undefined` 的字段，数组按引用赋值。默认值为对象时会递归合并，目标中的非对象值会先被替换为空对象。

## 渲染器接口

`svgPaintAttributes(attrs)` 供 SVG 后端使用。图形同时启用填充和描边时，它将数值型 `opacity` 分别乘进 `fillOpacity` 和 `strokeOpacity`。无需换算时返回原对象。调用方应将结果视为只读。

`IGraphicsRenderer` 是所有后端的共同接口：`el`、`getSize()`、`resize()`、`clear()`、`save()` / `restore()`、`translate` / `rotate` / `scale`、`setTransform`、`setAttributes`、`rect` / `line` / `circle` / `text` / `path` / `image`、`clipPath`、`gradient`、`dispose`。`path(d, source?)` 的第二个参数是可选的 `PathSource`（能给出缓存好的 `Path2D`），可选的 `flush()` 在一帧画完时调用。

引擎只通过这个接口绘制，所以自定义后端不需要改引擎：实现该接口后，将构造工厂传给 `new App({renderer: size => new MyRenderer(size)})`。`rendx-canvas` 与 `rendx-svg` 是两个现成实现。

## 相关包

路径与包围盒见[Path](./path)和[Bounding](./bounding)，矩阵插值见[Interpolate](./interpolate)。后端实现见 [Canvas](./canvas) 与 [SVG](./svg)。
