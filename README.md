# Rendx

Rendx 是一个 2D 场景图引擎。你可以在浏览器里用 Canvas 2D 或 SVG 绘制同一组节点，让图形响应指针、播放动画，或组合插件构建图编辑器。需要从数据出图时，可以直接描述字段和图形，在浏览器里交互，或在 Node.js 中生成 SVG。

[文档站](https://weiliang0121.github.io/rendx/) · [在线示例](https://weiliang0121.github.io/rendx/playground/) · [图编辑器](https://weiliang0121.github.io/rendx/playground/basic/editor.html) · [贡献说明](./CONTRIBUTING.md)

## 先选绘制入口

| 要完成的任务                                     | 直接使用的包                                  | 从这里开始                                                |
| ------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------- |
| 绘制自定义图形，处理动画、命中和事件             | `@weiliang0121/rendx-engine`                  | [画一个可点击的圆](#画一个可点击的圆)                     |
| 为节点建立连接，支持拖拽、选择与撤销             | `@weiliang0121/rendx-graph-plugin` 和交互插件 | [图编辑器教程](./docs/guide/interactive-editor.md)        |
| 绘制带坐标轴、图例、提示和刷选的图表             | `@weiliang0121/rendx-chart-plugin`            | [图表快速开始](./docs/chart/getting-started.md)           |
| 比较多组数据、查看二维分布或追踪累计收支         | `@weiliang0121/rendx-chart-plugin`            | [分组柱图、热力图与瀑布图](./docs/playground.md#报表图形) |
| 让 Agent 用 JSON 绘图、更新数据，导出 SVG 或 PNG | `@weiliang0121/rendx-chart-plugin`            | [绘图请求与导出](./docs/chart/agent-harness.md)           |
| 绑定结果表字段，管理图号和版本、回放及挂载视图   | `@weiliang0121/rendx-runtime`                 | [图表状态与视图管理](./docs/packages/runtime.md)          |
| 在表格里嵌入趋势、进度或分布                     | `@weiliang0121/rendx-mini-chart`              | [复用行内 SVG](./docs/packages/mini-chart.md)             |
| 将 Mermaid 源码绘制为架构图、流程图或时序图      | `@weiliang0121/rendx-diagram`                 | [文档配图](./docs/guide/mermaid.md)                       |

## 画一个可点击的圆

```bash
npm install @weiliang0121/rendx-engine
```

在页面中放入 `<div id="stage"></div>`，将以下代码放进浏览器入口模块。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('stage')!);

const circle = Node.create('circle', { fill: '#2563eb' });
circle.shape.from(240, 140, 48);
app.scene.add(circle);
app.render();

circle.on('click', () => {
  circle.shape.from(240, 140, 64);
  circle.attrs.set('fill', '#db2777');
  app.render();
});
```

点击后圆会放大并变色。`shape.from()` 更新几何，`attrs.set()` 更新样式，`app.render()` 同步绘制脏层。默认使用 Canvas 2D，在构造选项中加上 `renderer: 'svg'` 即可切换到 SVG。组件卸载时调用 `app.dispose()`。

## 在 Node.js 中从数据生成 SVG

```bash
npm install @weiliang0121/rendx-chart-plugin
```

这个例子把数据和图形写进请求，由宿主指定画布大小。`plot: 'auto'` 为坐标轴和标签预留空间。

```ts
import { parseChartRequest, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

const request = {
  data: [
    { month: '一月', sales: 120 },
    { month: '二月', sales: 180 },
    { month: '三月', sales: 150 },
  ],
  key: 'month',
  plot: 'auto',
  mark: 'bar',
  channels: { x: 'month', y: 'sales' },
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
  ],
};

const { spec, size } = parseChartRequest(request, { size: { width: 480, height: 260 } });
const svg = renderChartSVG(spec, { ...size, title: '月度销量' });
```

`svg` 是可直接保存的字符串。接收外部输入时，使用 `safeParseChartRequest()` 获取具体出错的字段路径。导出 PNG 需要浏览器环境。

## 阅读路线

从[任务指南](./docs/guide/why-rendx.md)选择绘图入口。要[把任务交给 Agent](./docs/guide/agent.md)，可以在[首页](https://weiliang0121.github.io/rendx/)追问并复制一份绘图请求，或在正文页复制整页或单节 Markdown。Agent 可以从 [llms.txt](https://weiliang0121.github.io/rendx/llms.txt) 按需读取文档。

- **引擎**　[快速开始](./docs/guide/getting-started.md) → [场景图、坐标与帧](./docs/guide/concepts.md) → [形状](./docs/api/shapes.md)、[动画](./docs/api/transforms.md)与[事件](./docs/api/events.md)。
- **编辑器**　[插件协作](./docs/guide/plugins/index.md) → [从两张卡片开始](./docs/guide/interactive-editor.md) → [完整编辑器](./docs/graph-editor.md)。
- **图表**　[第一张柱状图](./docs/chart/getting-started.md) → [数据变换](./docs/chart/transforms.md) → [组合、分面与交互](./docs/chart/configuration.md) → [Agent 接入](./docs/chart/agent-harness.md) → [更新已有图表](./docs/chart/agent-harness.md#更新已有图表) → [流式绘图](./docs/chart/streaming.md)或[自定义图形](./docs/chart/custom.md)。
- **Agent 示例**　[在一张表上连续追问](./docs/playground.md#在一张表上连续追问) → [更新图表](./docs/chart/agent-harness.md#更新已有图表) → [管理图表状态与视图](./docs/packages/runtime.md)。
- **查阅**　[参考索引](./docs/reference.md)按任务定位公开 API 和包。

文档对应当前分支。使用 npm 上的已发布版本时，请核对相应包的 README、类型声明与 CHANGELOG。各包提供 ESM 和 CommonJS 入口。

## 本地开发

使用 Node.js ≥ 22.18 和根 `package.json` 指定的 pnpm 版本。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm docs:check
pnpm --filter rendx-docs dev
```

[本地开发](./maintenance/guide/development.md)列出按修改范围选择的测试。[合并前检查](./maintenance/guide/quality.md)说明三浏览器验证、API 兼容性、包体积预算和性能对比。其他维护资料见[维护索引](./maintenance/README.md)，仓库约定见 [AGENTS.md](./AGENTS.md)。

## 许可证

[MIT](./LICENSE)
