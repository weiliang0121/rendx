# rendx-ease

缓动函数集合，为动画系统提供非线性时间映射。

## 类型

```typescript
type Ease = (t: number) => number;
```

## 缓动曲线（31 条）

10 个族各 3 个方向（30 条）加 `linear`，共 31 条，也就是 `easeMap` 的 31 个 key。
这个数字以前写成 33：库对外导出的函数的确不止 31 个（`polyIn` / `polyOut` / `polyInOut` 三个工厂，
再加上 `ease` 与 `easeMap` 本身），但能被 `easeMap` 按名字查到的就是 31 条，写 33 会把
「导出的函数数」和「可查找的曲线数」混成一件事。

下表列的是 `easeMap` 的 key，前缀式：`in{族}` / `out{族}` / `inOut{族}`。导出的函数名反着写
（`{族}In` / `{族}Out` / `{族}InOut`，如 `quadIn`），两者不能混用——key 拼错不会报错，
`ease()` 静默回退到 `linear`。

| 族      | In          | Out          | InOut          |
| ------- | ----------- | ------------ | -------------- |
| quad    | `inQuad`    | `outQuad`    | `inOutQuad`    |
| cubic   | `inCubic`   | `outCubic`   | `inOutCubic`   |
| quart   | `inQuart`   | `outQuart`   | `inOutQuart`   |
| quint   | `inQuint`   | `outQuint`   | `inOutQuint`   |
| sine    | `inSine`    | `outSine`    | `inOutSine`    |
| exp     | `inExp`     | `outExp`     | `inOutExp`     |
| circ    | `inCirc`    | `outCirc`    | `inOutCirc`    |
| back    | `inBack`    | `outBack`    | `inOutBack`    |
| elastic | `inElastic` | `outElastic` | `inOutElastic` |
| bounce  | `inBounce`  | `outBounce`  | `inOutBounce`  |

另外 `linear` 本身就是一个 key（也是查不到时的回退）；`polyIn(n)` / `polyOut(n)` / `polyInOut(n)`
是返回 `Ease` 的工厂，**不**注册进 `easeMap`——`ease('polyIn')` 查不到，会回退 `linear`。

## 注册表

```typescript
import {ease, easeMap} from '@weiliang0121/rendx-ease';

const fn = ease('inOutCubic'); // (t: number) => number
```
