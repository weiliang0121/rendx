# Scene & Node

## Scene

场景根节点（type=1），管理多个 Layer。

### 层管理

| 方法                   | 说明         |
| ---------------------- | ------------ |
| `registerLayer(layer)` | 注册层       |
| `getLayer(name)`       | 按名称获取层 |
| `removeLayer(name)`    | 移除层       |

### 节点操作

`add(child)` 默认添加到 `default` 层。它只接一个参数：第二个 `index` 会被丢掉（落进 default 层尾部），要按位置插入得直接调 `layer.add(child, index)`。

### 交互

| 方法              | 说明                                      |
| ----------------- | ----------------------------------------- |
| `pick(point)`     | 跨层命中检测（从高 layerIndex 向下搜索）  |
| `position(point)` | 逆矩阵坐标映射                            |
| `getQueue()`      | 收集所有层的渲染队列                      |
| `viewMatrix`      | 视口矩阵（场景单位 → 画布像素），只读副本 |

`viewMatrix` 是 App 在 `mount()` / `resize()` 时按 renderer 的 `viewport` 写进 `setMatrix()` 的那一层。
`viewport` 不是默认值时 1 个场景单位对应多个像素（`viewport: [0, 0, w/2, h/2]` 下是 2 个）：
按屏幕像素表达位移的地方（例如 `zoom.panBy`）要先用它除回场景单位，否则位移量会跟着放大。

## Node

叶子节点（type=3），场景图中的可渲染单元。

### 工厂方法

```typescript
const node = Node.create('circle', {fill: 'red', stroke: '#000'});
node.shape.from(100, 200, 50); // cx, cy, r
```

`Node.create(type, attrs?)` — 创建指定类型的节点。

### 属性

| 属性        | 类型         | 说明       |
| ----------- | ------------ | ---------- |
| `shape`     | `Shape`      | 几何形状   |
| `attrs`     | `Attributes` | 视觉属性   |
| `shapeType` | `string`     | 形状注册名 |

### 命中检测

`hit(point)` — 先把场景坐标换算回节点本地坐标，再交给形状判定。`circle` / `rect` / `image` 用解析式，`text` 用包围盒；`path` / `line` 的包围盒结果会被 OffscreenCanvas 的 `isPointInPath` / `isPointInStroke` 覆盖（按 `fill` / `stroke` 判断），环境里没有 `OffscreenCanvas` 时这两类恒不命中。`visible=false` 或 `pointerEvents=false` 的节点不参与命中。

## Group

分组容器（type=2），使用方式：

```typescript
import {Group, Node} from '@weiliang0121/rendx-engine';

const group = new Group();
group.translate(100, 100);

const child = Node.create('rect', {fill: '#0066ff'});
child.shape.from(0, 0, 50, 30);
group.add(child);

app.scene.add(group);
```

## Layer

分层渲染节点（type=4），继承 Group。

| 属性/方法      | 说明                          |
| -------------- | ----------------------------- |
| `layerName`    | 层名称                        |
| `layerIndex`   | 层级序号                      |
| `renderer`     | 独立渲染器                    |
| `culling`      | 是否启用视口裁剪（默认 true） |
| `getQueue()`   | 本层渲染队列                  |
| `draw()`       | 执行渲染                      |
| `resize(size)` | 更新渲染器尺寸                |

## Graphics 基类

所有场景节点的公共基类，继承 `EventTarget`。

### 树操作

`add(child, index?)`, `remove`, `removeChildren`, `unshift`, `find(name)`, `query(className, deep?)`, `traverse(fn)`, `path()`, `root`, `has(name, deep?)`, `source(target)`

### 标识

`setName`, `setClassName`, `addClassName`, `hasClassName`, `equals(target)`

### 可见性

`setVisible(v | null)`, `setDisplay(d)`, `setPointerEvents(pe | null)`

读到的 `visible` / `display` / `pointerEvents` 是沿父链**求**出来的有效值：

| 状态            | 规则                                                                           |
| --------------- | ------------------------------------------------------------------------------ |
| `visible`       | `null`（默认）跟随父级；布尔值是显式覆盖——子级可以在隐藏的父级下单独显示       |
| `pointerEvents` | 同上                                                                           |
| `display`       | 任何一级为 `false`，整棵子树都不参与 tick / update / 绘制 / 命中，子级覆盖不了 |

`setVisible(null)` / `setPointerEvents(null)` 回到「跟随父级」。节点换了父级就跟新父级走。
`ownVisible` / `ownDisplay` / `ownPointerEvents` 读的是自己这一层的值。

### 变换

```typescript
// 设置变换（覆盖当前值）
node.translate(tx, ty);
node.rotate(radian);
node.scale(sx, sy);

// 增量平移（在当前平移量上累加）：zoom 拖拽平移靠它
node.translateXY(dx, dy);

// 矩阵设置
node.setMatrix(mat2d);
node.setWorldMatrix(mat2d);

// 只读 getter
node.translation; // [tx, ty]
node.rotation; // radian
node.scaling; // [sx, sy]
```

### Z 排序

`setZ(z)`, `getZIndex()`
