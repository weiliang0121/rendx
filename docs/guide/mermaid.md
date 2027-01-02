# 把 Mermaid 转成 SVG

用 `renderDiagram()` 把 Mermaid 流程图画成可直接嵌入页面的 SVG 元素。

```bash
npm install @weiliang0121/rendx-diagram
```

把下面的代码放进浏览器项目的 TypeScript 入口，在 `document.body` 可用后运行。

```ts
import { renderDiagram } from '@weiliang0121/rendx-diagram';

const source = `flowchart TD
accTitle: 判断是否需要重绘
  A([收到渲染请求]) --> B{有待更新的图层？}
  B -->|有| C[绘制脏层]
  B -. 无 .-> D([等待下一帧])`;

const svg = renderDiagram(source, { theme: 'light' });
document.body.append(svg);
```

下图用同一份源码绘制，配色跟随文档主题。

```mermaid
flowchart TD
accTitle: 判断是否需要重绘
  A([收到渲染请求]) --> B{有待更新的图层？}
  B -->|有| C[绘制脏层]
  B -. 无 .-> D([等待下一帧])
```

## 保存或复用

- 把 `new XMLSerializer().serializeToString(svg)` 返回的字符串保存为 `.svg` 文件。
- 要在 Node.js 中排版或复用已有的 Rendx 画布，用 [`createDiagram(source)`](/packages/diagram) 获取节点组 `scene` 和自然尺寸 `width`、`height`。生成 SVG 元素仍需浏览器。

## 画架构图和时序图

架构图沿用 `flowchart` 或 `graph` 语法，用 `subgraph` 标出系统边界。本站用 `mermaid architecture` 标记架构图。在应用中，只取围栏内的源码，调用 `renderDiagram(source, { kind: 'architecture' })`。

````md
```mermaid architecture
flowchart LR
accTitle: Mermaid 配图渲染路径
  Input[Mermaid 源码] --> Parse
  subgraph Diagram[rendx-diagram]
    Parse[解析] --> Layout[自动排版] --> Draw[Rendx 绘制]
  end
  Draw --> Output[SVG]
```
````

```mermaid architecture
flowchart LR
accTitle: Mermaid 配图渲染路径
  Input[Mermaid 源码] --> Parse
  subgraph Diagram[rendx-diagram]
    Parse[解析] --> Layout[自动排版] --> Draw[Rendx 绘制]
  end
  Draw --> Output[SVG]
```

时序图用 `sequenceDiagram` 描述参与者和消息，直接调用 `renderDiagram(source)` 即可。

```mermaid
sequenceDiagram
accTitle: 编辑器更新配图预览
  participant E as 编辑器
  participant D as 渲染器
  participant V as 预览区
  E->>D: renderDiagram(source)
  D-->>E: SVGSVGElement
  E->>V: replaceChildren(svg)
```

## 配置主题与主链

- [主题选项](/packages/diagram#配置主题)支持 `theme: 'light'` 和 `theme: 'dark'`，也可以在 `theme` 对象里设置 `colors`、`fontFamily` 和 `nodeGap`。
- [架构图配置](/packages/diagram#选择图型)用 `architecture.mainPath` 指定主链上的节点 ID，用 `architecture.nodes` 补充节点职责。
