# rendx-shape

2D 几何形状生成器集合。每个形状函数接收 `Path` 实例和配置选项，将 SVG 路径命令写入 Path。

## 创建路径几何

```typescript
import { Path } from '@weiliang0121/rendx-path';
import { createShape } from '@weiliang0121/rendx-shape';

const path = new Path();
createShape(path, 'circle', { cx: 40, cy: 40, r: 24 });
const d = path.toString();
```

`createShape()` 接受 `circle`、`rect`、`arc`、`sector`、`line`、`segmentLine`、`area`、`segmentArea`、`boxX` 和 `boxY`。其他图形可直接调用下列生成器。

## 基础几何

| 函数                               | 说明     |
| ---------------------------------- | -------- |
| `createCircle(path, options)`      | 圆形     |
| `createRect(path, options)`        | 矩形     |
| `createRectRounded(path, options)` | 圆角矩形 |

## 极坐标图形

`createArc()` 画弧，`createSector()` 画扇形，`createRing()` 画整环。扇形起止角和 `padAngle` 使用弧度，内外半径是基准半径 `r` 的比例。需要圆角时给 `createSector()` 传入 `rc`。

`padAngle` 在扇形两边各扣除一半角度，外沿的间距比内沿宽。绘制数据图表且需要等宽平行缝时，请使用[图表插件](/chart/configuration)中 `arc` 的 `gap` 选项，单位为像素。

## 折线、面积与统计图形

`createLine`, `createSegmentLine`, `createArea`, `createSegmentArea`, `createBoxX`, `createBoxY`

## 符号系统

`createSymbol`, `createCircleSymbol`, `createCrossSymbol`, `createDiamondSymbol`, `createSquareSymbol`, `createStarSymbol`, `createUpTriangleSymbol`, `createDownTriangleSymbol`
