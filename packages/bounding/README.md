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
const expanded = box.expandPoint(200, 100);
expanded.toArray(); // [10, 20, 190, 80]
```

`set()` 改写当前实例。`expandPoint()`、`union()` 和 `intersection()` 返回新实例。判断交集是否有面积时读取 `empty`。

## 参考

`BoundingBox`

- [使用文档](https://weiliang0121.github.io/rendx/packages/bounding.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/bounding/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/bounding/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/bounding/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
