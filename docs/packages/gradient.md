# rendx-gradient

将渐变描述转换为 Canvas 2D 或 SVG 渐变。配置类型为 `GradientOptions`，由 `@weiliang0121/rendx-core` 导出。

## 结构化配置

| 字段        | 说明                                                                       |
| ----------- | -------------------------------------------------------------------------- |
| `id`        | 渐变标识，SVG 可通过 id 引用                                               |
| `type`      | `'linear'` 或 `'radial'`                                                   |
| `direction` | 线性渐变为 `[x0, y0, x1, y1]`，径向为两圆的 `[cx0, cy0, r0, cx1, cy1, r1]` |
| `stops`     | `[offset, color][]`                                                        |
| `region`    | 可选的 `[x, y, width, height]`，用于将归一化方向映射到区域                 |

## 创建渐变

- `createCanvasGradient(ctx, options)` 返回 `CanvasGradient` 或 `undefined`。
- `createSVGGradient(options)` 返回 SVG 渐变元素。

两个入口都接受配置对象或渐变 DSL 字符串。例如线性渐变可写成 `l(g1, [0,0,1,0], [[0,'#000'],[1,'#fff']])`。需要小数色标时使用结构化配置。
