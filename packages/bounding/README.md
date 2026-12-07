# @weiliang0121/rendx-bounding

包围盒：从矩形、点集构造，扩展、合并、命中，以及局部坐标与世界坐标互转。

## 安装

```bash
npm install @weiliang0121/rendx-bounding
```

## 用法

```typescript
import {BoundingBox} from '@weiliang0121/rendx-bounding';

const box = new BoundingBox();
box.set(10, 20, 100, 50);
box.expandPoint(200, 100); // 把它自己撑到包含该点
box.toArray(); // [x, y, width, height]
```

## 导出

BoundingBox

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/bounding.html>
- 包级 API 与架构说明：[`packages/bounding/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/bounding/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/bounding>

## License

MIT © wei.liang
