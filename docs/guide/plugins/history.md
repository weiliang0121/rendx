# History：快照撤销

History 按应用定义的操作边界记录 App 快照。`undo()` 和 `redo()` 在两条栈之间移动快照，恢复后同步绘制。两者返回是否执行了恢复，工具栏按钮可读取 `canUndo` 和 `canRedo`。

## 记录可取消的手势

在手势开始时调用 `begin()` 暂存操作前的场景。成功时调用返回对象的 `commit()`，此时才会新增撤销记录并清空重做栈。取消时调用 `cancel()` 丢弃暂存，原有的撤销和重做记录都保留。

```ts
import { historyPlugin, type HistoryStep } from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({ maxSteps: 50 });
app.use(history);

let dragStep: HistoryStep | undefined;
app.bus.on('drag:start', () => {
  dragStep = history.begin();
});
app.bus.on('drag:end', () => dragStep?.commit());
app.bus.on('drag:cancel', () => dragStep?.cancel());

let connectStep: HistoryStep | undefined;
app.bus.on('connect:start', () => {
  connectStep = history.begin();
});
app.bus.on('connect:complete', () => connectStep?.commit());
app.bus.on('connect:cancel', () => connectStep?.cancel());
```

`cancel()` 只丢弃历史快照。Drag 会把节点移回起点，Connect 会隐藏预览线。自定义操作如果已改动场景，宿主需要自行回滚。拖回原位或拖拽受限时，可以像[图编辑器示例](/graph-editor)一样比较 `drag:end` 的 `startPositions` 和 `endPositions`，位置没有变化就取消记录。

## 记录确定执行的修改

删除或清空等操作通过校验后，在修改场景**之前**调用 `push()`。它立即保存当前场景并清空重做栈。如果快捷键会打断手势，先取消手势，避免把临时位置存入历史。

```ts
history.push();
app.clear();
history.undo(); // 恢复清空之前的场景
```

## 快照范围

场景数据按[序列化契约](/api/serialization)保存。图元素恢复依赖已注册的类型定义。快照保留步数由 `maxSteps` 限制，超过上限后丢弃最早的记录。

[History 包参考](/packages/history-plugin)列出暂存的有效期、栈计数和重置方法。
