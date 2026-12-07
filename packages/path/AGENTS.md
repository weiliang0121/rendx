# rendx-path 维护指南

生成 SVG 路径字符串并解析其包围盒。

## 源码地图

| 入口                       | 职责                           |
| -------------------------- | ------------------------------ |
| [`path.ts`](./src/path.ts) | 链式路径命令和字符串输出。     |
| [`bbox.ts`](./src/bbox.ts) | 路径词法分析、坐标解释与边界。 |

## 修改约束

- 上一点与子路径起点在相对命令、闭合和多段命令间持续传递。
- 曲线和弧线的包围盒覆盖段内极值；调整解析时核对相对坐标和退化输入。

## 验证

从仓库根目录运行 `pnpm test packages/path/tests`。 涉及真实渲染行为时运行 `pnpm test:pixel`。

| 测试                                                                                                                                     | 覆盖内容                   |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| [`path.test.ts`](./tests/path.test.ts)、[`bbox.test.ts`](./tests/bbox.test.ts)、[`bbox-relative.test.ts`](./tests/bbox-relative.test.ts) | 路径输出、极值、相对命令。 |
| [`pixel/bounding.pixel.test.ts`](../../pixel/bounding.pixel.test.ts)                                                                     | 路径包围盒与真实像素对应。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/path.md) · [版本记录](./CHANGELOG.md)
