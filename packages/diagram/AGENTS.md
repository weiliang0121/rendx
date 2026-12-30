# rendx-diagram 维护指南

把 Mermaid 图定义排版为文档配图，从 Rendx 场景生成可独立嵌入的 SVG。

## 实现入口

| 文件               | 职责                                            |
| ------------------ | ----------------------------------------------- |
| `src/main.ts`      | 识别图型、报告语法错误、创建场景与导出 SVG      |
| `src/flowchart.ts` | 计算流程图与架构图的卡片、分组和连线路径        |
| `src/sequence.ts`  | 从 Mermaid 时序布局绘制参与者、消息、注释和片段 |
| `src/theme.ts`     | 解析公开的主题配置                              |
| `src/drawing.ts`   | 创建 Rendx 图元并测量标签                       |

## 维护约束

- Mermaid 负责解析和基础布局。流程图与架构图调用 `layered()`，本包负责测量卡片、调整分组和布线。时序图从 Mermaid 布局中读取各元素的位置。
- 架构图沿用流程图语法，调用方通过 `mainPath` 和 `nodes` 补充阅读顺序及节点职责。
- 计算标签占用空间时使用绘制所用的字号和字体。修改布线时同时检查菱形等节点的端点和标签遮挡。
- `createDiagram()` 在 Node.js 可用。浏览器 DOM 依赖集中在 `renderDiagram()`，每次导出后释放 App。
- 主题覆盖作用于当前图，避免修改预设和调用方对象。

## 验证

从仓库根目录运行 `pnpm test packages/diagram/tests`、`pnpm typecheck` 和 `pnpm --filter @weiliang0121/rendx-diagram build`。调整布局后在 Chromium 中查看长标签、跨组走线及嵌套时序片段。回归样例见 [cases.ts](./tests/cases.ts) 和 [diagram.test.ts](./tests/diagram.test.ts)。公开用法见[图示包参考](../../docs/packages/diagram.md)。
