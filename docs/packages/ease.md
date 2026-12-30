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

`polyIn(n)`、`polyOut(n)` 和 `polyInOut(n)` 按指数创建缓动函数。直接调用这些工厂即可。`easeMap` 只包含上表列出的名称和 `linear`。弹性和回弹类曲线中，`back` 与 `elastic` 允许进度暂时超出 0 到 1。

## 注册表

```typescript
import { ease } from '@weiliang0121/rendx-ease';

const fn = ease('inOutCubic'); // (t: number) => number
```
