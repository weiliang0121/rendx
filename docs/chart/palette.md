# 色卡与配色

配色不是这套东西的核心，但「用什么颜色」是每个图绕不过去的一步。这里放的是**抄来的**色值：d3 的定性色，加上几套公开设计系统的黑白灰阶。线上可以直接看：[Playground → 色卡](https://weiliang0121.github.io/rendx/playground/palette/)。

## 为什么是抄，而不是生成

色阶生成器（插值出 5 档、9 档，或者把色相转 15°）看起来更"灵活"，但它有一个致命问题：**生成出来的值没人验过**。一套设计系统的灰阶里，每一档的对比度、相邻两档的差别、深色主题下哪一档能当正文——这些都是原团队反复调过的结论。插值会把它们全部抹掉，只留下一串"看起来连续"的颜色。

所以这里的规矩是：**色值是可核对的事实，出处逐条写死**。改色 = 换来源，不是"调一调"。调过的值既不属于任何系统，也没人为那组对比度做过验证。

派生只留一个：`sampleRamp(id, n)`——按**索引**等距从原表里挑 n 档，不插值。11 档取 5 档，拿到的仍然是原系统里真实存在的五个值。

同一件事在几何上也是这个立场：坐标轴刻度、带宽、盒子尺寸全由调用方给定，框架不测量（见 [插件边界矩阵](./boundaries)）。按亮度重新分配取样要先把颜色换算到感知空间再量，是同一侧的另一件事，这里不做。

## 两类

| 类型                  | 用在                     | 顺序的含义                   | 能不能取样                |
| --------------------- | ------------------------ | ---------------------------- | ------------------------- |
| 定性色（categorical） | 「这几行是不同类别」     | 第 1 档就是第一个类别        | 不能：取样等于改语义      |
| 单色阶（linear）      | 「值越大越深」、界面层级 | 从浅到深（深色主题有的相反） | 能：`sampleRamp` 按索引挑 |

二十张色卡，196 个色值，分两组摆在 Playground 的色卡页里。

## 定性色：来自 d3 / ColorBrewer

![d3 定性色卡](/palette/d3-categorical.png)

十一张——d3 的 `schemeCategory10`、`schemeObservable10`、`schemeTableau10`，以及 ColorBrewer 的 Set 1/2/3、Paired、Accent、Dark 2、Pastel 1/2。色值取自 [d3-scale-chromatic 的 categorical 源码](https://d3js.org/d3-scale-chromatic/categorical)。

挑的时候先看类别数：

- **3–5 类**：Set 1、Category 10 都行，饱和度高、彼此分得开。
- **6–10 类**：Tableau 10 或 Observable 10 更稳——彩度压过一档，十色摆在一起不吵。
- **10 类以上**：老实说没有一组是够用的。Set 3 那十二色里掺了浅黄、浅绿、浅粉，只在白底大色块上加描边才成立；小色标会糊成一片。

`Paired` 是另一类用法：相邻两档是同一色相的浅 / 深，适合「去年 / 今年」这种两期对照——单看颜色就知道谁跟谁是一对。

## 黑白灰阶：来自设计系统

![黑白灰阶色卡](/palette/mono-scales.png)

图表里的灰通常不是"一个颜色"，而是一整套：页面底、卡片底、边框、次要文字、正文、深底上的柱。自己拼一套几乎必然对不齐，所以整组抄：

| id                     | 名称                     | 档数 | 来源                                                             |
| ---------------------- | ------------------------ | ---- | ---------------------------------------------------------------- |
| `d3.greys`             | ColorBrewer Greys        | 9    | d3（ColorBrewer 单色相）                                         |
| `mono.radix-gray`      | Radix Gray（浅色）       | 12   | [Radix Colors](https://www.radix-ui.com/colors)                  |
| `mono.radix-gray-dark` | Radix Gray（深色）       | 12   | Radix Colors                                                     |
| `mono.tw-neutral`      | Tailwind Neutral         | 11   | [Tailwind](https://v3.tailwindcss.com/docs/customizing-colors)   |
| `mono.tw-zinc`         | Tailwind Zinc            | 11   | Tailwind                                                         |
| `mono.tw-gray`         | Tailwind Gray            | 11   | Tailwind                                                         |
| `mono.tw-stone`        | Tailwind Stone           | 11   | Tailwind                                                         |
| `mono.carbon-gray`     | IBM Carbon Gray          | 10   | [Carbon](https://carbondesignsystem.com/elements/color/overview) |
| `mono.ref-dark-5`      | Reference Dark 5（实测） | 5    | 参考图逐点取色                                                   |

区别只在色相偏移：Neutral 是纯中性，Zinc 掺一点紫，Gray 掺一点蓝，Stone 是暖灰。选哪个取决于主色——配蓝紫选 Zinc，配橙红选 Stone。Carbon 的台阶更粗（十档），界面层级少的时候反而更好用。

### 深色界面：五档就够

![深色界面的灰阶](/palette/mono-dark.png)

最后那张是按一张深色仪表盘截图**逐点取色**得到的：五根柱 `#d4d4d4` / `#737373` / `#525252` / `#404040` / `#262626`，卡片底 `#171717`。

量出来的结果值得单独说一句：这五个值和 Tailwind Neutral 的 300 / 500 / 600 / 700 / 800 **逐值相同**。也就是说，那种"高级感"不是玄学，是同一套灰阶在深底上只用了相邻的四五个台阶——**而不是把十二档全用上**。深色界面上能分辨的灰度层级比浅色少，五档已经接近上限。

这条已经写成用例（`packages/chart-plugin/tests/palette.test.ts`）：两边谁被改了都会红。

## 用法

```js
import {chartPlugin, createArcMark, getPalette, sampleRamp} from '@weiliang0121/rendx-chart-plugin';

// 定性色：palette 是 mark 定义的选项，按行下标取模
const chart = chartPlugin({
  // …数据、通道、坐标系
  marks: [createArcMark({palette: getPalette('d3.tableau10').steps})],
  children: [{type: 'arc'}],
});

// 单色阶：按索引等距取 5 档（挑原表里存在的值，不插值）
const ramp = sampleRamp('mono.tw-neutral', 5);
// ['#fafafa', '#d4d4d4', '#737373', '#262626', '#0a0a0a']
```

颜色属于 mark 定义，不属于子层：`marks` 收的是 `createArcMark()` 返回的那份定义，`children` 里只写 `type` 从注册表里取它；`MarkSpec` 上没有 `palette` 字段。

`getPalette` 找不到 id 会抛错并列出可用的——静默退回某个默认色板，会让"颜色不对"变成一个查不出源头的问题。

## 默认色

不传颜色时，mark 用的也是这张卡里的值，只是没有调用方那么自由：

| 用法                                                      | 值                               | 为什么是这一档                                                                       |
| --------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------ |
| `defaultSeries('dark')` / `('light')`                     | 七档，深色纸取亮的、浅色纸取暗的 | 按纸色取，`[0]` 永远是最跳的那一档；相邻两档对比 ≥ 1.2                               |
| `DEFAULT_MARK_COLOR`（柱、点、线、面积、扇形的默认色）    | `#7b7b7b`（第 10 档）            | 对白底 4.2:1、对 `#171717` 也是 4.2:1——mark 拿不到画布底色，只能挑两头都不亏的中间档 |
| `DEFAULT_OUTLINE_COLOR`（箱线、小提琴、误差棒的默认描边） | `#484848`（第 7 档）             | 保持「描边比填充深」，白纸上仍有 9:1                                                 |

```js
import {defaultSeries, DEFAULT_MARK_COLOR} from '@weiliang0121/rendx-chart-plugin';

const series = defaultSeries('dark'); // ['#eeeeee', '#b4b4b4', '#7b7b7b', …]
```

这三个值都钉在 `packages/chart-plugin/tests/palette.test.ts` 里：改色卡会连带红，想换默认就得连用例一起改。**七档是这套默认色的上限**——再多的类别请换分类色卡（Set 1 / Tableau 10），把单色阶切得更细只会得到两片看起来一样的色块。

## 图片是怎么来的

`docs/public/palette/` 下的三张 PNG 由脚本生成，数据读的是已构建的插件（`dist/main.cjs` 的 `palettes`），所以图片不可能和页面上的值漂开：

```bash
pnpm --filter @weiliang0121/rendx-chart-plugin build && node scripts/palette-cards.mjs
```

图上的文字一律 ASCII：`rsvg-convert` 走 fontconfig，中文字形不保证有。中文说明留在这里。

色卡必须在**固定底色**上比：浅色阶在白底上看、深色阶在深底上看。页面会跟着主题换底色，所以页面负责"挑"，图片负责"比"。
