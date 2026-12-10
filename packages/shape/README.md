# @weiliang0121/rendx-shape

将基础形状、曲线、极坐标几何和符号写入 SVG 路径。

## 安装

```bash
npm install @weiliang0121/rendx-shape @weiliang0121/rendx-path
```

## 用法

```ts
import { Path } from '@weiliang0121/rendx-path';
import { createCircle, createRect } from '@weiliang0121/rendx-shape';

const path = new Path();
createCircle(path, { cx: 100, cy: 100, r: 40 });
createRect(path, { x: 0, y: 0, width: 50, height: 30 });
```

## 参考

常用入口为 `createShape`、`createCircle`、`createRect`、`createSector`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/shape.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/shape)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/shape/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
