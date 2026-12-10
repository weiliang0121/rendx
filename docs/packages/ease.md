# rendx-ease

缓动函数集合，为动画系统提供非线性时间映射。

## 类型

```typescript
type Ease = (t: number) => number;
```

## 缓动曲线（31 条）

`easeMap` 收录 10 个族的三个方向以及 `linear`，共 31 条。按名称查找使用方向前缀（例如 `inQuad`），具名导出使用方向后缀（例如 `quadIn`）。未知键由 `ease()` 回退到 `linear`。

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
import { ease } from '@weiliang0121/rendx-ease';

const fn = ease('inOutCubic'); // (t: number) => number
```
