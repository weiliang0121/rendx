# @weiliang0121/rendx-curve

使用直线、阶梯、样条或单调插值将点集写入路径。

## 安装

```bash
npm install @weiliang0121/rendx-curve @weiliang0121/rendx-path
```

## 用法

```ts
import { natural } from '@weiliang0121/rendx-curve';
import { Path } from '@weiliang0121/rendx-path';

const path = new Path();
natural(path, [
  [0, 0],
  [24, 40],
  [48, 16],
]);
path.toString();
```

## 参考

常用入口为 `curveMap`、`linear`、`cardinal`、`catmullRom`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/curve.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/curve)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/curve/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
