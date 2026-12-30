# 场景图

## Scene

`Scene` 持有渲染层，提供跨层队列和命中查询。

### 层管理

| 方法                   | 说明                                 |
| ---------------------- | ------------------------------------ |
| `registerLayer(layer)` | 注册层                               |
| `getLayer(name)`       | 按名称获取层                         |
| `removeLayer(name)`    | 移除普通层并释放渲染器，事件层受保护 |

### 节点操作

`scene.add(child)` 追加到 `default` 层。使用 `layer.add(child, index)` 在指定位置插入。

### 交互

| 方法              | 说明                                                                     |
| ----------------- | ------------------------------------------------------------------------ |
| `pick(point)`     | 使用画布像素坐标，从上层向下查找首个命中的节点，未命中时返回 `undefined` |
| `position(point)` | 画布像素转场景坐标，矩阵不可逆时返回 `null`                              |
| `getQueue()`      | 合并非事件层的节点，按有效 z 排序，包含隐藏和视口外节点                  |
| `viewMatrix`      | 视口矩阵（场景单位 → 画布像素），只读副本                                |

单独使用 `new Scene()` 时，添加节点后先调用 `scene.update()` 更新几何和世界矩阵，再调用 `scene.pick(point)`。拾取按需收集队列，无需提前调用 `getQueue()`。如果应用自己保存了旧队列，清场后也应释放该引用。

App 在 `mount()` 和 `resize()` 时根据 `viewport` 更新视口矩阵，保留场景已有的平移、旋转和缩放。画布宽高为 w、h，视口为 `[0, 0, w/2, h/2]` 时，每个场景单位占两个画布像素。

手动处理拖放时，先把相对画布的像素坐标换算到目标坐标系。场景缩放为零时无法反解坐标，引擎会跳过本次指针事件。直接调用 `position()` 也应处理空结果。

```typescript
const point = app.scene.position([offsetX, offsetY]);
if (point) {
  const [x, y] = point;
  node.translate(x, y);
}
```

## Node

`Node` 是叶子绘制单元，持有形状和视觉属性。

### 工厂方法

```typescript
const node = Node.create('circle', { fill: 'red', stroke: '#000' });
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

`hit(point)` 接受画布像素坐标。节点先检查世界包围盒，再把点换算到本地坐标，依次检查裁剪路径和形状。节点矩阵不可逆、节点不可见或禁用指针事件时跳过该节点。

`circle`、`rect`、`image` 使用几何判断，`rectBuffer` 逐个检查矩形。`text` 检查已测量的包围盒，多行模式下[逐行检查](./shapes#文本换行与拾取)。线段和普通路径类形状按填充和描边调用 `isPointInPath` 和 `isPointInStroke`。裁剪检查所需的浏览器能力见[场景图、坐标与帧](/guide/concepts)。

## Group

`Group` 让子节点共享父级变换与可继承状态。下面的矩形在组内从原点开始绘制。组向右、向下各移动 100 像素，矩形随之移动。

```typescript
import { App, Group, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 240, height: 180 });
app.mount(document.body);

const group = new Group();
group.translate(100, 100);

const child = Node.create('rect', { fill: '#0066ff' });
child.shape.from(0, 0, 50, 30);
group.add(child);

app.scene.add(group);
app.render();
```

## Layer

`Layer` 继承 `Group`，独立维护绘制队列和渲染器。开启[按需创建渲染器](./engine#按需创建渲染器)后，图层可以先于画布存在。

| 属性/方法      | 说明                                     |
| -------------- | ---------------------------------------- |
| `layerName`    | 层名称                                   |
| `layerIndex`   | 层级序号                                 |
| `hasRenderer`  | 是否已创建渲染器，只读，查询不会触发创建 |
| `renderer`     | 独立渲染器，按需模式下首次读取会创建     |
| `culling`      | 是否启用视口裁剪（默认 true）            |
| `spatialIndex` | 启用拾取网格索引，默认关闭               |
| `dirtyRect`    | 启用 Canvas 局部重绘，默认关闭           |
| `pick(point)`  | 用画布像素坐标在本层查找最上方的命中节点 |
| `getQueue()`   | 本层渲染队列                             |
| `draw()`       | 执行渲染                                 |
| `resize(size)` | 更新渲染器尺寸                           |

### 大图层的拾取与重绘

两个开关独立设置。下面的例子把频繁查询的静态对象放在背景层，把少量移动的对象放在前景层。

```ts
import { App } from '@weiliang0121/rendx-engine';

const app = new App({ width: 1200, height: 800, renderer: 'canvas' });
app.mount(document.getElementById('scene')!);
const background = app.getLayer('default')!;
const foreground = app.acquireLayer('objects', 1);
background.spatialIndex = true;
foreground.dirtyRect = true;
```

**频繁拾取**　`scene.pick(point)` 仍从上层向下查询。开启索引的层在首次查询时按世界包围盒构建网格，后续查询只检查所在格子和无法有效分格的节点。候选仍按绘制顺序逆序执行 `node.hit()`，保留裁剪、可见性和指针事件规则。更新几何、变换、样式或队列后，下一次查询会重建索引。每次绘制后只查一次、节点大量重叠或缺少包围盒时，保留默认扫描通常更合适。

**少量移动**　开启 `dirtyRect` 后，内置 Canvas 后端为每个变化节点合并更新前后的描边范围。最多四个节点变化时，相距较远的范围可以分别重绘。清除范围可能相交时会先合并。超过四个节点发生变化时使用一个合并区域，限制扫描队列的次数。

每个区域按设备像素向外对齐，清除后按原顺序重放相交的图形，恢复背景和半透明叠色。为保持抗锯齿效果，区域可能扩大到相邻图形的完整边界。节点更新和候选筛选仍会遍历图层。打开 [Canvas 局部重绘示例](/playground#引擎特性)，点击「改两端」比较清除范围。

以下情况会整层绘制。

- 首帧、调整尺寸、增删节点、换序、改变显隐或显式调用 `layer.setDirty(true)`。
- 图层含文字、图片、渐变、裁剪路径、特殊合成操作，或无法可靠限定重绘范围。
- 多节点图层的全部节点一起变化、区域连续扩张，或各区域在画布内的面积之和达到画布面积的一半。
- 使用 SVG 或自定义后端。

两项开关会写入[场景快照](./serialization)，索引和上一帧的范围由运行时重建。耗时对照与复测命令见[性能基准](/benchmarks#大场景与密集图表)。

## Graphics 基类

所有场景节点的公共基类，继承 `EventTarget`。

### 树操作

`add(child, index?)`, `remove(child)`, `removeChildren()`, `unshift(child)`, `find(name, deep?)`, `query(className, deep?)`, `traverse(fn)`, `path()`, `root()`, `has(name, deep?)`, `source(target)`

### 标识

`setName`, `setClassName`, `addClassName`, `hasClassName`, `equals(target)`

### 可见性

`setVisible(v | null)`, `setDisplay(d)`, `setPointerEvents(pe | null)`

读取 `visible`、`display` 和 `pointerEvents` 时，返回沿父链计算的有效值。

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
node.baseMatrix; // 显式设置的基准矩阵副本，未设置时为 null
```

`setMatrix(matrix)` 替换基准矩阵，`setMatrix(null)` 清除基准矩阵。两种操作均保留平移、旋转与缩放。本地矩阵依次组合基准矩阵、平移、旋转与缩放。坐标转换读取最近一次更新的世界矩阵，修改变换后可调用 `app.render()` 刷新。

| 方向                   | 调用                           |
| ---------------------- | ------------------------------ |
| 节点本地坐标转画布像素 | `node.localToWorld([x, y])`    |
| 画布像素转节点本地坐标 | `node.worldToLocal([px, py])`  |
| 画布像素转某一图层坐标 | `layer.worldToLocal([px, py])` |

后两种逆向转换在矩阵不可逆时返回 `null`。这里的世界矩阵包含视口投影。事件里的 `worldX` 和 `worldY` 表示场景坐标，等价于用 `scene.position()` 换算事件的 `offsetX` 和 `offsetY`。

### Z 排序

跨层绘制按 `layerIndex` 从小到大进行，同索引按注册顺序绘制。同层使用 `setZ(z)` 设置节点的局部层级。更新后，`getZIndex()` 返回节点与祖先的 z 值之和。有效 z 相同的节点按树的遍历顺序绘制，拾取顺序与绘制顺序相反。
