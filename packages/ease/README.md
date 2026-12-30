# @weiliang0121/rendx-ease

使用具名函数或缓动名称，将归一化时间映射到动画进度。

## 安装

```bash
npm install @weiliang0121/rendx-ease
```

## 用法

```ts
import { bounceOut, easeMap } from '@weiliang0121/rendx-ease';

easeMap.inQuad(0.5);
bounceOut(0.5);
```

按名称查找使用 `ease("inQuad")`，直接导入使用 `quadIn`。未注册的名称会回退到 `linear`。

## 参考

`ease`、`easeMap`、`bounceOut`

- [使用文档](https://weiliang0121.github.io/rendx/packages/ease.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/ease/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/ease/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/ease/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
