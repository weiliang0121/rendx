# @weiliang0121/rendx-selection-plugin

选择与高亮：点选、Shift 多选、框选、悬停，overlay 可替换。

## 安装

```bash
npm install @weiliang0121/rendx-selection-plugin
```

## 用法

```typescript
import {selectionPlugin} from '@weiliang0121/rendx-selection-plugin';

app.use(selectionPlugin({enableHover: true}));
```

## 导出

SelectionPlugin、getWorldBBox、selectionPlugin

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/plugins/selection.html>
- 包级 API 与架构说明：[`packages/selection-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/selection-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/selection-plugin>

## License

MIT © wei.liang
