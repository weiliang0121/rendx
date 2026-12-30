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

默认从第一个点开始新路径。如果路径已到达首点，传入第三个参数 `false` 可以接续上一段。

## 参考

`curveMap`、`linear`、`cardinal`、`catmullRom`

- [使用文档](https://weiliang0121.github.io/rendx/packages/curve.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/curve/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/curve/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/curve/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
