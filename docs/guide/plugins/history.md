# History：快照撤销

History 按应用定义的操作边界记录 App 快照。调用 `push()` 保存操作前的状态并清空重做栈。`undo()` 和 `redo()` 在两条栈之间移动快照，恢复后同步绘制。

## 在用户操作前保存

```ts
import { historyPlugin } from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({ maxSteps: 50 });
app.use(history);

app.bus.on('drag:start', () => history.push());
app.bus.on('connect:start', () => history.push());
```

把 `history.undo()` 和 `history.redo()` 绑定到工具栏或快捷键。两者返回是否执行了恢复；按钮状态可从 `canUndo` 和 `canRedo` 读取。

## 快照范围

场景数据按[序列化契约](/api/serialization)保存。图元素恢复依赖已注册的类型定义。快照保留步数由 `maxSteps` 限制；超过上限后丢弃最早的记录。

[History 包参考](/packages/history-plugin)列出栈计数和重置方法。
