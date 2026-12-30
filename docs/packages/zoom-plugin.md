# rendx-zoom-plugin

通过滚轮、触控板和拖拽操作场景视图。挂载 App 后调用 `app.use(zoomPlugin(options))`，交互方式见[缩放指南](/guide/plugins/zoom)。

## ZoomPluginOptions

```typescript
interface ZoomPluginOptions {
  /** 最小缩放比例（默认 0.1） */
  minZoom?: number;
  /** 最大缩放比例（默认 5） */
  maxZoom?: number;
  /** 每次滚轮缩放的步进（默认 0.1） */
  zoomStep?: number;
  /** 是否监听滚轮（含平移，默认 true） */
  enableWheelZoom?: boolean;
  /** Ctrl/Meta + 滚轮缩放模式（默认 true）
   *  true: Ctrl/Meta 滚轮/pinch = 缩放，普通滚轮 = 平移
   *  false: 滚轮直接缩放 */
  ctrlZoom?: boolean;
  /** 是否启用空格 + 拖拽平移（默认 true） */
  enableSpacePan?: boolean;
  /** 是否启用鼠标中键拖拽平移（默认 true） */
  enableMiddleButtonPan?: boolean;
  /** 触控板 pinch 缩放灵敏度（默认 0.01） */
  pinchSensitivity?: number;
  /** 缩放变化时的回调 */
  onZoomChange?: (e: ZoomChangeEvent) => void;
}
```

### ZoomChangeEvent

```typescript
interface ZoomChangeEvent {
  /** 当前缩放比例 */
  zoom: number;
  /** 当前平移 [tx, ty] */
  pan: [number, number];
}
```

## ZoomPlugin

### `zoomPlugin(options?): ZoomPlugin`

工厂函数，创建插件实例。返回值需传给 `app.use()`。

### 实例方法

#### 缩放操作

| 方法                      | 说明                           |
| ------------------------- | ------------------------------ |
| `getZoom()`               | 获取当前缩放比例               |
| `setZoom(zoom, cx?, cy?)` | 按焦点缩放（默认中心）         |
| `zoomBy(delta, cx?, cy?)` | 相对缩放（正值放大、负值缩小） |
| `zoomIn()`                | 放大一步（`zoomStep`）         |
| `zoomOut()`               | 缩小一步                       |

#### 平移操作

| 方法            | 说明                                  |
| --------------- | ------------------------------------- |
| `getPan()`      | 获取当前平移量 `[tx, ty]`（场景空间） |
| `panBy(dx, dy)` | 相对平移，单位是屏幕像素              |

> `viewport` 不是默认值时，1 个场景单位在屏幕上占多个像素（`viewport: [0, 0, w/2, h/2]` 下是两个）。
> `panBy` / `setZoom` 的焦点 / `fitView` 都会先按 `scene.viewMatrix` 把屏幕像素除回场景单位，
> 所以“屏幕上走 10 像素”始终是 10 像素，不会跟着 viewport 放大。

#### 视口操作

| 方法                | 说明                                            |
| ------------------- | ----------------------------------------------- |
| `reset()`           | 重置缩放和平移到初始状态                        |
| `fitView(padding?)` | 适应视口（居中显示，自动缩放，默认 padding=40） |
| `isPanning()`       | 是否正在平移操作中                              |
| `dispose()`         | 拆掉全部监听，并把平移状态与光标归位            |

安装时沿用场景已有的正数等比缩放。卸载和清场都保留视口。`reset()` 直接设置缩放为 1、平移为 `[0, 0]`。

`fitView()` 先调用 `reset()`，再根据默认层中可见节点的世界包围盒计算缩放。它先把适配比例限制在 1 倍以内，再应用 `minZoom` 和 `maxZoom`。内容为空或可用区域宽高不足时保持重置后的视图。有有效内容时，重置和适配会分别发送一次变化通知。

## 事件

插件通过 `app.bus` 发出事件：

```typescript
app.bus.on('zoom:change', (e: ZoomChangeEvent) => {
  console.log(`Zoom: ${e.zoom}, Pan: ${e.pan}`);
});
```

也可以通过 `onZoomChange` 回调配置：

```typescript
const zoom = zoomPlugin({
  onZoomChange: (e) => {
    statusBar.textContent = `${Math.round(e.zoom * 100)}%`;
  },
});
```
