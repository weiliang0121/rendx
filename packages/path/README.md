# @weiliang0121/rendx-path

构建 SVG 路径，并从路径字符串计算包围盒。

## 安装

```bash
npm install @weiliang0121/rendx-path
```

## 用法

```ts
import { Path, pathBBox } from '@weiliang0121/rendx-path';

const path = new Path();
path.M(0, 0).L(100, 0).L(100, 100).Z();

const d = path.toString();
pathBBox(d); // 计算路径的包围盒
```

`Path` 依次追加绘图命令。开始一条独立路径前调用 `clear()`。`pathBBox()` 返回包含控制点的保守范围，结果为 `[minX, minY, maxX, maxY]` 或 `null`。

## 参考

`Path`、`pathBBox`

- [使用文档](https://weiliang0121.github.io/rendx/packages/path.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/path/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/path/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/path/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
