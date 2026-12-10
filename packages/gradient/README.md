# @weiliang0121/rendx-gradient

将渐变配置转换为 CanvasGradient 或 SVG 渐变元素。

## 安装

```bash
npm install @weiliang0121/rendx-gradient @weiliang0121/rendx-core
```

## 用法

```ts
import { createSVGGradient } from '@weiliang0121/rendx-gradient';
import type { GradientOptions } from '@weiliang0121/rendx-core';

const options: GradientOptions = {
  id: 'neutral',
  type: 'linear',
  direction: [0, 0, 1, 0],
  stops: [
    [0, '#f5f5f5'],
    [1, '#171717'],
  ],
};
const gradient = createSVGGradient(options);
```

## 参考

常用入口为 `createCanvasGradient`、`createSVGGradient`。

- [使用文档](https://weiliang0121.github.io/rendx/packages/gradient.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/gradient)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/gradient/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
