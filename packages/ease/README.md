# @weiliang0121/rendx-ease

缓动曲线：10 个族各 3 个方向加 `linear`，共 31 条（`easeMap`）；也都能单独 import。

## 安装

```bash
npm install @weiliang0121/rendx-ease
```

## 用法

```typescript
import {bounceOut, easeMap} from '@weiliang0121/rendx-ease';

easeMap.quadIn(0.5); // 按名字取
bounceOut(0.5); // 直接 import；注意它不单调——回弹就是靠末尾那几下凹陷
```

## 导出

backIn、backInOut、backOut、bounceIn、bounceInOut、bounceOut、circIn、circInOut、circOut、cubicIn、cubicInOut、cubicOut、ease、easeMap、elasticIn、elasticInOut、elasticOut、expIn、expInOut、expOut、linear、polyIn、polyInOut、polyOut、quadIn、quadInOut、quadOut、quartIn、quartInOut、quartOut、quintIn、quintInOut、quintOut、sineIn、sineInOut、sineOut

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/ease.html>
- 包级 API 与架构说明：[`packages/ease/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/ease/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/ease>

## License

MIT © wei.liang
