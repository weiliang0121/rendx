# @weiliang0121/rendx-interpolate

对数值、颜色、向量与仿射矩阵插值。

## 安装

```bash
npm install @weiliang0121/rendx-interpolate
```

## 用法

```ts
import { interpolateColor, lerp } from '@weiliang0121/rendx-interpolate';

lerp(0, 100)(0.25); // 25
interpolateColor('#000000', '#ffffff')(0.5); // 中间灰
```

`lerp()` 允许外推。向量与矩阵插值器会复用结果，保存中间帧时请复制对应的值。

## 参考

`lerp`、`interpolateColor`、`interpolateMat2d`

- [使用文档](https://weiliang0121.github.io/rendx/packages/interpolate.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/interpolate/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/interpolate/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/interpolate/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
