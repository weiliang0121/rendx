# InteractionManager

`app.interaction` 为插件提供通道锁与元素特征查询。插件通过锁协调同一操作，通过 trait 查询节点提供的能力。

## 通道锁

通道名是字符串。交互插件使用 `pointer-exclusive` 协调指针手势。锁空闲或由请求方持有时，`acquire()` 返回 `true`。不同插件竞争时，更高优先级可以抢占，同优先级先到先得。未注册请求方的优先级为 0。

| 方法                                                | 行为                                               |
| --------------------------------------------------- | -------------------------------------------------- |
| `register(name, options?)`                          | 保存 `channels?: string[]` 和 `priority?: number`  |
| `unregister(name)`                                  | 释放该插件持有的锁并移除注册信息及 trait 提供者    |
| `getPriority(name)` / `setPriority(name, priority)` | 查询或修改注册优先级，已获取的锁保留获取时的优先级 |
| `acquire(channel, name)`                            | 尝试获取通道，返回布尔值                           |
| `release(channel, name)`                            | 由持有者释放通道                                   |
| `releaseAll(name)`                                  | 释放指定插件的所有通道                             |
| `isLocked(channel)`                                 | 通道是否有持有者                                   |
| `isLockedByOther(channel, name)`                    | 通道是否由其他插件持有                             |
| `getOwner(channel)`                                 | 持有者名称，通道空闲时返回 `null`                  |

`channels` 记录插件声明。调用 `acquire()` 时可使用任意字符串通道。内置插件在 `pointer-exclusive` 上的默认优先级为 Chart 刷选 25、Connect 15、Drag 10、Selection 5、Zoom 平移 0。

### 锁事件

事件由 `app.interaction.events` 发出。

| 事件                    | 负载                       |
| ----------------------- | -------------------------- |
| `interaction:acquired`  | `{channel, owner}`         |
| `interaction:released`  | `{channel, owner}`         |
| `interaction:preempted` | `{channel, preempted, by}` |

抢占时先发出 `interaction:preempted`，再设置新持有者并发送 `interaction:acquired`。监听器可能同步获取或释放锁，`acquire()` 仅在返回时仍持有锁的情况下返回 `true`。

### 指针手势

拖拽、框选、连线、图表刷选和视口平移使用同一套结束规则。自定义插件可从 `@weiliang0121/rendx-engine` 导入以下函数。

- `isSecondaryTouch(event)` 检查浏览器是否把该触点标记为次触点。在按下时用它过滤次触点，可避免等待拖拽阈值时另一根手指启动不同的手势。
- `matchesPointer(pointerId, event)` 检查事件是否来自发起手势的指针。两端都有 ID 且不同才会忽略事件，合成事件可以省略 ID。
- `bindPointerEnd(app.interaction, pluginName, handlers)` 在窗口捕获阶段监听指针结束事件。指针匹配时，`pointerup` 调用 `handlers.end()`，`pointercancel` 调用 `handlers.cancel()`。活动指针丢失捕获、窗口失焦、页面隐藏或插件被抢占时也会调用 `cancel()`。

`handlers.pointerId()` 应返回当前手势的指针 ID。没有 ID 时，结束监听会忽略次触点。结束和取消回调负责清理临时状态、清空指针 ID 并释放锁，以免松手后的 `lostpointercapture` 再次触发取消。空闲时让回调直接返回。插件卸载时调用 `bindPointerEnd()` 返回的函数解除监听。

## 元素特征

`registerTraitProvider(name, provider)` 注册一个 `(target: unknown) => ElementTraits | null`。查询时按注册顺序合并，后注册的提供者覆盖同名字段。`queryTraits(target)` 返回合并结果；`queryTrait<T>(target, name)` 返回单个值，字段缺失时为 `undefined`。

Graph 将命中节点映射到元素分组并提供角色默认值。元素定义使用 `traits` 覆盖默认值。

| Trait             | 节点默认 | 边默认 | 用途                                |
| ----------------- | -------- | ------ | ----------------------------------- |
| `draggable`       | true     | false  | 拖拽资格                            |
| `selectable`      | true     | true   | 选择资格                            |
| `connectable`     | true     | false  | 连线资格，可用函数返回端口 Graphics |
| `deletable`       | true     | true   | 应用可读取的删除资格                |
| `positionDerived` | false    | true   | 位置由依赖元素推导                  |

插件安装、状态声明和清理见[插件 API](./plugin)，端口示例见[编辑器教程](/guide/interactive-editor#定义卡片和端口)。
