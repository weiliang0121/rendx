# @weiliang0121/rendx-interpolate

插值器：数值、颜色、向量、矩阵，以及旋转与角度归一的辅助函数。

## 安装

```bash
npm install @weiliang0121/rendx-interpolate
```

## 用法

```typescript
import {interpolateColor, lerp} from '@weiliang0121/rendx-interpolate';

lerp(0, 100, 0.25); // 25
interpolateColor('#000000', '#ffffff')(0.5); // 中间灰
```

## 导出

decompose、interpolateColor、interpolateColors、interpolateMat2d、interpolateRotate、interpolateValue、interpolateVec2、lerp、normalize、slerp

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/interpolate.html>
- 包级 API 与架构说明：[`packages/interpolate/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/interpolate/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/interpolate>

## License

MIT © wei.liang
