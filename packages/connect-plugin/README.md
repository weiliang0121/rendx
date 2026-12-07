# @weiliang0121/rendx-connect-plugin

连线交互：从端口拖出边，独占指针通道；可与 graph-plugin 协作生成边元素。

## 安装

```bash
npm install @weiliang0121/rendx-connect-plugin
```

## 用法

```typescript
import {connectPlugin} from '@weiliang0121/rendx-connect-plugin';

app.use(connectPlugin({edgeType: 'arrow', snapRadius: 24}));
```

## 导出

ConnectPlugin、connectPlugin

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/plugins/connect.html>
- 包级 API 与架构说明：[`packages/connect-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/connect-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/connect-plugin>

## License

MIT © wei.liang
