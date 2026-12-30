# Zoom：缩放与平移

`@weiliang0121/rendx-zoom-plugin` · [包参考](/packages/zoom-plugin)

提供滚轮缩放、触控板 pinch、空格+拖拽平移、鼠标中键平移和编程式缩放控制。

## 视图坐标

通过操作 Scene 的 `scale()` 和 `translate()` 控制视口变换。使用默认视口时，按下式保持光标下的场景点不动。

```
world        = (screen − translate) / oldZoom
newTranslate = screen − world × newZoom
```

自定义 `viewport` 时，插件先用视口矩阵把焦点和位移换算到场景单位。

## 交互模式

| 操作             | `ctrlZoom: true`（默认）       | `ctrlZoom: false`      |
| ---------------- | ------------------------------ | ---------------------- |
| 滚轮             | 平移（`-deltaX` / `-deltaY`）  | 步进缩放（`zoomStep`） |
| Ctrl/Meta + 滚轮 | 连续缩放（`pinchSensitivity`） | 连续缩放               |
| 触控板 pinch     | 连续缩放                       | 连续缩放               |
| 空格 + 拖拽      | 平移，光标 `grab/grabbing`     | 同左                   |
| 鼠标中键拖拽     | 平移                           | 同左                   |

按住空格或使用鼠标中键时，Zoom 在容器捕获阶段开始平移。它以优先级 0 获取 `pointer-exclusive`，已有其他手势时会让出操作。平移期间从节点上拖动只移动视口。松开指针、取消、失焦或清场都会结束平移，保留已移动的距离。

当浏览器把触控板捏合转换为带 `ctrlKey` 的滚轮事件时，插件按 Ctrl + 滚轮处理。触屏双指缩放由浏览器和宿主的 `touchAction` 控制。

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
zoom.fitView(20); // 适应默认层可见内容，留 20px 边距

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

- `setZoom()` 忽略非有限值，把目标值限制在 `minZoom` 和 `maxZoom` 之间。与当前值相差小于 0.001 时跳过绘制和通知。滚轮和步进缩放共用这一逻辑。
- `reset()` 直接恢复到 1 倍和零平移。`fitView()` 先重置，再计算默认层可见节点的范围。具体限制见[包参考](/packages/zoom-plugin#视口操作)。
- 空格与中键平移在容器上拦截按下事件，在窗口上跟踪移动和松手。按住空格开始的平移也会在松开空格时结束。
- 空格监听绑定在窗口上，忽略重复按键和焦点位于 `INPUT`、`TEXTAREA`、`SELECT` 的情况。通过 `app.unuse(zoom)` 卸载插件会移除监听并结束平移。
