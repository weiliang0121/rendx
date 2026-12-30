# rendx-history-plugin

支持混合使用场景快照和可逆操作的撤销与重做插件。安装和手势接线见[插件指南](/guide/plugins/history)。

## 选项

```typescript
interface HistoryPluginOptions {
  /** 最大历史步数（默认 50），超出后丢弃最早的记录 */
  maxSteps?: number;
}
```

快照和操作各占一步，共享同一上限。

## API

| 方法/属性                             | 返回值                     | 说明                                         |
| ------------------------------------- | -------------------------- | -------------------------------------------- |
| `push()`                              | `void`                     | 在修改前立即保存快照并清空重做栈             |
| `begin()`                             | `HistoryStep \| undefined` | 暂存当前快照，未安装或回放中返回 `undefined` |
| `record(operation: HistoryOperation)` | `boolean`                  | 在修改后登记可逆操作，返回是否入栈           |
| `undo()`                              | `boolean`                  | 撤销，返回是否成功                           |
| `redo()`                              | `boolean`                  | 重做，返回是否成功                           |
| `canUndo`                             | `boolean`                  | 是否有可尝试撤销的记录                       |
| `canRedo`                             | `boolean`                  | 是否有可尝试重做的记录                       |
| `undoCount`                           | `number`                   | 撤销栈长度                                   |
| `redoCount`                           | `number`                   | 重做栈长度                                   |
| `reset()`                             | `void`                     | 清空两条栈和暂存快照                         |
| `dispose()`                           | `void`                     | 重置并清除引用                               |

## HistoryStep

`begin()` 暂存一份快照，两条栈的长度保持不变。返回对象有两个方法。

- `commit(): boolean` 将开始时的快照写入撤销栈，应用 `maxSteps` 限制并清空重做栈。
- `cancel(): boolean` 丢弃暂存快照。两条栈和当前场景保持不变。

只有当前操作的第一次提交或取消返回 `true`。再次调用 `begin()` 会替换暂存，旧操作的两个方法均返回 `false`。`push()`、`record()`、`app.clear()`、恢复快照、重置和卸载也会使暂存失效。

## HistoryOperation

```ts
import type { App } from '@weiliang0121/rendx-engine';

interface HistoryOperation {
  undo(app: App): boolean | void;
  redo(app: App): boolean | void;
}
```

`record()` 将已完成操作加入撤销栈并清空重做栈。它不会执行回调、绘制或调用 `app.toJSON()`。未安装插件、回放中或 `maxSteps` 为 0 时返回 `false`。缺少任一回调时抛出 `TypeError`。

插件保留操作对象的引用。回调应只保存本次改动需要的数据，在执行时从传入的 App 按稳定 ID 查找目标。操作对象和历史栈不写入 App 快照。

- 回调必须同步完成。返回 `true` 或不返回值表示成功，插件将同一操作移到另一条栈并调用 `app.render()`。
- 返回 `false` 表示无法执行，记录留在原栈。`undo()` 或 `redo()` 对应返回 `false`。回调抛错时保留记录并向调用方抛出原错误。
- 插件不会自动回滚回调已写入的内容。请先检查全部目标，必要时自行恢复已改动的数据。难以保证完整回滚的操作可以使用快照。

## 栈与恢复

`undo()` 和 `redo()` 均从对应栈顶取记录。没有记录时返回 `false`，保留暂存。回放期间嵌套调用 `push()`、`begin()`、`record()`、`undo()` 和 `redo()` 均不生效。

- **快照记录**通过 `app.restoreFromJSON()` 恢复场景，将调用前的场景保存到另一条栈。如果手势已用 `begin()` 暂存，写入另一条栈的是手势开始前的快照。
- **操作记录**直接执行相应回调。若有暂存手势，先恢复手势开始前的快照，再执行回调。即使回调失败，已恢复的场景也会同步绘制。

`app.clear()` 和直接调用 `app.restoreFromJSON()` 都会保留已提交的记录。切换到另一份文档时可调用 `reset()` 清空历史，避免旧操作按相同 ID 修改新文档中的节点。
