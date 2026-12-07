# rendx-history-plugin

基于场景快照的撤销/重做（Undo/Redo）插件。通过 `push()` 保存当前场景状态，`undo()` / `redo()` 在快照间切换。

安装示例和使用顺序见[插件指南](/guide/plugins/history)。

## 选项

```typescript
interface HistoryPluginOptions {
  /** 最大历史步数（默认 50），超出 FIFO 淘汰 */
  maxSteps?: number;
}
```

## API

| 方法/属性   | 类型               | 说明                     |
| ----------- | ------------------ | ------------------------ |
| `push()`    | method             | 保存当前场景快照到撤销栈 |
| `undo()`    | method → `boolean` | 撤销，返回是否成功       |
| `redo()`    | method → `boolean` | 重做，返回是否成功       |
| `canUndo`   | getter → `boolean` | 是否可撤销               |
| `canRedo`   | getter → `boolean` | 是否可重做               |
| `undoCount` | getter → `number`  | 撤销栈长度               |
| `redoCount` | getter → `number`  | 重做栈长度               |
| `reset()`   | method             | 清空所有历史记录         |
| `dispose()` | method             | 重置并清除引用           |

## 栈与清理

`push()` 保存操作前快照并清空重做栈。调用 `undo()` 或 `redo()` 时，插件通过 `app.restoreFromJSON()` 恢复目标快照，并将调用前的场景移到另一条栈。快照较大时可按场景需要降低 `maxSteps`。使用 `reset()` 可清空两条栈。
