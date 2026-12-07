# @weiliang0121/rendx-engine

场景图引擎：Scene / Layer / Group / Node、脏标记、世界矩阵、事件流、动画、插件协议。

## 安装

```bash
npm install @weiliang0121/rendx-engine
```

## 用法

```typescript
import {App, Node} from '@weiliang0121/rendx-engine';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const rect = Node.create('rect', {fill: '#0066ff'});
rect.shape.from(100, 100, 200, 150);
app.scene.add(rect);

app.render(); // 静态一帧
app.advance(16); // 推进时钟，返回这一帧有没有变
```

## 导出

App、ArcShape、ArcTransform、AreaShape、AttributeTransform、Attributes、BaseTransform、CircleShape、ClipBoxTransform、CurveShape、EventDispatcher、EventObserver、EventTarget、Graphics、GraphicsTransform、Group、ImageShape、InteractionManager、Layer、LineShape、Node、PathShape、PolygonShape、RENDX_JSON_VERSION、RectShape、Renderer、RoundShape、Scene、Scheduler、SectorShape、SectorTransform、Shape、SimulatedEvent、SymbolShape、TextShape、assertJSONVersion、createShape、deserialize、deserializeLayerInto、imageLoader、isHit、serialize、serializeLayer、setCanvasRenderingContext2StrokeAttrs

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/api/engine.html>
- 包级 API 与架构说明：[`packages/engine/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/engine/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/engine>

## License

MIT © wei.liang
