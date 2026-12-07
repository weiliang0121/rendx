# @weiliang0121/rendx-zoom-plugin

缩放与平移：滚轮 / 触控板 pinch / 空格拖拽，带焦点缩放与上下限。

## 安装

```bash
npm install @weiliang0121/rendx-zoom-plugin
```

## 用法

```typescript
import {App} from '@weiliang0121/rendx-engine';
import {zoomPlugin} from '@weiliang0121/rendx-zoom-plugin';

const app = new App({width: 800, height: 600});
app.use(zoomPlugin({minZoom: 0.25, maxZoom: 4}));
```

## 导出

zoomPlugin

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/plugins/zoom.html>
- 包级 API 与架构说明：[`packages/zoom-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/zoom-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/zoom-plugin>

## License

MIT © wei.liang
