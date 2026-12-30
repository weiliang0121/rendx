# Zoom：缩放与平移

**包名**：`rendx-zoom-plugin` · [包参考](/packages/zoom-plugin)

提供滚轮缩放、触控板 pinch、空格+拖拽平移、鼠标中键平移和编程式缩放控制。

## 视图坐标

通过操作 Scene 的 `scale()` 和 `translate()` 控制视口变换。缩放围绕鼠标位置（焦点缩放），数学公式：

```
world        = (screen − translate) / oldZoom
newTranslate = screen − world × newZoom
```

合成后屏幕坐标 = `translate + world × zoom`，焦点缩放的实质是「让光标下的世界点在新矩阵里仍落在同一个屏幕位置」。

## 交互模式

| 操作             | `ctrlZoom: true`（默认）       | `ctrlZoom: false`      |
| ---------------- | ------------------------------ | ---------------------- |
| 滚轮             | 平移（`-deltaX` / `-deltaY`）  | 步进缩放（`zoomStep`） |
| Ctrl/Meta + 滚轮 | 连续缩放（`pinchSensitivity`） | 连续缩放               |
| 触控板 pinch     | 连续缩放                       | 连续缩放               |
| 空格 + 拖拽      | 平移，光标 `grab/grabbing`     | 同左                   |
| 鼠标中键拖拽     | 平移                           | 同左                   |

按住空格或使用鼠标中键时，Zoom 在容器捕获阶段开始平移。它以优先级 0 获取 `pointer-exclusive`，已有其他手势时会让出操作。平移期间从节点上拖动只移动视口。松开指针、取消、失焦或清场都会结束平移，保留已移动的距离。

触控板 pinch 由浏览器自动带上 `ctrlKey`，因此与 Ctrl + 滚轮走同一条分支。

## 使用

```typescript
import { zoomPlugin } from '@weiliang0121/rendx-zoom-plugin';

const zoom = zoomPlugin({
  minZoom: 0.1,
  maxZoom: 5,
  zoomStep: 0.1,
  ctrlZoom: false,
  enableSpacePan: true,
  enableMiddleButtonPan: true,
});
app.use(zoom);

// 编程式控制
zoom.setZoom(1.5); // 设置缩放比例
zoom.setZoom(2, 400, 300); // 以 (400,300) 为焦点缩放到 2x
zoom.zoomIn(); // 放大一步
zoom.zoomOut(); // 缩小一步
zoom.panBy(100, 0); // 向右平移 100px
zoom.reset(); // 重置为初始状态
zoom.fitView(20); // 适应所有节点 + 20px 边距

// 查询
zoom.getZoom(); // 当前缩放比例
zoom.getPan(); // 当前平移 [tx, ty]
zoom.isPanning(); // 是否正在平移
```

## 事件

| 事件名        | 负载            | 触发时机            |
| ------------- | --------------- | ------------------- |
| `zoom:change` | `{ zoom, pan }` | 每次缩放/平移变化时 |

## 输入边界

- **上下限对所有入口生效**：`setZoom` / `zoomBy` / `zoomIn` / `zoomOut` / 滚轮 / pinch / `fitView` 都会被 `minZoom`、`maxZoom` 夹住。`fitView` 另有一条自己的上限：内容比视口小时最多回到 1 倍，不放大。
- **变化小于 0.001 视为没变**：不重绘、不发事件。到达边界后继续滚动不会改变缩放。
- **空格与中键平移独占指针**：`pointerdown` 会 `stopPropagation()` 并 `preventDefault()`，同一次按下不再传给拖拽 / 框选插件；`pointermove` / `pointerup` 挂在 `window` 上，鼠标拖出容器也能继续，松手或松开空格都会收尾。
- **空格只在画布场景里生效**：焦点在 `INPUT` / `TEXTAREA` / `SELECT` 时让给输入框；长按产生的 `repeat` 事件忽略。
- **`dispose()` 会收尾**：拆掉全部监听，并把平移状态与光标归位——否则 `isPanning()` 会永远停在 `true`。
- **非有限值被忽略**：`setZoom(NaN)` / `setZoom(Infinity)` 直接返回，不会把 `NaN` 写进场景矩阵。
