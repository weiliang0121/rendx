# rendx-diagram

用 `@weiliang0121/rendx-diagram` 将 Mermaid 流程图或时序图排版为 Rendx 场景，可在浏览器中导出独立 SVG。首次使用可从 [Mermaid 配图指南](/guide/mermaid) 开始。

## 绘制一张图

```ts
import { renderDiagram } from '@weiliang0121/rendx-diagram';

const svg = renderDiagram(`flowchart TD
  Input([输入]) --> Check{需要重绘？}
  Check -->|是| Draw[绘制脏层]
  Check -. 否 .-> Skip([等待下一帧])`);

document.body.append(svg);
```

`renderDiagram()` 返回 `SVGSVGElement`，可直接挂载，也可通过 `new XMLSerializer().serializeToString(svg)` 生成独立 SVG 文件。`createDiagram()` 可在 Node.js 和浏览器中使用，返回 `scene`、自然尺寸 `width` 和 `height`、图型、无障碍文本与解析告警。两种入口收到语法错误时都会抛出 `SyntaxError`。

## 选择图型

| 图型   | 输入与常用结构                                                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------- |
| 流程图 | `flowchart` 或 `graph`，支持四种方向、分支、回环、合流、子图及常用节点形状                                        |
| 架构图 | 流程图语法，使用 `subgraph` 表达边界，`architecture.mainPath` 标注主链路，`architecture.nodes` 补充职责和节点色调 |
| 时序图 | `sequenceDiagram`，支持参与者、调用和返回、自调用、激活条、注释及 `alt/else`、`loop` 片段                         |

```ts
import { renderDiagram } from '@weiliang0121/rendx-diagram';

const svg = renderDiagram(
  `flowchart LR
  subgraph Engine[Rendx Engine]
    App --> Scene --> Layer
  end
  App -.-> Plugin`,
  {
    kind: 'architecture',
    architecture: {
      mainPath: ['App', 'Scene', 'Layer'],
      nodes: {
        Scene: { detail: '组织图层与场景节点' },
        Plugin: { detail: '扩展交互能力', tone: 'secondary' },
      },
    },
  },
);
document.body.append(svg);
```

主链 ID 取自源码，按阅读顺序填写。标注后的卡片和相邻关系使用主色，其余关系使用次要色。布局根据节点尺寸和连线计算位置。Mermaid 源码提供结构和文本，`theme` 决定配色与排版。

## 配置主题

`theme` 可设为 `'dark'`、`'light'`，也可传入覆盖对象。默认从 `'dark'` 开始，`preset` 可选择另一套基底。

```ts
import { renderDiagram } from '@weiliang0121/rendx-diagram';

const svg = renderDiagram(
  `sequenceDiagram
  participant B as 浏览器
  participant A as App
  B->>A: advance(time)
  A-->>B: 返回帧状态`,
  {
    theme: {
      preset: 'light',
      colors: {
        background: '#fffbf3',
        primary: '#86533b',
        primaryFill: '#f6ece4',
        primaryBorder: '#c89f86',
      },
      fontFamily: 'system-ui, sans-serif',
      fontSize: 17,
      detailSize: 14,
      padding: 32,
      nodeGap: 42,
      radius: 6,
      strokeWidth: 1.7,
    },
  },
);
document.body.append(svg);
```

- `colors` 包含背景、卡片、边界、文字、生命线及主链、次要关系、判断节点的语义色。
- `fontSize` 控制卡片标题，`detailSize` 控制说明和连线标签。
- `padding`、`nodePadding` 和 `nodeGap` 控制空间。时序图参与者的卡片按名称和 `nodePadding` 定尺寸，消息所需空间由列间距提供。流程图和架构图还使用 `rankGap` 控制相邻层级的间距。
- `maxLabelWidth` 调整标签换行预算，`radius` 和 `strokeWidth` 调整轮廓。
- `resolveDiagramTheme()` 返回合并后的主题，可用于读取所有样式值。
