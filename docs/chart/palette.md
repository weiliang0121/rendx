# 色卡与配色

图表插件提供定性色和灰阶色卡。查询色卡使用 `getPalette(id)`；灰阶可通过 `sampleRamp(id, count)` 等距选择原表中的值。可在 [Playground 色卡页](https://weiliang0121.github.io/rendx/playground/palette/)查看颜色。

## 定性色

![d3 定性色卡](/palette/d3-categorical.png)

使用定性色区分类别。色卡来自 d3 和 ColorBrewer，包括 Category 10、Observable 10、Tableau 10、Set 1/2/3、Paired、Accent、Dark 2、Pastel 1/2。来源见 [d3-scale-chromatic](https://d3js.org/d3-scale-chromatic/categorical)。

## 黑白灰阶：来自设计系统

![黑白灰阶色卡](/palette/mono-scales.png)

需在同一色相下建立视觉层级时，使用现成灰阶。每组色值均列出来源。

| id                     | 名称               | 档数 | 来源                                                             |
| ---------------------- | ------------------ | ---- | ---------------------------------------------------------------- |
| `d3.greys`             | ColorBrewer Greys  | 9    | d3（ColorBrewer 单色相）                                         |
| `mono.radix-gray`      | Radix Gray（浅色） | 12   | [Radix Colors](https://www.radix-ui.com/colors)                  |
| `mono.radix-gray-dark` | Radix Gray（深色） | 12   | Radix Colors                                                     |
| `mono.tw-neutral`      | Tailwind Neutral   | 11   | [Tailwind](https://v3.tailwindcss.com/docs/customizing-colors)   |
| `mono.tw-zinc`         | Tailwind Zinc      | 11   | Tailwind                                                         |
| `mono.tw-gray`         | Tailwind Gray      | 11   | Tailwind                                                         |
| `mono.tw-stone`        | Tailwind Stone     | 11   | Tailwind                                                         |
| `mono.carbon-gray`     | IBM Carbon Gray    | 10   | [Carbon](https://carbondesignsystem.com/elements/color/overview) |
| `mono.ref-dark-5`      | Reference Dark 5   | 5    | 参考图取样                                                       |

## 用法

```js
import { getPalette, renderChartSVG, sampleRamp } from '@weiliang0121/rendx-chart-plugin';

// 扇区按原始行下标依次取色
const svg = renderChartSVG({
  data: [
    { start: 0, end: 40 },
    { start: 40, end: 100 },
  ],
  plot: { width: 240, height: 240 },
  channels: { x0: 'start', x: 'end' },
  mark: { type: 'arc', options: { palette: getPalette('d3.tableau10').steps } },
});

// 单色阶：按索引等距取 5 档（挑原表里存在的值，不插值）
const ramp = sampleRamp('mono.tw-neutral', 5);
// ['#fafafa', '#d4d4d4', '#737373', '#262626', '#0a0a0a']
```

以上代码可在 Node.js 或浏览器中生成 SVG 字符串。要让图例也采用相同的颜色，可将色表传给 [`theme.palette`](./agent-harness#指定主题)，并按数据行顺序声明图例项。

`getPalette()` 收到未知 id 时抛错并列出可用值。

## 默认色

- `defaultSeries('dark')` 和 `defaultSeries('light')` 按底色返回七档系列色。
- `DEFAULT_MARK_COLOR` 是常见内置 mark 的默认灰色，值为 `#7b7b7b`。
- `DEFAULT_OUTLINE_COLOR` 用于箱线图、小提琴图和误差棒的默认描边，值为 `#484848`。

## 更新色卡

色值和来源位于 `packages/chart-plugin/src/palette/`，断言在 `packages/chart-plugin/tests/palette.test.ts`。构建图表包后，运行 `node scripts/palette-cards.mjs` 更新 `docs/public/palette/` 的预览图片。
