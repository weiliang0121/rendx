# @weiliang0121/rendx-history-plugin

撤销 / 重做：接管 `toJSON` / `restoreFromJSON`，按操作记录快照栈。

## 安装

```bash
npm install @weiliang0121/rendx-history-plugin
```

## 用法

```typescript
import {historyPlugin} from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({maxSteps: 50});
app.use(history);

history.push(); // 记一条快照（通常在改动之前调）
history.undo(); // 有东西可退时返回 true
history.redo();
```

## 导出

historyPlugin

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/history-plugin.html>
- 包级 API 与架构说明：[`packages/history-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/history-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/history-plugin>

## License

MIT © wei.liang
