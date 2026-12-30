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
  /** shape.options() 的参数（curve、area、polygon、sector、symbol、round） */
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

`args` 的顺序跟形状的 `from()` 一致（`text` 是 `['text', 'x', 'y']`，尺寸参数都在这个数组里，不是单独的字段）。事件层不进快照；插件声明的层由插件管理。插件独立的持久化数据通过 `serialize()` 写入 `plugins`，由已安装插件的 `deserialize()` 恢复。

## 恢复语义

`restoreFromJSON()` 校验快照版本后，依次执行以下步骤。

1. 调用已安装插件的 `beforeRestore()`，在旧节点还在场景中时结束手势。
2. 重建普通层的节点，保留插件声明的层。
3. 对有快照数据的插件调用 `deserialize(data)`。
4. 对所有已安装插件调用 `afterRestore()`。此时可以通过稳定的业务标识查找其他插件刚恢复的对象。

两个恢复钩子均可选。没有对应数据的插件也会收到这两个回调。静态方法 `App.fromJSON()` 只创建 App 和普通层。

### 快照保留的内容

- 普通层、组与节点分别保存基准矩阵、平移、旋转、缩放和 `independentTransform`。恢复时只组合一次，避免重复叠加位移。
- 普通层的 `transform: {}` 表示恢复默认变换。旧版 v1 快照缺少 `transform` 时，就地恢复保留已有层的变换，新建层使用默认值。Scene 的视口缩放和平移由当前 App 管理。
- 显式设置的渐变区域会保留。自动区域在首次渲染和几何更新时根据形状重新计算。
- **快照与场景互不共享对象。** `data`、`attrs`、曲线的点集都是深拷贝进出的：拍完快照再改节点，快照不变；同一份 JSON 可以恢复多次。
- **存的是自己这一层的状态。** `visible` / `pointerEvents` 只在显式设置过时才写出（缺省 = 跟随父级），`display: false` 照写。
- **`rectBuffer` 的缓冲区存成普通数组**，恢复时转回 `Float32Array`。
- **自定义形状。** 形状未出现在序列化映射中时跳过，并按形状类型记录一次警告。
- **版本检查。** `version` 不是当前支持的值时，`deserialize()` / `restoreFromJSON()` / `App.fromJSON()` 都会抛。
- **`restoreFromJSON()` 保留层对象。** 名字与层级对得上的层只换内容，`app.getLayer()` 拿到的还是同一个对象。节点是新建的：事件监听器和进行中的动画不在 JSON 里，恢复后需要重新绑定。

要恢复插件的数据，先安装并配置插件，再调用 `restoreFromJSON()`。就地恢复保留当前 App 尺寸，必要时由调用方另行 resize。

## API

| 函数                               | 说明                     |
| ---------------------------------- | ------------------------ |
| `serialize(layers, width, height)` | 序列化层数组 → RendxJSON |
| `deserialize(json, cfg)`           | 反序列化 → Layer[]       |
| `serializeLayer(layer)`            | 序列化单个层             |
