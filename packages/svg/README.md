# @weiliang0121/rendx-svg

实现 Rendx 的 SVG 渲染后端，跨帧复用 SVG 元素。

## 安装

```bash
npm install @weiliang0121/rendx-svg
```

## 用法

```ts
import { SvgRenderer } from '@weiliang0121/rendx-svg';

const renderer = new SvgRenderer({ width: 800, height: 600 });
renderer.setAttributes({ fill: '#171717' });
renderer.circle(50, 60, 25);
renderer.flush();
document.body.appendChild(renderer.el);
```

## 参考

常用入口为 `SvgRenderer`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/svg.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/svg)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/svg/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
