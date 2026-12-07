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
  children: ChildJSON[];
}

type ChildJSON = NodeJSON | GroupJSON;

/** Node 与 Group 共有的场景图字段，与默认值相同时不写入 */
interface GraphicsJSON {
  name?: string;
  className?: string;
  z?: number;
  visible?: boolean;
  display?: boolean;
  pointerEvents?: boolean;
  translate?: [number, number];
  rotate?: number;
  scale?: [number, number];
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

- **快照与场景互不共享对象。** `data`、`attrs`、曲线的点集都是深拷贝进出的：拍完快照再改节点，快照不变；同一份 JSON 可以恢复多次。
- **存的是自己这一层的状态。** `visible` / `pointerEvents` 只在显式设置过时才写出（缺省 = 跟随父级），`display: false` 照写。
- **`rectBuffer` 的缓冲区存成普通数组**，恢复时转回 `Float32Array`。
- **自定义形状。** 形状未出现在序列化映射中时跳过，并按形状类型记录一次警告。
- **版本检查。** `version` 不是当前支持的值时，`deserialize()` / `restoreFromJSON()` / `App.fromJSON()` 都会抛。
- **`restoreFromJSON()` 保留层对象。** 名字与层级对得上的层只换内容，`app.getLayer()` 拿到的还是同一个对象。节点是新建的：事件监听器和进行中的动画不在 JSON 里，恢复后需要重新绑定。

静态 `App.fromJSON()` 创建新 App 并恢复普通渲染层。要恢复插件的数据，先安装并配置插件，再调用 `restoreFromJSON()`。就地恢复保留当前 App 尺寸，必要时由调用方另行 resize。

## API

| 函数                               | 说明                     |
| ---------------------------------- | ------------------------ |
| `serialize(layers, width, height)` | 序列化层数组 → RendxJSON |
| `deserialize(json, cfg)`           | 反序列化 → Layer[]       |
| `serializeLayer(layer)`            | 序列化单个层             |
