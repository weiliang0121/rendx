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

几何函数向传入的 `Path` 追加命令。需要独立的路径字符串时可重新创建路径，或在下一次绘制前调用 `clear()`。

## 参考

`createShape`、`createCircle`、`createRect`、`createSector`

- [使用文档](https://weiliang0121.github.io/rendx/packages/shape.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/shape/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/shape/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/shape/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
