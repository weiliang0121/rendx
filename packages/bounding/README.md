# @weiliang0121/rendx-bounding

构建、扩展和变换轴对齐包围盒，并查询点或区域。

## 安装

```bash
npm install @weiliang0121/rendx-bounding
```

## 用法

```ts
import { BoundingBox } from '@weiliang0121/rendx-bounding';

const box = new BoundingBox();
box.set(10, 20, 100, 50);
box.expandPoint(200, 100); // 扩展包围盒以包含该点
box.toArray(); // [x, y, width, height]
```

## 参考

常用入口为 `BoundingBox`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/bounding.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/bounding)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/bounding/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
