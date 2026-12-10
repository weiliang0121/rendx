# @weiliang0121/rendx-core

供 Rendx 各包使用的基础类型，以及数组、分类、刻度和对象工具。

## 安装

```bash
npm install @weiliang0121/rendx-core
```

## 用法

```ts
import { ascending, extent, count, isNil } from '@weiliang0121/rendx-core';

extent([3, 1, 5]); // [1, 5]
[3, 1, 5].sort(ascending); // [1, 3, 5]
count([1, 2, null, 3]); // 3
isNil(undefined); // true
```

## 参考

常用入口为 `extent`、`count`、`ticks`、`nice`、`isNil`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/core.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/core)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/core/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
