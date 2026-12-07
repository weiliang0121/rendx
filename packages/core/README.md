# @weiliang0121/rendx-core

基础类型与工具函数：数组、数学、判断、格式化、防抖节流。零依赖，其他所有包建在它上面。

## 安装

```bash
npm install @weiliang0121/rendx-core
```

## 用法

```typescript
import {ascending, extent, count, isNil} from '@weiliang0121/rendx-core';

extent([3, 1, 5]); // [1, 5]
[3, 1, 5].sort(ascending); // [1, 3, 5]
count([1, 2, null, 3]); // 3：跳过 null / undefined
isNil(undefined); // true
```

## 导出

Bin、Bisector、arrayFromRange、arrayFromThresholds、ascending、attrOf、calcCenter、clamper、compose、convertP2C、count、d2r、debounce、defaultsDeep、descending、extent、extentBy、financial、financialFormat、flatGroupBy、groupBy、hashFnv32a、identity、inRange、isArr、isBool、isDate、isDateString、isEmpty、isFunc、isHTMLElement、isNaN、isNil、isNone、isNull、isNum、isNumEq、isObj、isStr、isUndef、lowercase、max、maxBy、mean、median、min、minBy、nice、niceForce、normalizeDegree、normalizeRadian、numDelta、quantile、quickSort、quickselect、r2d、range、replace、startsWith、subAttrs 等 71 个

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/core.html>
- 包级 API 与架构说明：[`packages/core/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/core/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/core>

## License

MIT © wei.liang
