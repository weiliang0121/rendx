# rendx-gradient

将渐变描述转换为 Canvas 2D 或 SVG 渐变。配置类型为 `GradientOptions`，由 `@weiliang0121/rendx-core` 导出。

## 结构化配置

| 字段        | 说明                                                                       |
| ----------- | -------------------------------------------------------------------------- |
| `id`        | 用于引用的标识。SVG 渲染器会为每个实例分配独立的 DOM ID                    |
| `type`      | `'linear'` 或 `'radial'`                                                   |
| `direction` | 线性渐变为 `[x0, y0, x1, y1]`，径向为两圆的 `[cx0, cy0, r0, cx1, cy1, r1]` |
| `stops`     | `[offset, color][]`                                                        |
| `region`    | 可选的 `[x, y, width, height]`，用于将归一化方向映射到区域                 |

## 创建渐变

- `createCanvasGradient(ctx, options)` 返回 `CanvasGradient` 或 `undefined`。
- `createSVGGradient(options)` 返回 SVG 渐变元素。

两种后端都接受结构化配置或渐变字符串。下面两种写法都保留中间的灰色色标。

```ts
import { createSVGGradient } from '@weiliang0121/rendx-gradient';

const compact = createSVGGradient("l(g1, [0,0,1,0], [[0,'#000'],[0.5,'#888'],[1,'#fff']])");
const configured = createSVGGradient({
  id: 'g2',
  type: 'linear',
  direction: [0, 0, 1, 0],
  stops: [
    [0, '#000'],
    [0.5, '#888'],
    [1, '#fff'],
  ],
});
```

省略 `region` 时，SVG 使用对象包围盒，Canvas 直接读取当前坐标系中的方向值。跨后端共用一组归一化坐标时，指定相同的 `region`。径向渐变的半径按区域长边换算，默认由中心的零半径扩展到长边的一半。
