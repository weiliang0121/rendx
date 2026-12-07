# rendx-ease

缓动函数集合，为动画系统提供非线性时间映射。

## 类型

```typescript
type Ease = (t: number) => number;
```

## 缓动曲线（31 条）

10 个族各 3 个方向（30 条）加 `linear`，共 31 条，也就是 `easeMap` 的 31 个 key。
这个数字以前写成 33：库对外导出的函数的确不止 31 个（`ease` 是 `linear` 的别名），
但能被 `easeMap` 按名字查到的就是 31 条，写 33 会把「导出的函数数」和「可查找的曲线数」混成一件事。

| 族      | In          | Out          | InOut          |
| ------- | ----------- | ------------ | -------------- |
| quad    | `quadIn`    | `quadOut`    | `quadInOut`    |
| cubic   | `cubicIn`   | `cubicOut`   | `cubicInOut`   |
| quart   | `quartIn`   | `quartOut`   | `quartInOut`   |
| quint   | `quintIn`   | `quintOut`   | `quintInOut`   |
| sine    | `sineIn`    | `sineOut`    | `sineInOut`    |
| exp     | `expIn`     | `expOut`     | `expInOut`     |
| circ    | `circIn`    | `circOut`    | `circInOut`    |
| back    | `backIn`    | `backOut`    | `backInOut`    |
| elastic | `elasticIn` | `elasticOut` | `elasticInOut` |
| bounce  | `bounceIn`  | `bounceOut`  | `bounceInOut`  |

特殊：`linear`, `polyIn(n)`, `polyOut(n)`, `polyInOut(n)`

## 注册表

```typescript
import {ease, easeMap} from 'rendx-ease';

const fn = ease('cubicInOut'); // (t: number) => number
```
