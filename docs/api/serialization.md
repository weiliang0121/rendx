# Serialization（序列化）

## 概述

Rendx 支持将场景图序列化为 JSON，用于保存、回放、协作编辑。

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
  /** shape.options() 的参数（curve/area/polygon/sector/symbol/round 才有） */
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

`args` 的顺序跟形状的 `from()` 一致（`text` 是 `['text', 'x', 'y']`，尺寸参数都在这个数组里，不是单独的字段）。`rectBuffer` 节点和事件层不进快照；插件声明过的层也不进，它们的内容由插件自己的 `serialize()` 重建。

## API

| 函数                               | 说明                     |
| ---------------------------------- | ------------------------ |
| `serialize(layers, width, height)` | 序列化层数组 → RendxJSON |
| `deserialize(json, cfg)`           | 反序列化 → Layer[]       |
| `serializeLayer(layer)`            | 序列化单个层             |
