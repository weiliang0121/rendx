# @weiliang0121/rendx-shape

形状生成器：圆、矩形、线、弧、扇形、面积、多边形与一组符号。多数几何最终都是路径。

## 安装

```bash
npm install @weiliang0121/rendx-shape
```

## 用法

```typescript
import {Path} from '@weiliang0121/rendx-path';
import {createCircle, createRect} from '@weiliang0121/rendx-shape';

const path = new Path();
createCircle(path, {cx: 100, cy: 100, r: 40});
createRect(path, {x: 0, y: 0, width: 50, height: 30});
```

## 导出

createArc、createArea、createBoxX、createBoxY、createCircle、createCircleSymbol、createClosedEyeSymbol、createCrossSymbol、createDiamondSymbol、createDownTriangleSymbol、createEyeSymbol、createHLineSymbol、createIndicatorBox、createInvertedTriangleSymbol、createLeftTriangleSymbol、createLine、createRect、createRectNormal、createRectRounded、createResetSymbol、createRightTriangleSymbol、createRing、createSector、createSectorNormal、createSectorRounded、createSegmentArea、createSegmentLine、createSelectSymbol、createShape、createSquareSymbol、createStarSymbol、createSymbol、createTriangleSymbol、createUpTriangleSymbol、createVLineSymbol、createWyeSymbol、fillSymbols

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/shape.html>
- 包级 API 与架构说明：[`packages/shape/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/shape/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/shape>

## License

MIT © wei.liang
