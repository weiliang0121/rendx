# rendx-zoom-plugin

## 概述

画布缩放平移插件，提供滚轮缩放、触控板 pinch、空格+拖拽平移、鼠标中键平移和编程式缩放控制。

## 依赖层级

插件层（依赖 rendx-engine）

## API

zoomPlugin(options?): ZoomPlugin

### ZoomPluginOptions

| 属性                  | 类型     | 默认值 | 说明                                                        |
| --------------------- | -------- | ------ | ----------------------------------------------------------- |
| minZoom               | number   | 0.1    | 最小缩放比例                                                |
| maxZoom               | number   | 5      | 最大缩放比例                                                |
| zoomStep              | number   | 0.1    | 滚轮缩放步进                                                |
| enableWheelZoom       | boolean  | true   | 是否启用滚轮缩放                                            |
| ctrlZoom              | boolean  | true   | true：普通滚轮平移、Ctrl/Meta+滚轮缩放；false：滚轮直接缩放 |
| enableSpacePan        | boolean  | true   | 是否启用空格+拖拽平移                                       |
| enableMiddleButtonPan | boolean  | true   | 是否启用鼠标中键拖拽平移                                    |
| pinchSensitivity      | number   | 0.01   | 触控板 pinch 灵敏度                                         |
| onZoomChange          | function | -      | 缩放/平移变化回调                                           |

### ZoomPlugin 方法

| 方法                    | 说明                                       |
| ----------------------- | ------------------------------------------ |
| getZoom()               | 获取当前缩放比例                           |
| getPan()                | 获取当前平移量 [tx, ty]                    |
| setZoom(zoom, cx?, cy?) | 以指定中心点设置缩放                       |
| zoomBy(delta, cx?, cy?) | 相对缩放                                   |
| zoomIn()                | 放大一步                                   |
| zoomOut()               | 缩小一步                                   |
| panBy(dx, dy)           | 平移画布                                   |
| reset()                 | 重置缩放和平移                             |
| fitView(padding?)       | 适应视口（受 min/maxZoom 约束，最多 1 倍） |
| isPanning()             | 是否正在平移                               |
| dispose()               | 拆监听并归位平移状态与光标                 |

## 事件

zoom:change — { zoom: number, pan: [number, number] }

## 实现细节

- 通过 Scene 的 scale/translate 控制视口变换
- 缩放围绕鼠标/指定点进行（焦点缩放）：`newT = focal − (focal − oldT) × newZoom / oldZoom`
- 空格+拖拽 / 鼠标中键拖拽平移；`pointerdown` 会 `stopPropagation()`，独占指针流
- 滚轮：`ctrlZoom=true`（默认）普通滚轮平移、Ctrl/Meta+滚轮连续缩放；`ctrlZoom=false` 普通滚轮步进缩放
- 触控板 pinch 自动识别（浏览器 ctrlKey 标记）
- 所有入口（含 fitView）都受 minZoom/maxZoom 约束；`setZoom(NaN)` 直接忽略
- App 必须先 mount() 再 use()

## 测试

`tests/zoom-plugin.test.ts`：37 条，按「装载 / 编程式缩放 / 滚轮（两种 ctrlZoom）/ 空格平移 / 中键平移 / fitView」分组。
跨包测试读的是源码（vitest 把 `rendx-*` 解析到各包的 `src/main.ts`），测试本包时直接 import `../src/main`。
