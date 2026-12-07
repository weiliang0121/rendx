# @weiliang0121/rendx-drag-plugin

节点拖拽：命中判定、约束与吸附，拖完把位移交回持有者。

## 安装

```bash
npm install @weiliang0121/rendx-drag-plugin
```

## 用法

```typescript
import {dragPlugin} from '@weiliang0121/rendx-drag-plugin';

// constraint 是 {axis: 'x' | 'y'} 这类声明；坐标吸附用 applyConstraint / snapToGrid 在
// 自己的 applyPosition 里算（它们是纯函数，收的是增量）
app.use(dragPlugin({constraint: {axis: 'x'}, threshold: 3}));
```

## 导出

DragPlugin、applyConstraint、clampToBounds、constrainDelta、dragPlugin、snapToGrid

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/plugins/drag.html>
- 包级 API 与架构说明：[`packages/drag-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/drag-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/drag-plugin>

## License

MIT © wei.liang
