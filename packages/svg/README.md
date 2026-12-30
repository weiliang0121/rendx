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
renderer.clear();
renderer.setAttributes({ fill: '#171717' });
renderer.circle(50, 60, 25);
renderer.flush();
document.body.appendChild(renderer.el);
```

连续绘制时，每帧先调用 `clear()`，再设置属性、绘制并调用 `flush()`。空帧也要收尾，才能移除前一帧的元素。

## 参考

`SvgRenderer`

- [使用文档](https://weiliang0121.github.io/rendx/packages/svg.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/svg/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/svg/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/svg/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
