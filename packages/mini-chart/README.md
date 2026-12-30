# @weiliang0121/rendx-mini-chart

为表格和指标卡片绘制无轴折线、柱状图、面积图、进度条、分段条、箱线图和二维码。更新时复用同一张 SVG。

## 安装

```bash
npm install @weiliang0121/rendx-mini-chart
```

## 用法

```ts
import { createMiniChart } from '@weiliang0121/rendx-mini-chart';

const chart = createMiniChart({ width: 120, height: 24 }, { type: 'line', values: [4, 7, null, 6, 11, 13], domain: [0, 16], label: '最近六期订单数' });
document.body.append(chart.el);
chart.update({ type: 'line', values: [7, null, 6, 11, 13, 15], domain: [0, 16], label: '最近六期订单数' });
```

`update()` 接收完整配置并复用 SVG，`resize()` 调整尺寸。回收单元格时调用 `dispose()`。绘制二维码需要宿主提供编码后的模块矩阵。

## 参考

`createMiniChart`

- [使用文档](https://weiliang0121.github.io/rendx/packages/mini-chart.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/mini-chart/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/mini-chart/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/mini-chart/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
