# @weiliang0121/rendx-path

SVG 路径构建器与包围盒：链式拼路径，输出可直接交给渲染器或 `<path d>`。

## 安装

```bash
npm install @weiliang0121/rendx-path
```

## 用法

```typescript
import {Path, pathBBox} from '@weiliang0121/rendx-path';

const path = new Path();
path.M(0, 0).L(100, 0).L(100, 100).Z();

const d = path.toString(); // "M0 0 L100 0 L100 100 Z "（实现里每条命令末尾带空格，不额外 trim）
pathBBox(d); // 解析回来算包围盒
```

## 导出

Path、pathBBox

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/path.html>
- 包级 API 与架构说明：[`packages/path/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/path/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/path>

## License

MIT © wei.liang
