# 场景序列化

场景快照保存层、节点、几何和插件的数据，可用于存储与撤销。

## 使用方式

```typescript
// 序列化
const json = app.toJSON();
localStorage.setItem('scene', JSON.stringify(json));

// 反序列化（创建新实例）
const saved = JSON.parse(localStorage.getItem('scene')!);
const newApp = App.fromJSON(saved);
newApp.mount(container);
newApp.render();

// 就地恢复（保留挂载和插件）
app.restoreFromJSON(saved);
app.render();
```

## RendxJSON 类型

```typescript
interface RendxJSON {
  version: 1;
  width: number;
  height: number;
  layers: LayerJSON[];
  /** 插件序列化数据（key = plugin.name），没有插件提供 serialize 时不写 */
  plugins?: Record<string, Record<string, unknown>>;
}

interface LayerJSON {
  name: string;
  index: number;
  /** 只有 culling 为 false 时才会写入 */
  culling?: boolean;
  /** 启用时写入，旧快照缺省为关闭 */
  spatialIndex?: boolean;
  dirtyRect?: boolean;
  transform?: TransformJSON;
  children: ChildJSON[];
}

type ChildJSON = NodeJSON | GroupJSON;

interface TransformJSON {
  independentTransform?: boolean;
  baseMatrix?: [number, number, number, number, number, number];
  translate?: [number, number];
  rotate?: number;
  scale?: [number, number];
}

/** Node 与 Group 共有的场景图字段，与默认值相同时不写入 */
interface GraphicsJSON extends TransformJSON {
  name?: string;
  className?: string;
  z?: number;
  visible?: boolean;
  display?: boolean;
  pointerEvents?: boolean;
  data?: AO;
}

interface NodeJSON extends GraphicsJSON {
  type: 'node';
  shapeType: string;
  /** shape.from() 的参数，按该形状的序列化映射顺序展开 */
  args: unknown[];
  /** shape.options() 的参数（text、curve、area、polygon、sector、symbol、round） */
  options?: unknown[];
  attrs?: AO;
  gradient?: GradientOptions;
  clipPath?: ClipPath;
}

interface GroupJSON extends GraphicsJSON {
  type: 'group';
  children: ChildJSON[];
}
```

`args` 按形状的 `from()` 参数顺序保存实际值。例如，文本节点可以有 `args: ['本月销售额', 140, 32]` 和 `options: [{ maxWidth: 110, lineHeight: 26 }]`。单行模式省略 `options`，多行模式恢复后重新测量。快照不保存逐行布局和测量函数。

`app.toJSON()` 跳过事件层和插件声明的层。插件通过 `serialize()` 写入 `plugins`，恢复时由已安装插件的 `deserialize()` 读取。

## 恢复语义

`restoreFromJSON()` 校验快照版本后，依次执行以下步骤。

1. 调用已安装插件的 `beforeRestore()`，在旧节点还在场景中时结束手势。
2. 重建普通层的节点，保留插件声明的层。
3. 对有快照数据的插件调用 `deserialize(data)`。
4. 对所有已安装插件调用 `afterRestore()`。此时可以通过稳定的业务标识查找其他插件刚恢复的对象。

两个恢复钩子均可选。没有对应数据的插件也会收到这两个回调。`App.fromJSON(json, cfg?)` 使用快照中的宽高创建应用并还原普通层，后端和按需分配策略由 `cfg` 指定。该方法不安装插件，也不回放插件数据。

### 快照保留的内容

- 普通层、组与节点分别保存基准矩阵、平移、旋转、缩放和 `independentTransform`。恢复时只组合一次，避免重复叠加位移。
- 普通层的 `transform: {}` 表示恢复默认变换。旧版 v1 快照缺少 `transform` 时，就地恢复保留已有层的变换，新建层使用默认值。Scene 的视口缩放和平移由当前 App 管理。
- 显式设置的渐变区域会保留。自动区域在首次渲染和几何更新时根据形状重新计算。
- 保存和恢复都会递归复制节点的 `data`、`attrs` 和几何参数中的普通对象与数组。请使用可写入 JSON 的数据。插件应自行复制其持久化数据中的可变对象。
- 组和节点只保存自身显式设置的 `visible` 和 `pointerEvents`，省略时仍跟随父级。`display: false` 会保留。
- `rectBuffer` 的缓冲区保存为普通数组，恢复时转回 `Float32Array`。
- 未登记序列化映射的形状会被跳过，每种类型只警告一次。
- `deserialize()`、`restoreFromJSON()` 和 `App.fromJSON()` 遇到不支持的版本会抛错。
- `restoreFromJSON()` 保留名称与层级均匹配的层对象，重建其子节点。JSON 不保存事件监听器和进行中的动画，恢复后需要重新绑定。

要恢复插件的数据，先安装并配置插件，再调用 `restoreFromJSON()`。就地恢复保留当前 App 尺寸，必要时由调用方另行 resize。

## API

| 函数                                | 说明                                                     |
| ----------------------------------- | -------------------------------------------------------- |
| `serialize(layers, width, height)`  | 将传入的非事件层写入 `RendxJSON`，调用方自行过滤插件层   |
| `deserialize(json, cfg)`            | 按传入配置创建 `Layer[]`，不创建 App                     |
| `serializeLayer(layer)`             | 序列化单个层                                             |
| `deserializeLayerInto(layer, json)` | 清空已有层的子节点并恢复内容、开关和变换                 |
| `assertJSONVersion(json)`           | 校验 `version` 是否等于 `RENDX_JSON_VERSION`（当前为 1） |
