# 插件接口

## 接口

```typescript
interface Plugin {
  /** 插件名称（用于去重和调试） */
  name: string;
  /** 声明本插件管理的 state keys */
  state?: PluginStateDeclaration[];
  /** 声明需要使用的渲染层 */
  layers?: PluginLayerDeclaration[];
  /** 去重和资源分配前，只读检查安装条件 */
  validateInstall?(app: App): void;
  /** 安装插件，在 app.use() 时调用 */
  install(app: App): void;
  /** 当 App resize 时调用 */
  resize?(width: number, height: number): void;
  /** 序列化插件自身状态 */
  serialize?(): Record<string, unknown>;
  /** 替换节点前取消手势并释放指向旧场景的引用 */
  beforeRestore?(): void;
  /** 从持久化数据恢复插件状态 */
  deserialize?(data: Record<string, unknown>): void;
  /** 所有插件完成反序列化后重绑跨插件引用 */
  afterRestore?(): void;
  /** app.clear() 清空所有层之后调用：丢弃已离层的常驻节点引用 */
  clear?(): void;
  /** 卸载插件，在 app.unuse(plugin) 或 app.dispose() 时自动调用 */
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
import { App } from '@weiliang0121/rendx-engine';
import type { Plugin } from '@weiliang0121/rendx-engine';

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

const app = new App({ width: 800, height: 600 });
app.use(myPlugin);

// 获取插件
const p = app.getPlugin('my-plugin');

// 只卸载这个实例
app.unuse(myPlugin);
```

## 可用插件

| 插件      | 包                                                     | 说明                                           |
| --------- | ------------------------------------------------------ | ---------------------------------------------- |
| Graph     | [`rendx-graph-plugin`](/packages/graph-plugin)         | 图元素管理（Node/Edge CRUD、依赖追踪）         |
| Selection | [`rendx-selection-plugin`](/packages/selection-plugin) | 选框交互（点选/多选/框选/悬停高亮）            |
| Drag      | [`rendx-drag-plugin`](/packages/drag-plugin)           | 拖拽交互（约束/多选联动/插件软感知）           |
| Connect   | [`rendx-connect-plugin`](/packages/connect-plugin)     | 连线交互（端口吸附/预览线/双模式）             |
| Grid      | [`rendx-grid-plugin`](/packages/grid-plugin)           | 网格背景                                       |
| History   | [`rendx-history-plugin`](/packages/history-plugin)     | 撤销/重做                                      |
| Minimap   | [`rendx-minimap-plugin`](/packages/minimap-plugin)     | 缩略图导航                                     |
| Zoom      | [`rendx-zoom-plugin`](/packages/zoom-plugin)           | 缩放与平移（滚轮缩放/触控板/空格拖拽）         |
| Chart     | [`rendx-chart-plugin`](/chart/architecture)            | 图表层（标度、坐标系、mark、guide 与数据交互） |

各插件的完整 API 文档请查阅对应的[包参考](/packages/graph-plugin)页面；图表插件见[图表层](/chart/architecture)。

## 插件间通信

插件通过 `app.bus`（EventEmitter）事件总线实现松耦合通信：

```typescript
// 发布应用自定义事件
app.bus.emit('editor:ready');

// 订阅信号
app.bus.on('drag:end', (e) => {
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

## 生命周期与错误

- `use()` 先调用 `validateInstall(app)`。此时插件可检查名称、图层等前置条件，应避免分配资源。检查抛错时直接结束，不调用 `dispose()`。随后 App 按插件名去重，校验全部状态键，注册状态并获取声明的层，最后调用 `install()`。
- `install()` 抛错时，App 尝试调用插件的 `dispose()`，撤销注册、声明的状态、待发送的状态通知、安装期间新增的帧回调和插件自己的交互注册，回收本次声明新建且未共享的层。修正条件后可以重新安装。插件需要自行清理外部监听器、DOM 和写入共享层的节点，`dispose()` 应能处理部分初始化的情况。
- `resize()` 更新各层尺寸后通知插件。`clear()` 清完层后通知插件，插件可重建分组或丢弃临时节点引用。
- `app.unuse(plugin)` 按实例卸载。执行 `plugin.dispose()` 时声明层和状态仍可用，插件应清理自己挂入共享层的节点、总线订阅和外部监听。随后 App 撤销安装期间登记的帧钩子、交互注册、状态和待发送的状态通知。若清理抛错，App 完成其余清理后抛出首个错误。
- 多个插件声明同一层时，最后一个实例卸载后才会移除安装期间创建的层。用户预建层和替换的同名层保留，最后一个声明它的插件卸载后该层重新进入快照。
- `dispose()` 清层后释放插件，随后清理总线、帧回调、状态和交互管理器。由插件自行撤销外部监听。
- `getState()` 读取未声明键时返回 `undefined`。`setState()` 写入已声明键后立即可读，`state:<key>` 在微任务中按键批量通知。写入未声明键抛错。
- App 根据 `Plugin.layers` 确定快照中需跳过的图层。自定义保存与恢复顺序见[场景序列化](./serialization#恢复语义)。

协作模式见[插件总览](/guide/plugins/)，指针锁见 [InteractionManager](./interaction)。
