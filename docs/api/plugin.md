# Plugin（插件系统）

## 接口

```typescript
interface Plugin {
  /** 插件名称（用于去重和调试） */
  name: string;
  /** 声明本插件管理的 state keys */
  state?: PluginStateDeclaration[];
  /** 声明需要使用的渲染层 */
  layers?: PluginLayerDeclaration[];
  /** 安装插件，在 app.use() 时调用 */
  install(app: App): void;
  /** 当 App resize 时调用 */
  resize?(width: number, height: number): void;
  /** 序列化插件自身状态 */
  serialize?(): Record<string, unknown>;
  /** 从持久化数据恢复插件状态 */
  deserialize?(data: Record<string, unknown>): void;
  /** app.clear() 清空所有层之后调用：丢弃已离层的常驻节点引用 */
  clear?(): void;
  /** 卸载插件，在 app.dispose() 时自动调用 */
  dispose?(): void;
}
```

### PluginStateDeclaration

```typescript
interface PluginStateDeclaration {
  key: string; // state key（推荐 `pluginName:field` 命名空间）
  description: string; // 描述（文档/调试用）
  initial: unknown; // 初始值
}
```

App 在 `use()` 时校验 key 不冲突，并以初始值写入 state map。插件通过 `app.setState(key, value)` / `app.getState(key)` 读写状态。

### PluginLayerDeclaration

```typescript
interface PluginLayerDeclaration {
  name: string; // 层名称
  zIndex?: number; // 全局层级（负数在 default 之下，正数在之上）
}
```

App 在 `use()` 时自动创建/复用所需图层。

## 使用方式

```typescript
import {App} from '@weiliang0121/rendx-engine';

const myPlugin: Plugin = {
  name: 'my-plugin',
  install(app) {
    console.log('Plugin installed', app.cfg);
  },
  resize(w, h) {
    console.log('Canvas resized', w, h);
  },
  dispose() {
    console.log('Plugin disposed');
  },
};

const app = new App({width: 800, height: 600});
app.use(myPlugin);

// 获取插件
const p = app.getPlugin('my-plugin');
```

## 内置插件

| 插件      | 包                                                     | 说明                                   |
| --------- | ------------------------------------------------------ | -------------------------------------- |
| Graph     | [`rendx-graph-plugin`](/packages/graph-plugin)         | 图元素管理（Node/Edge CRUD、依赖追踪） |
| Selection | [`rendx-selection-plugin`](/packages/selection-plugin) | 选框交互（点选/多选/框选/悬停高亮）    |
| Drag      | [`rendx-drag-plugin`](/packages/drag-plugin)           | 拖拽交互（约束/多选联动/插件软感知）   |
| Connect   | [`rendx-connect-plugin`](/packages/connect-plugin)     | 连线交互（端口吸附/预览线/双模式）     |
| Grid      | [`rendx-grid-plugin`](/packages/grid-plugin)           | 网格背景                               |
| History   | [`rendx-history-plugin`](/packages/history-plugin)     | 撤销/重做                              |
| Minimap   | [`rendx-minimap-plugin`](/packages/minimap-plugin)     | 缩略图导航                             |
| Zoom      | [`rendx-zoom-plugin`](/packages/zoom-plugin)           | 缩放与平移（滚轮缩放/触控板/空格拖拽） |
| Chart     | [`rendx-chart-plugin`](/chart/architecture)            | 图表层（8 种内置 mark、直角/极坐标等） |

各插件的完整 API 文档请查阅对应的[包参考](/packages/graph-plugin)页面；图表插件见[图表层](/chart/architecture)。

## 插件间通信

插件通过 `app.bus`（EventEmitter）事件总线实现松耦合通信：

```typescript
// 发布信号
app.bus.emit('drag:start', {targets, origin});

// 订阅信号
app.bus.on('drag:end', e => {
  console.log('拖拽结束', e.totalDelta);
});
```

## 插件状态

```typescript
// 写入状态
app.setState('drag:dragging', true);

// 读取状态
const selected = app.getState<Graphics[]>('selection:selected');
```

## 注意事项

- 同名插件不会重复注册
- `resize` 会在 `app.resize()` 时自动调用
- `clear` 会在 `app.clear()` 清完所有层之后自动调用：层里的节点已经没了，插件手里那些常驻节点（选框 / 提示框 / 预览线这类池化对象）引用随之失效，应在这里丢掉它们，下次按需重建。不写的后果是继续往一个离层的组里加东西——不报错，也永远画不出来
- 层里的节点还包括插件自己建的分组：`graph` 的 `__graph_nodes__` / `__graph_edges__` 也在 `default` 层，所以它在 `clear` 里会把两个分组重新挂回去。之后 `graph.add()` 能直接用，`graph:removed` 只发一次、不带参数（与 `batch()` 收尾一致）。哪些插件实现了 `clear`、各自清到什么程度，见[插件的作用边界](/guide/plugins/)。
- `dispose` 会在 `app.dispose()` 时自动调用（不经过 `clear`：插件马上就要被释放，没必要先重建一遍）
