# rendx-history-plugin

基于场景快照的撤销与重做插件。安装和手势接线见[插件指南](/guide/plugins/history)。

## 选项

```typescript
interface HistoryPluginOptions {
  /** 最大历史步数（默认 50），超出后丢弃最早的记录 */
  maxSteps?: number;
}
```

## API

| 方法/属性   | 返回值                     | 说明                                   |
| ----------- | -------------------------- | -------------------------------------- |
| `push()`    | `void`                     | 在修改前立即入栈并清空重做栈           |
| `begin()`   | `HistoryStep \| undefined` | 暂存当前快照，未安装时返回 `undefined` |
| `undo()`    | `boolean`                  | 撤销，返回是否成功                     |
| `redo()`    | `boolean`                  | 重做，返回是否成功                     |
| `canUndo`   | `boolean`                  | 是否可撤销                             |
| `canRedo`   | `boolean`                  | 是否可重做                             |
| `undoCount` | `number`                   | 撤销栈长度                             |
| `redoCount` | `number`                   | 重做栈长度                             |
| `reset()`   | `void`                     | 清空两条栈和暂存快照                   |
| `dispose()` | `void`                     | 重置并清除引用                         |

## HistoryStep

`begin()` 暂存一份快照，两条栈的长度保持不变。返回对象有两个方法。

- `commit(): boolean` 将开始时的快照写入撤销栈，应用 `maxSteps` 限制并清空重做栈。
- `cancel(): boolean` 丢弃暂存快照。两条栈和当前场景保持不变。

只有当前操作的第一次提交或取消返回 `true`。再次调用 `begin()` 会替换暂存，旧操作的两个方法均返回 `false`。`push()`、`app.clear()`、恢复快照、重置和卸载也会使暂存失效。

## 栈与恢复

调用 `undo()` 或 `redo()` 时，插件通过 `app.restoreFromJSON()` 恢复目标快照，并将调用前的场景移到另一条栈。若此时有暂存操作，写入另一条栈的是操作开始前的快照，避免记录拖拽中间位置。没有可恢复的记录时返回 `false`，保留暂存。

`app.clear()` 和直接调用 `app.restoreFromJSON()` 都会保留已提交的记录。切换到另一份文档时可调用 `reset()` 清空历史。
