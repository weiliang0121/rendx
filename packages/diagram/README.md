# @weiliang0121/rendx-diagram

将 Mermaid 架构图、流程图和时序图排版为可配置主题的 Rendx 配图。

## 安装

```bash
npm install @weiliang0121/rendx-diagram
```

## 用法

```ts
import { renderDiagram } from '@weiliang0121/rendx-diagram';

const svg = renderDiagram('flowchart LR\nApp --> Scene --> Layer', {
  theme: { preset: 'light', colors: { primary: '#256d61' } },
});
document.body.append(svg);
```

## 参考

常用入口为 `createDiagram`、`renderDiagram`、`resolveDiagramTheme`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/diagram.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/diagram)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/diagram/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
