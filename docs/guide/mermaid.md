# Mermaid 配图

`@weiliang0121/rendx-diagram` 把 Mermaid 源码排版成 Rendx 场景，并在浏览器绘制成 SVG。可以用它给技术文档和 Agent 回答配架构图、时序图与流程图。

## 在浏览器绘制第一张图

```bash
npm install @weiliang0121/rendx-diagram
```

在浏览器入口导入 `renderDiagram()`，把返回的 SVG 挂载到页面。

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

同一份源码在本站采用当前文档主题绘制。

```mermaid
flowchart TD
accTitle: 判断是否需要重绘
  A([收到渲染请求]) --> B{有待更新的图层？}
  B -->|有| C[绘制脏层]
  B -. 无 .-> D([等待下一帧])
```

将 `new XMLSerializer().serializeToString(svg)` 返回的字符串保存为 `.svg`，即可把图嵌入其他文档。需要把图加入已有 Rendx App 时，用 `createDiagram()` 取出 `scene` 及自然尺寸。详见[包参考](/packages/diagram)。

## 在本站 Markdown 中添加图

本站用 `mermaid` 代码围栏识别流程图和时序图，将它们绘制为内联 SVG，沿用页面配色和字体。

架构图沿用 `flowchart` 语法，用 `subgraph` 标记系统边界。`mermaid architecture` 是本站的围栏标记。在自己的应用中，把围栏内的源码传给 `renderDiagram()`，并在第二个参数中指定 `kind: 'architecture'`。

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

时序图用 `sequenceDiagram` 描述参与者和消息。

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

在应用中调用渲染器时，`theme` 可直接设为 `'light'` 或 `'dark'`。要跟随宿主界面，可覆盖 `colors`、`fontFamily`、`nodeGap` 等选项。架构图可通过 `architecture.mainPath` 指定主链，使用 `architecture.nodes` 给节点补充职责说明。见[架构图配置](/packages/diagram#选择图型)与[主题选项](/packages/diagram#配置主题)。

当前可直接渲染的语法入口为 `flowchart`、`graph` 和 `sequenceDiagram`。流程图覆盖分支、回环、合流及子图，时序图覆盖消息、自调用、激活条、注释及 `alt`、`loop` 片段。
