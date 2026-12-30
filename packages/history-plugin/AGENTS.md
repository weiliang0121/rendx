# rendx-history-plugin 维护指南

通过 App 场景快照实现撤销和重做。

## 源码地图

| 入口                             | 职责                                |
| -------------------------------- | ----------------------------------- |
| [`history.ts`](./src/history.ts) | 快照栈、undo/redo、状态查询和重置。 |

## 修改约束

- push() 保存调用时的场景并清空重做栈；宿主管理操作边界。
- begin() 暂存一份操作前快照，只有当前步骤能提交或取消。取消不改变历史栈，手势中撤销或重做时用暂存快照替代中间位置。
- 撤销和重做必须经过 App.restoreFromJSON()，以保留插件的恢复逻辑和适用的层对象。

## 验证

从仓库根目录运行 `pnpm test packages/history-plugin/tests`。

| 测试                                                                                   | 覆盖内容                              |
| -------------------------------------------------------------------------------------- | ------------------------------------- |
| [`history-plugin.test.ts`](./tests/history-plugin.test.ts)                             | 撤销、重做、栈管理与重置。            |
| [`packages/engine/tests/history.test.ts`](../../packages/engine/tests/history.test.ts) | 图元素等插件在 App 快照中的组合行为。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/history-plugin.md) · [版本记录](./CHANGELOG.md)
